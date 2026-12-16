// 部室・鍵に関するコマンド: /status /exit /key /give /call
import type { RoomKeys } from "../../domain/keys.ts";
import { listKeys, transferKey } from "../../domain/keys.ts";
import { findUserByDiscordId } from "../../domain/users.ts";
import type { RoomStatus } from "../../domain/rooms.ts";
import { currentVisitOf, exitRoom, getRoomStatuses } from "../../domain/rooms.ts";
import { AppError } from "../../lib/errors.ts";
import { recordView } from "../../view-logs.ts";
import { findActor, notify, replyOnAppError } from "../account.ts";
import { formatTime, getString, getUserId, mentionOf, reply, replyEmbed } from "../options.ts";
import type { Command, ComponentHandler } from "../types.ts";
import { ButtonStyle, ComponentType } from "../types.ts";

const MAX_LENGTH = 4096;

function statusSection(status: RoomStatus) {
  let section = `### 🚪 ${status.room.name}\n${status.isOpen ? "🟢 開室中" : "🔴 閉室"}`;
  if (status.isOpen && status.openedBy && status.openedAt) {
    section += ` （${status.openedBy.displayName}が${formatTime(status.openedAt)}に開室）`;
  }
  section += "\n";
  if (status.occupants.length === 0) {
    section += "入室者なし\n";
  } else {
    section += `**入室中: ${status.occupants.length}人**\n`;
    for (const o of status.occupants) {
      section += `・${o.user.displayName}（${formatTime(o.enteredAt)}〜）\n`;
    }
  }
  return section;
}

export const statusCommand: Command = {
  name: "status",
  async execute(ctx) {
    if (ctx.discordUserId) {
      ctx.waitUntil(
        recordView(ctx.env.VIEW_LOGS_DB, {
          source: "discord",
          category: "room_status",
          discordId: ctx.discordUserId,
        }),
      );
    }
    const room = getString(ctx.interaction, "room");
    let results = await getRoomStatuses(await ctx.db());
    if (results.length === 0) {
      return reply("部室情報が登録されていません。");
    }
    if (room) {
      const roomId = Number.parseInt(room, 10);
      if (Number.isNaN(roomId)) {
        return reply("部室番号は数字で指定してください。省略すると全部室を表示します。");
      }
      results = results.filter((r) => (r.ok ? r.status.room.id : r.room.id) === roomId);
      if (results.length === 0) {
        return reply(`ID ${roomId} の部室が見つかりません。`);
      }
    }

    let description = "";
    for (const result of results) {
      const section = result.ok
        ? statusSection(result.status)
        : `### 🚪 ${result.room.name}\n⚠️ 状況取得に失敗しました\n`;
      if (description.length + section.length + 50 > MAX_LENGTH) {
        description += "...省略: 表示しきれない部室があります";
        break;
      }
      description += section;
    }
    return replyEmbed("🏠 部室状況", description, undefined, ctx.now);
  },
};

/**
 * 本人の退室。在室できる部室は1人1室のため、部室の指定はいらない。
 * 学生証のタッチし忘れを後から直す用途なので、確認のボタンは出さない（入室は学生証でやり直せる）。
 */
export const exitCommand: Command = {
  name: "exit",
  privateByDefault: true,
  async execute(ctx) {
    const db = await ctx.db();
    const actor = await findActor(ctx, db);
    if (!actor.ok) {
      return actor.error;
    }
    const user = actor.value;
    const visit = await currentVisitOf(db, user.id);
    if (!visit) {
      return reply("現在どの部室にも入室していません。");
    }
    try {
      const events = await exitRoom(db, {
        roomId: visit.roomId,
        userId: user.id,
        actor: user,
        now: ctx.now,
        source: "discord",
      });
      await notify(ctx, db, events);
      const room = events[0]!.room;
      const closed = events.some((e) => e.type === "room_closed");
      return reply(
        `${room.name}から退室しました。${closed ? "\n最後の退室だったため、閉室にしました。" : ""}`,
      );
    } catch (error) {
      // 調べた後に学生証のタッチなどで既に退室していた場合
      if (error instanceof AppError) {
        return reply(`退室できませんでした。\n・${error.message}`);
      }
      throw error;
    }
  },
};

function keySection(room: RoomKeys) {
  let section = `### 🚪 ${room.room.name}（${room.room.roomNumber}）\n`;
  const holders = room.keys.flatMap((k) => (k.holder ? [k.holder] : []));
  if (holders.length === 0) {
    return `${section}鍵持ちはいません\n\n`;
  }
  for (const holder of holders) {
    section += `🔑 ${mentionOf(holder)}\n`;
  }
  return `${section}\n`;
}

export const keyCommand: Command = {
  name: "key",
  async execute(ctx) {
    const room = getString(ctx.interaction, "room");
    const rooms = await listKeys(await ctx.db());
    if (rooms.length === 0) {
      return reply("部室情報が登録されていません。");
    }
    if (room) {
      const target = rooms.find((r) => r.room.id === Number.parseInt(room, 10));
      if (!target) {
        return reply(`第${room}部室が見つかりません。`);
      }
      return replyEmbed("🔑 鍵持ち", keySection(target), undefined, ctx.now);
    }
    let description = "";
    for (const r of rooms) {
      const section = keySection(r);
      if (description.length + section.length + 50 > MAX_LENGTH) {
        description += "...省略: 表示しきれない部室があります";
        break;
      }
      description += section;
    }
    return replyEmbed("🔑 鍵持ち一覧", description, undefined, ctx.now);
  },
};

const GIVE_PREFIX = "key-give";
const GIVE_KEEP_PREFIX = "key-keep";

/**
 * 自分の鍵を他の部員に渡す。渡す相手を取り違えると戻すのに相手の操作が必要になるため、
 * ボタンで確認してから譲渡する。admin / manager による代理の譲渡は Web で行う。
 */
export const giveCommand: Command = {
  name: "give",
  privateByDefault: true,
  async execute(ctx) {
    const targetDiscordId = getUserId(ctx.interaction, "to");
    const roomInput = getString(ctx.interaction, "room");
    if (!targetDiscordId) {
      return reply("鍵を渡す相手を指定してください。");
    }
    const db = await ctx.db();
    const actor = await findActor(ctx, db);
    if (!actor.ok) {
      return actor.error;
    }
    const user = actor.value;
    const target = await findUserByDiscordId(db, targetDiscordId);
    if (!target) {
      return reply("指定した相手の Rooms のアカウントが見つかりません。");
    }
    if (target.id === user.id) {
      return reply("自分自身には渡せません。");
    }

    // 部室の指定がなく、持っている鍵が1つだけならその部室の鍵を渡す
    const rooms = (await listKeys(db)).filter((r) => r.keys.some((k) => k.holder?.id === user.id));
    const room = roomInput
      ? rooms.find((r) => r.room.id === Number.parseInt(roomInput, 10))
      : rooms.length === 1
        ? rooms[0]
        : undefined;
    if (!room) {
      if (rooms.length === 0) {
        return reply("鍵を持っていません。");
      }
      if (roomInput) {
        return reply(`第${roomInput}部室の鍵を持っていません。`);
      }
      return reply("複数の部室の鍵を持っています。`room` で部室を指定してください。");
    }
    if (room.keys.some((k) => k.holder?.id === target.id)) {
      return reply(`${target.displayName}さんは既に${room.room.name}の鍵を持っています。`);
    }

    return {
      content: `${room.room.name}（${room.room.roomNumber}）の鍵を ${mentionOf(target)} に渡しますか？`,
      components: [
        {
          type: ComponentType.ACTION_ROW,
          components: [
            {
              type: ComponentType.BUTTON,
              style: ButtonStyle.PRIMARY,
              label: "渡す",
              // 押した人ではなく、確認を表示した時点の所持者から渡す（権限は domain で確認する）
              custom_id: `${GIVE_PREFIX}:${room.room.id}:${user.id}:${target.id}`,
            },
            {
              type: ComponentType.BUTTON,
              style: ButtonStyle.SECONDARY,
              label: "やめる",
              custom_id: GIVE_KEEP_PREFIX,
            },
          ],
        },
      ],
    };
  },
};

export const keyComponents: Array<ComponentHandler> = [
  {
    prefix: GIVE_PREFIX,
    async execute(ctx, arg) {
      const [roomId, fromUserId, toUserId] = arg.split(":").map(Number);
      if (![roomId, fromUserId, toUserId].every((n) => Number.isSafeInteger(n))) {
        return { content: "鍵を渡せませんでした。", components: [] };
      }
      const db = await ctx.db();
      return replyOnAppError(async () => {
        const actor = await findActor(ctx, db);
        if (!actor.ok) {
          return { ...actor.error, components: [] };
        }
        const event = await transferKey(db, {
          roomId: roomId!,
          fromUserId: fromUserId!,
          toUserId: toUserId!,
          actor: actor.value,
          now: ctx.now,
        });
        if (event.type !== "key_transferred") {
          throw new Error(`unexpected event ${event.type}`);
        }
        await notify(ctx, db, [event]);
        return {
          content: `${event.room.name}（${event.room.roomNumber}）の鍵を ${mentionOf(event.to)} に渡しました。`,
          components: [],
        };
      }, "鍵を渡せませんでした。");
    },
  },
  {
    prefix: GIVE_KEEP_PREFIX,
    async execute() {
      return { content: "鍵を渡すのをやめました。", components: [] };
    },
  },
];

export const callCommand: Command = {
  name: "call",
  async execute(ctx) {
    const room = getString(ctx.interaction, "room");
    if (!room) {
      return reply("部室番号を指定してください。");
    }
    const rooms = await listKeys(await ctx.db());
    const target = rooms.find((r) => r.room.id === Number.parseInt(room, 10));
    if (!target) {
      return reply(`第${room}部室が見つかりません。`);
    }
    const holders = target.keys.flatMap((k) => (k.holder ? [k.holder] : []));
    if (holders.length === 0) {
      return reply(`${target.room.name}（${target.room.roomNumber}）には現在鍵持ちがいません。`);
    }
    return {
      content: `🔑 **${target.room.name}** の鍵持ちメンション:\n${holders.map(mentionOf).join(" ")}`,
    };
  },
};
