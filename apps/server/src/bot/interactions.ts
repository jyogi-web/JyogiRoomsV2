// Discord Bot（HTTP Interactions 方式）
// Discord から POST /interactions に届くリクエストを検証し、コマンドを実行して応答する。
// コマンドは DB を直接参照するため、Web と Discord で表示する情報が食い違わない。
import { openDb } from "../db/client.ts";
import type { Db } from "../db/client.ts";
import { editOriginalResponse } from "../discord/rest.ts";
import type { Env } from "../env.ts";
import { isDevelopment } from "../env.ts";
import { checkCommand, listCommand, reserveCommand } from "./commands/reservations.ts";
import { callCommand, keyCommand, statusCommand } from "./commands/rooms.ts";
import { meCommand, rankCommand } from "./commands/stats.ts";
import { helpCommand } from "./commands/help.ts";
import { getBoolean } from "./options.ts";
import type { Command, CommandContext, Interaction, MessageData } from "./types.ts";
import { EPHEMERAL, InteractionType, ResponseType } from "./types.ts";
import { verifySignature } from "./verify.ts";

export const commands: Array<Command> = [
  listCommand,
  checkCommand,
  reserveCommand,
  keyCommand,
  callCommand,
  helpCommand,
  statusCommand,
  rankCommand,
  meCommand,
];

/** Discord は3秒以内の応答を求めるため、それまでに終わらなければ「考え中」を返して後から編集する */
const DIRECT_RESPONSE_TIMEOUT_MS = 2500;

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** `public: false` が指定されたら本人にのみ表示する（既定は全員に表示） */
function isEphemeral(interaction: Interaction) {
  return getBoolean(interaction, "public") === false;
}

export async function handleInteraction(
  request: Request,
  env: Env,
  ctx: { waitUntil(promise: Promise<unknown>): void },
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
  if (interaction.type !== InteractionType.APPLICATION_COMMAND || !interaction.data) {
    return new Response("Unknown interaction type", { status: 400 });
  }

  const command = commands.find((c) => c.name === interaction.data!.name);
  if (!command) {
    return json({
      type: ResponseType.CHANNEL_MESSAGE,
      data: { content: "不明なコマンドです。", flags: EPHEMERAL },
    });
  }

  // DB 接続はコマンドが必要としたときに開き、処理の最後に閉じる
  let connection: Promise<Awaited<ReturnType<typeof openDb>>> | null = null;
  const commandContext: CommandContext = {
    interaction,
    env,
    now: new Date(),
    discordUserId: interaction.member?.user.id ?? interaction.user?.id ?? null,
    db: async (): Promise<Db> => {
      connection ??= openDb(env.HYPERDRIVE.connectionString);
      return (await connection).db;
    },
    waitUntil: (promise) => ctx.waitUntil(promise.catch((error) => console.error(error))),
  };

  const execution = command
    .execute(commandContext)
    .catch((error: unknown): MessageData => {
      console.error(`コマンド /${command.name} の実行中にエラーが発生しました`, error);
      return { content: "コマンドの実行中にエラーが発生しました。" };
    })
    .then((data) => (isEphemeral(interaction) ? { ...data, flags: EPHEMERAL } : data))
    .finally(() => {
      if (connection) {
        ctx.waitUntil(connection.then((c) => c.close()).catch(() => {}));
      }
    });

  const timeout = new Promise<"timeout">((resolve) =>
    setTimeout(() => resolve("timeout"), DIRECT_RESPONSE_TIMEOUT_MS),
  );
  const result = await Promise.race([execution, timeout]);
  if (result !== "timeout") {
    return json({ type: ResponseType.CHANNEL_MESSAGE, data: result });
  }

  // 時間がかかる場合: 「考え中」を返し、完了後に応答を編集する（flags は最初の応答でしか指定できない）
  ctx.waitUntil(
    execution.then(async ({ flags: _flags, ...data }) => {
      const followup = data.content || data.embeds ? data : { content: "コマンドを実行しました。" };
      if (isDevelopment(env)) {
        console.info("[Bot] 遅延応答の内容", JSON.stringify(followup));
        return;
      }
      await editOriginalResponse(interaction.application_id, interaction.token, followup).catch(
        (error) => console.error("Discord への遅延応答に失敗しました", error),
      );
    }),
  );
  return json({
    type: ResponseType.DEFERRED_CHANNEL_MESSAGE,
    ...(isEphemeral(interaction) ? { data: { flags: EPHEMERAL } } : {}),
  });
}
