// Discord への通知（旧システムの DiscordNotifier と同じ文面・送信先）
//
// - 通知は操作が DB に確定した後に送る。送信に失敗しても操作は取り消さない
// - Bot トークンや送信先が未設定の環境（ローカル開発など）では、送信内容をログに出すだけにする
import type { Env } from "../env.ts";
import type { GameEvent } from "../domain/game-sessions.ts";
import { gameNameKey } from "../domain/games.ts";
import type { KeyEvent } from "../domain/keys.ts";
import type { ReservationEvent } from "../domain/reservations.ts";
import type { ExitSource, RoomEvent, RoomRef } from "../domain/rooms.ts";
import type { UserSummary } from "../domain/users.ts";
import { formatDuration } from "../bot/options.ts";
import { toJstParts } from "../lib/time.ts";
import type { ActionRow } from "../bot/types.ts";
import { ButtonStyle, ComponentType } from "../bot/types.ts";
import { postChannelMessage } from "./rest.ts";
import { logError } from "../lib/log.ts";

export type NotificationEvent = RoomEvent | KeyEvent | ReservationEvent | GameEvent;

export interface DiscordMessage {
  content?: string;
  embeds?: Array<{
    title?: string;
    description?: string;
    color?: number;
    timestamp?: string;
  }>;
  components?: Array<ActionRow>;
  allowed_mentions?: { parse?: Array<string>; users?: Array<string> };
}

/** 送信先チャンネルとメッセージ */
export interface OutgoingMessage {
  channel: "announce" | "entry" | "game";
  /** ゲームの通知のとき、そのゲームの名前（ゲームごとのスレッドに送るため） */
  gameName?: string;
  body: DiscordMessage;
}

const COLORS = { green: 0x00cc66, orange: 0xff9900, blue: 0x0099ff, red: 0xff3333 } as const;

export const GAMES_LINK = "[Webアプリで見る](https://rooms.jyogi.net/games)";

/** 「参加する」ボタンの custom_id の prefix（押されたときの処理は bot/commands/games.ts） */
export const GAME_JOIN_PREFIX = "game-join";

const noteLine = (note: string | null) => (note ? `\n📝 ${note}` : "");

/** 押した本人がゲームに参加するボタン */
export function joinButtons(items: Array<{ sessionId: number; label: string }>): Array<ActionRow> {
  return [
    {
      type: ComponentType.ACTION_ROW,
      components: items.map(({ sessionId, label }) => ({
        type: ComponentType.BUTTON,
        style: ButtonStyle.SUCCESS,
        label,
        custom_id: `${GAME_JOIN_PREFIX}:${sessionId}`,
      })),
    },
  ];
}

/** 部室番号ごとのカスタム絵文字（じょぎ Discord サーバーの絵文字） */
const ROOM_EMOJIS: Record<string, string> = {
  "322": "<:dai1:1225676713384607764>",
  "321": "<:dai2:1225677193779216426>",
  "224": "<:dai3:1363112241897017565>",
};
const ACTION_EMOJIS = {
  room_opened: "<:ake:1225676720493822003>",
  room_closed: "<:shime:1225676717478252736>",
};

const EXIT_SOURCE_LABELS: Record<Exclude<ExitSource, "forced">, string> = {
  nfc: "NFCタッチ",
  web: "Webアプリ",
  discord: "Discord",
  room_close: "閉室時の一斉退室",
};

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

export function mention(user: UserSummary) {
  return user.discordId ? `<@${user.discordId}>` : user.displayName;
}

const roomLabel = (room: RoomRef) => `${room.name}（${room.roomNumber}）`;

function formatDateTime(startAt: Date, endAt: Date) {
  const s = toJstParts(startAt);
  const e = toJstParts(endAt);
  const hm = (p: { hour: number; minute: number }) =>
    `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
  return `${s.month}/${s.day}(${WEEKDAYS[s.weekday]}) ${hm(s)} ~ ${hm(e)}`;
}

function embed(title: string, description: string, color: number, now: Date): DiscordMessage {
  return { embeds: [{ title, description, color, timestamp: now.toISOString() }] };
}

/**
 * 出来事から送信するメッセージを組み立てる。
 * keyHolders は予約作成時にメンションする鍵の所持者。
 */
export function buildMessages(
  event: NotificationEvent,
  options: { now: Date; keyHolders?: Array<UserSummary> },
): Array<OutgoingMessage> {
  const { now } = options;
  switch (event.type) {
    case "room_opened":
    case "room_closed":
      return [
        {
          channel: "announce",
          body: {
            content: `${ROOM_EMOJIS[event.room.roomNumber] ?? "🚪"} ${ACTION_EMOJIS[event.type]}`,
          },
        },
      ];
    case "room_entered": {
      // 学生証による入室が標準のため、Web からの入室だけ方法を表示する
      const source = event.source === "web" ? `\n⏏️ ${EXIT_SOURCE_LABELS.web}` : "";
      return [
        {
          channel: "entry",
          body: embed(
            "🟢 入室しました",
            `🚪 ${roomLabel(event.room)}\n👤 ${mention(event.user)}${source}`,
            COLORS.green,
            now,
          ),
        },
      ];
    }
    case "room_exited": {
      const source =
        event.source === "forced"
          ? `${mention(event.exitedBy)}による代理退室`
          : EXIT_SOURCE_LABELS[event.source];
      return [
        {
          channel: "entry",
          body: embed(
            "🟠 退室しました",
            `🚪 ${roomLabel(event.room)}\n👤 ${mention(event.user)}\n⏏️ ${source}`,
            COLORS.orange,
            now,
          ),
        },
      ];
    }
    case "key_transferred":
      return [
        {
          channel: "announce",
          body: embed(
            "🔑 鍵が譲渡されました",
            `🚪 ${roomLabel(event.room)}\n${mention(event.from)} → ${mention(event.to)}`,
            COLORS.blue,
            now,
          ),
        },
      ];
    case "key_assigned":
      return [
        {
          channel: "announce",
          body: embed(
            "🔑 鍵が割り当てられました",
            `🚪 ${roomLabel(event.room)}\n${mention(event.to)} に割り当て`,
            COLORS.green,
            now,
          ),
        },
      ];
    case "key_unassigned":
      return [
        {
          channel: "announce",
          body: embed(
            "🔑 鍵の割り当てが解除されました",
            `🚪 ${roomLabel(event.room)}\n${mention(event.from)} の割り当てを解除`,
            COLORS.orange,
            now,
          ),
        },
      ];
    case "reservation_created":
    case "reservation_updated":
    case "reservation_destroyed": {
      const titles = {
        reservation_created: ["📅 予約が作成されました", COLORS.green],
        reservation_updated: ["📝 予約が更新されました", COLORS.orange],
        reservation_destroyed: ["🗑️ 予約が削除されました", COLORS.red],
      } as const;
      const [title, color] = titles[event.type];
      const r = event.reservation;
      const messages: Array<OutgoingMessage> = [
        {
          channel: "announce",
          body: embed(
            title,
            `${mention(r.user)} の予約\n📅 ${formatDateTime(r.startAt, r.endAt)}\n📝 ${r.purpose || "なし"}`,
            color,
            now,
          ),
        },
      ];
      const holders = (options.keyHolders ?? []).filter((h) => h.discordId);
      if (event.type === "reservation_created" && event.notifyKeyHolders && holders.length > 0) {
        messages.push({
          channel: "announce",
          body: {
            content: `🔑 ${holders.map(mention).join(" ")}\n上記の日時に部室を開けられる方はリアクションをお願いします！`,
          },
        });
      }
      return messages;
    }
    case "game_recruiting":
      return [
        {
          channel: "game",
          gameName: event.game.name,
          body: {
            ...embed(
              "📣 参加者募集",
              `${event.room.name}で **${event.game.name}** を一緒に遊ぶ人を **@${event.recruitCount}** 募集中です！（現在${event.count}人）${noteLine(event.note)}\n${GAMES_LINK}`,
              COLORS.green,
              now,
            ),
            components: joinButtons([{ sessionId: event.sessionId, label: "参加する" }]),
          },
        },
      ];
    case "game_started":
    case "game_changed": {
      const details =
        event.type === "game_started"
          ? `${noteLine(event.note)}${event.recruitCount ? `\n📣 **@${event.recruitCount}** 募集中` : ""}`
          : "";
      const [title, summary] =
        event.type === "game_started"
          ? ["🎮 ゲーム開始", `現在、${event.room.name}で **${event.game.name}** をプレイ中です！`]
          : ["🔄 ゲーム変更", `${event.previousGame.name} → **${event.game.name}**`];
      return [
        {
          channel: "game",
          gameName: event.game.name,
          body: {
            ...embed(
              title,
              `${summary}${details}\n👥 ${event.participants.map(mention).join(" ")}\n${GAMES_LINK}`,
              COLORS.blue,
              now,
            ),
            components: joinButtons([{ sessionId: event.sessionId, label: "参加する" }]),
          },
        },
      ];
    }
    case "game_joined":
    case "game_left": {
      const joined = event.type === "game_joined";
      return [
        {
          channel: "game",
          gameName: event.game.name,
          body: embed(
            joined ? "➕ 途中参加" : "➖ 途中退出",
            `${mention(event.user)} が **${event.game.name}** ${joined ? "に参加しました" : "から抜けました"}（現在${event.count}人）`,
            joined ? COLORS.green : COLORS.orange,
            now,
          ),
        },
      ];
    }
    case "game_ended": {
      const seconds = (event.endedAt.getTime() - event.startedAt.getTime()) / 1000;
      return [
        {
          channel: "game",
          gameName: event.game.name,
          body: embed(
            "🏁 ゲーム終了",
            `**${event.game.name}** のプレイが終了しました（${formatDuration(seconds)}）\n👥 ${event.participants.map(mention).join(" ")}`,
            COLORS.orange,
            now,
          ),
        },
      ];
    }
  }
}

type ChannelSettings = Pick<
  Env,
  "ANNOUNCE_CHANNEL_ID" | "ENTRY_CHANNEL_ID" | "GAME_CHANNEL_ID" | "GAME_THREAD_IDS"
>;

/** GAME_THREAD_IDS（「ゲーム名=スレッドID」のカンマ区切り）から、このゲームのスレッドを探す */
function gameThreadIdOf(setting: string | undefined, gameName: string) {
  for (const pair of (setting ?? "").split(",")) {
    const separator = pair.lastIndexOf("=");
    if (separator > 0 && gameNameKey(pair.slice(0, separator)) === gameNameKey(gameName)) {
      return pair.slice(separator + 1).trim() || undefined;
    }
  }
  return undefined;
}

export function channelIdOf(
  env: ChannelSettings,
  message: Pick<OutgoingMessage, "channel" | "gameName">,
) {
  const entry = env.ENTRY_CHANNEL_ID || env.ANNOUNCE_CHANNEL_ID;
  const game =
    (message.gameName && gameThreadIdOf(env.GAME_THREAD_IDS, message.gameName)) ||
    env.GAME_CHANNEL_ID ||
    entry;
  return { announce: env.ANNOUNCE_CHANNEL_ID, entry, game }[message.channel];
}

/** メッセージを送信する。失敗してもログに残すだけで例外は投げない */
export async function sendMessages(env: Env, messages: Array<OutgoingMessage>) {
  for (const message of messages) {
    const channelId = channelIdOf(env, message);
    if (!env.DISCORD_BOT_TOKEN || !channelId) {
      console.info(
        `[通知（未送信: Discord 未設定）] ${message.channel}`,
        JSON.stringify(message.body),
      );
      continue;
    }
    try {
      // 既定ではユーザーへのメンションだけを有効にする（予約の利用目的などに @everyone が含まれていても通知しない）
      await postChannelMessage(env.DISCORD_BOT_TOKEN, channelId, {
        allowed_mentions: { parse: ["users"] },
        ...message.body,
      });
    } catch (error) {
      logError("Discord への通知に失敗しました", error);
    }
  }
}
