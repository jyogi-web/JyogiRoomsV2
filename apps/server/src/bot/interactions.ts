// Discord Bot（HTTP Interactions 方式）
// Discord から POST /interactions に届くリクエストを検証し、コマンドやボタンの操作を処理して応答する。
// コマンドは DB を直接参照するため、Web と Discord で表示する情報が食い違わない。
import { openDb } from "../db/client.ts";
import type { Db } from "../db/client.ts";
import { editOriginalResponse } from "../discord/rest.ts";
import type { Env } from "../env.ts";
import { isDevelopment } from "../env.ts";
import {
  cancelCommand,
  checkCommand,
  editCommand,
  listCommand,
  reservationComponents,
  reserveCommand,
} from "./commands/reservations.ts";
import {
  callCommand,
  exitCommand,
  giveCommand,
  keyCommand,
  keyComponents,
  statusCommand,
} from "./commands/rooms.ts";
import { gameCommand, gameComponents } from "./commands/games.ts";
import { meCommand, rankCommand } from "./commands/stats.ts";
import { helpCommand } from "./commands/help.ts";
import { getBoolean } from "./options.ts";
import type {
  Command,
  CommandContext,
  ComponentHandler,
  Interaction,
  MessageData,
} from "./types.ts";
import { EPHEMERAL, InteractionType, ResponseType } from "./types.ts";
import { verifySignature } from "./verify.ts";
import { logError } from "../lib/log.ts";

export const commands: Array<Command> = [
  listCommand,
  checkCommand,
  reserveCommand,
  cancelCommand,
  editCommand,
  keyCommand,
  giveCommand,
  callCommand,
  helpCommand,
  statusCommand,
  exitCommand,
  gameCommand,
  rankCommand,
  meCommand,
];

export const componentHandlers: Array<ComponentHandler> = [
  ...reservationComponents,
  ...keyComponents,
  ...gameComponents,
];

/** Discord は3秒以内の応答を求めるため、それまでに終わらなければ「考え中」を返して後から編集する */
const DIRECT_RESPONSE_TIMEOUT_MS = 2500;

type WaitUntil = { waitUntil(promise: Promise<unknown>): void };

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function ephemeralMessage(content: string) {
  return json({ type: ResponseType.CHANNEL_MESSAGE, data: { content, flags: EPHEMERAL } });
}

/** `public` の指定がなければ、コマンドごとの既定（多くは全員に表示）に従う */
function isEphemeral(interaction: Interaction, command: Command) {
  const isPublic = getBoolean(interaction, "public");
  if (isPublic !== null) {
    return !isPublic;
  }
  const { privateByDefault = false } = command;
  return typeof privateByDefault === "function" ? privateByDefault(interaction) : privateByDefault;
}

/** コマンド・ボタンの処理に渡す情報。DB 接続は必要になったときに開き、close() で閉じる */
function createContext(interaction: Interaction, env: Env, ctx: WaitUntil) {
  let connection: Promise<Awaited<ReturnType<typeof openDb>>> | null = null;
  const context: CommandContext = {
    interaction,
    env,
    now: new Date(),
    discordUserId: interaction.member?.user.id ?? interaction.user?.id ?? null,
    db: async (): Promise<Db> => {
      connection ??= openDb(env.HYPERDRIVE.connectionString);
      return (await connection).db;
    },
    waitUntil: (promise) =>
      ctx.waitUntil(
        promise.catch((error: unknown) =>
          logError("Bot のバックグラウンド処理に失敗しました", error),
        ),
      ),
  };
  const close = () => {
    if (connection) {
      ctx.waitUntil(connection.then((c) => c.close()).catch(() => {}));
    }
  };
  return { context, close };
}

/** 処理を実行し、失敗したら利用者向けのエラーメッセージにする */
function execute(run: () => Promise<MessageData>, label: string, close: () => void) {
  return (
    run()
      .catch((error: unknown): MessageData => {
        logError(`${label} の実行中にエラーが発生しました`, error);
        return { content: "コマンドの実行中にエラーが発生しました。" };
      })
      // 利用者が入力した文字列（予約の利用目的など）で @everyone やロールへのメンションが行われないようにする
      .then((data) => ({ allowed_mentions: { parse: ["users" as const] }, ...data }))
      .finally(close)
  );
}

/**
 * 2.5秒以内に終われば結果をそのまま返し、終わらなければ deferred を返して完了後に応答を編集する。
 * 編集先はコマンドなら「考え中」の応答、ボタンなら押されたメッセージ。
 */
async function respond(
  execution: Promise<MessageData>,
  type: number,
  deferred: unknown,
  interaction: Interaction,
  env: Env,
  ctx: WaitUntil,
) {
  const timeout = new Promise<"timeout">((resolve) =>
    setTimeout(() => resolve("timeout"), DIRECT_RESPONSE_TIMEOUT_MS),
  );
  const result = await Promise.race([execution, timeout]);
  if (result !== "timeout") {
    return json({ type, data: result });
  }

  // flags は最初の応答でしか指定できない
  ctx.waitUntil(
    execution.then(async ({ flags: _flags, ...data }) => {
      const followup = data.content || data.embeds ? data : { content: "コマンドを実行しました。" };
      if (isDevelopment(env)) {
        console.info("[Bot] 遅延応答の内容", JSON.stringify(followup));
        return;
      }
      await editOriginalResponse(interaction.application_id, interaction.token, followup).catch(
        (error: unknown) => logError("Discord への遅延応答に失敗しました", error),
      );
    }),
  );
  return json(deferred);
}

export async function handleInteraction(
  request: Request,
  env: Env,
  ctx: WaitUntil,
): Promise<Response> {
  const body = await request.text();
  const valid = await verifySignature({
    publicKey: env.DISCORD_PUBLIC_KEY,
    signature: request.headers.get("x-signature-ed25519"),
    timestamp: request.headers.get("x-signature-timestamp"),
    body,
  });
  if (!valid) {
    return new Response("Invalid request signature", { status: 401 });
  }

  const interaction = JSON.parse(body) as Interaction;
  if (interaction.type === InteractionType.PING) {
    return json({ type: ResponseType.PONG });
  }
  const data = interaction.data;
  const supported: Array<number> = [
    InteractionType.APPLICATION_COMMAND,
    InteractionType.APPLICATION_COMMAND_AUTOCOMPLETE,
    InteractionType.MESSAGE_COMPONENT,
  ];
  if (!supported.includes(interaction.type) || !data) {
    return new Response("Unknown interaction type", { status: 400 });
  }

  // じょぎの Discord サーバー以外（他のサーバー・DM）からの操作には応じない（部員の情報を守るため）
  if (env.DISCORD_GUILD_ID && interaction.guild_id !== env.DISCORD_GUILD_ID) {
    if (interaction.type === InteractionType.APPLICATION_COMMAND_AUTOCOMPLETE) {
      return json({ type: ResponseType.AUTOCOMPLETE_RESULT, data: { choices: [] } });
    }
    return ephemeralMessage("このコマンドはじょぎの Discord サーバーでのみ利用できます。");
  }

  if (interaction.type === InteractionType.MESSAGE_COMPONENT) {
    const [prefix = "", ...rest] = (data.custom_id ?? "").split(":");
    const handler = componentHandlers.find((h) => h.prefix === prefix);
    if (!handler) {
      return ephemeralMessage("この操作は利用できません。");
    }
    const { context, close } = createContext(interaction, env, ctx);
    // メッセージの公開範囲は書き換えで変えられないため flags は送らない
    const execution = execute(
      () => handler.execute(context, rest.join(":")),
      `ボタン ${prefix}`,
      close,
    ).then(({ flags: _flags, ...message }) => message);
    if (handler.replyPrivately) {
      return respond(
        execution.then((message) => ({ ...message, flags: EPHEMERAL })),
        ResponseType.CHANNEL_MESSAGE,
        { type: ResponseType.DEFERRED_CHANNEL_MESSAGE, data: { flags: EPHEMERAL } },
        interaction,
        env,
        ctx,
      );
    }
    return respond(
      execution,
      ResponseType.UPDATE_MESSAGE,
      { type: ResponseType.DEFERRED_UPDATE_MESSAGE },
      interaction,
      env,
      ctx,
    );
  }

  const command = commands.find((c) => c.name === data.name);

  if (interaction.type === InteractionType.APPLICATION_COMMAND_AUTOCOMPLETE) {
    // 候補は遅延応答できないため、間に合わなければ Discord 側で候補なしになる
    const { context, close } = createContext(interaction, env, ctx);
    const choices = await (command?.autocomplete?.(context) ?? Promise.resolve([]))
      .catch((error: unknown) => {
        logError(`/${data.name} の候補の取得に失敗しました`, error);
        return [];
      })
      .finally(close);
    return json({
      type: ResponseType.AUTOCOMPLETE_RESULT,
      data: { choices: choices.slice(0, 25) },
    });
  }

  if (!command) {
    return ephemeralMessage("不明なコマンドです。");
  }
  const { context, close } = createContext(interaction, env, ctx);
  const ephemeral = isEphemeral(interaction, command);
  const execution = execute(
    () => command.execute(context),
    `コマンド /${command.name}`,
    close,
  ).then((message) => (ephemeral ? { ...message, flags: EPHEMERAL } : message));
  return respond(
    execution,
    ResponseType.CHANNEL_MESSAGE,
    {
      type: ResponseType.DEFERRED_CHANNEL_MESSAGE,
      ...(ephemeral ? { data: { flags: EPHEMERAL } } : {}),
    },
    interaction,
    env,
    ctx,
  );
}
