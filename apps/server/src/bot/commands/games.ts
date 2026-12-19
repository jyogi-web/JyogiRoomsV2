// ゲーム状況のコマンド: /game now・start・bosyu・leave・end と、「参加する」ボタン
import type { GameEvent, GameRef } from "../../domain/game-sessions.ts";
import { activeSessionOfUser } from "../../domain/game-sessions.ts";
import {
  endGame,
  gameNameKey,
  getGameStatus,
  joinGame,
  leaveGame,
  listGames,
  recruitPlayers,
  startGame,
} from "../../domain/games.ts";
import type { Db } from "../../db/client.ts";
import { GAMES_LINK, GAME_JOIN_PREFIX, joinButtons } from "../../discord/notifier.ts";
import type { User } from "../account.ts";
import { findActor, notify, replyOnAppError } from "../account.ts";
import {
  formatTime,
  getFocusedValue,
  getInteger,
  getString,
  getSubcommand,
  reply,
  replyEmbed,
} from "../options.ts";
import type { Command, CommandContext, ComponentHandler, MessageData } from "../types.ts";

/** Discord の仕様で、1行に置けるボタンは5つ、ラベルは80文字まで */
const MAX_BUTTONS = 5;
const MAX_LABEL_LENGTH = 80;
const MAX_LENGTH = 4096;

async function showNow(ctx: CommandContext): Promise<MessageData> {
  const { room, sessions } = await getGameStatus(await ctx.db(), ctx.now);
  const title = `🎮 ${room.name}のゲーム状況`;
  if (sessions.length === 0) {
    return replyEmbed(title, `プレイ中のゲームはありません\n${GAMES_LINK}`, undefined, ctx.now);
  }
  let description = "";
  // 同じゲームをしているグループは、1つの見出しにまとめる
  const firstIndex = (gameId: number) => sessions.findIndex((s) => s.game.id === gameId);
  const grouped = sessions.toSorted((a, b) => firstIndex(a.game.id) - firstIndex(b.game.id));
  for (const [i, s] of grouped.entries()) {
    let section = grouped[i - 1]?.game.id === s.game.id ? "" : `### ${s.game.name}\n`;
    section += `${formatTime(s.startedAt)}〜　**${s.participants.length}人**${s.recruitCount ? `　📣 **@${s.recruitCount}** 募集中` : ""}\n`;
    section += s.note ? `📝 ${s.note}\n` : "";
    section += `${s.participants.map((p) => `・${p.user.displayName}`).join("\n")}\n`;
    if (s.needsConfirmation) {
      section += "⏰ 長時間更新がありません。終わっていたら終了してください\n";
    }
    if (description.length + section.length + 100 > MAX_LENGTH) {
      description += "...省略: 続きはWebアプリで確認できます\n";
      break;
    }
    description += section;
  }
  return {
    ...replyEmbed(title, description + GAMES_LINK, undefined, ctx.now),
    components: joinButtons(
      // ボタンの数に上限があるため、募集中のゲームを優先する
      sessions
        .toSorted((a, b) => Number(b.recruitCount !== null) - Number(a.recruitCount !== null))
        .slice(0, MAX_BUTTONS)
        .map((s) => ({
          sessionId: s.id,
          label: `${s.game.name}に参加`.slice(0, MAX_LABEL_LENGTH),
        })),
    ),
  };
}

/** 本人の操作を実行し、通知を送って結果を返す（業務エラーは利用者向けのメッセージにする） */
async function operate(
  ctx: CommandContext,
  run: (db: Db, user: User) => Promise<{ game: GameRef; events: Array<GameEvent> }>,
  messages: { success: (game: GameRef) => string; failure: string },
): Promise<MessageData> {
  const db = await ctx.db();
  const actor = await findActor(ctx, db);
  if (!actor.ok) {
    return actor.error;
  }
  return replyOnAppError(async () => {
    const { game, events } = await run(db, actor.value);
    await notify(ctx, db, events);
    return reply(messages.success(game));
  }, messages.failure);
}

async function start(ctx: CommandContext) {
  const gameId = getInteger(ctx.interaction, "game");
  if (gameId === null) {
    return reply("ゲームを候補から選んでください。");
  }
  const note = getString(ctx.interaction, "memo");
  return operate(ctx, (db, user) => startGame(db, { gameId, note, actor: user, now: ctx.now }), {
    success: (game) => `「${game.name}」を開始しました。`,
    failure: "ゲームを開始できませんでした。",
  });
}

async function recruit(ctx: CommandContext) {
  const gameId = getInteger(ctx.interaction, "game");
  const recruitCount = getInteger(ctx.interaction, "ninzu");
  if (gameId === null || recruitCount === null) {
    return reply("ゲームと募集する人数を候補から選んでください。");
  }
  const note = getString(ctx.interaction, "memo");
  return operate(
    ctx,
    (db, user) => recruitPlayers(db, { gameId, note, recruitCount, actor: user, now: ctx.now }),
    {
      success: (game) => `「${game.name}」を一緒に遊ぶ人を @${recruitCount} 募集しました。`,
      failure: "募集できませんでした。",
    },
  );
}

async function leave(ctx: CommandContext) {
  return operate(ctx, (db, user) => leaveGame(db, { actor: user, now: ctx.now }), {
    success: (game) => `「${game.name}」から抜けました。`,
    failure: "ゲームから抜けられませんでした。",
  });
}

async function end(ctx: CommandContext) {
  const db = await ctx.db();
  const actor = await findActor(ctx, db);
  if (!actor.ok) {
    return actor.error;
  }
  const session = await activeSessionOfUser(db, actor.value.id);
  if (!session) {
    return reply(
      `参加中のゲームはありません。ほかのゲームの終了はWebアプリから行ってください。\n${GAMES_LINK}`,
    );
  }
  return operate(
    ctx,
    (_, user) => endGame(db, { sessionId: session.id, actor: user, now: ctx.now }),
    {
      success: (game) => `「${game.name}」を終了しました。`,
      failure: "ゲームを終了できませんでした。",
    },
  );
}

export const gameCommand: Command = {
  name: "game",
  // 状況の確認は全員に、操作の結果は本人にだけ表示する（操作は通知で全員に伝わる）
  privateByDefault: (interaction) => getSubcommand(interaction) !== "now",
  async execute(ctx) {
    switch (getSubcommand(ctx.interaction)) {
      case "now":
        return showNow(ctx);
      case "start":
        return start(ctx);
      case "bosyu":
        return recruit(ctx);
      case "leave":
        return leave(ctx);
      case "end":
        return end(ctx);
      default:
        return reply("不明な操作です。");
    }
  },
  async autocomplete(ctx) {
    const input = gameNameKey(getFocusedValue(ctx.interaction));
    const games = await listGames(await ctx.db(), { now: ctx.now });
    return games
      .filter((g) => gameNameKey(g.name).includes(input))
      .map((g) => ({ name: g.name, value: g.id }));
  },
};

export const gameComponents: Array<ComponentHandler> = [
  {
    prefix: GAME_JOIN_PREFIX,
    // ボタンは全員が見る通知に付いているため、書き換えずに押した人にだけ結果を返す
    replyPrivately: true,
    async execute(ctx, arg) {
      const sessionId = Number(arg);
      if (!Number.isSafeInteger(sessionId)) {
        return reply("ゲームに参加できませんでした。");
      }
      return operate(ctx, (db, user) => joinGame(db, { sessionId, actor: user, now: ctx.now }), {
        success: (game) => `「${game.name}」に参加しました。`,
        failure: "ゲームに参加できませんでした。",
      });
    },
  },
];
