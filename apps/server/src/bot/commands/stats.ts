// 統計に関するコマンド: /me /rank
import type { Period } from "../../domain/stats.ts";
import {
  PERIODS,
  PERIOD_LABELS,
  getMyStats,
  getRanking,
  getUserRank,
  isStatsEnabled,
} from "../../domain/stats.ts";
import { findUserByDiscordId } from "../../domain/users.ts";
import { recordView } from "../../view-logs.ts";
import { formatDuration, getInteger, getString, reply, replyEmbed } from "../options.ts";
import type { Command } from "../types.ts";

const UNDER_CONSTRUCTION = "現在工事中です";
const WEB_URL = "https://rooms.jyogi.net";

function rankEmoji(rank: number) {
  if (rank === 1) {
    return "🥇";
  }
  if (rank === 2) {
    return "🥈";
  }
  if (rank === 3) {
    return "🥉";
  }
  return `**${rank}.**`;
}

export const rankCommand: Command = {
  name: "rank",
  async execute(ctx) {
    const type = getString(ctx.interaction, "type") === "duration" ? "duration" : "visits";
    const periodInput = getString(ctx.interaction, "period") ?? "all";
    const period: Period = (PERIODS as ReadonlyArray<string>).includes(periodInput)
      ? (periodInput as Period)
      : "all";
    const room = getString(ctx.interaction, "room");

    const db = await ctx.db();
    if (!(await isStatsEnabled(db))) {
      return reply(UNDER_CONSTRUCTION);
    }
    if (ctx.discordUserId) {
      ctx.waitUntil(
        recordView(ctx.env.VIEW_LOGS_DB, {
          source: "discord",
          category: "ranking",
          discordId: ctx.discordUserId,
        }),
      );
    }

    const ranking = await getRanking(db, {
      type,
      period,
      roomId: room ? Number.parseInt(room, 10) : null,
      now: ctx.now,
      limit: 10,
    });
    if (ranking.length === 0) {
      return reply("該当期間のデータがありません。");
    }

    const typeLabel = type === "visits" ? "訪問日数" : "滞在時間";
    const roomLabel = room ? `🚪第${room}部室` : "🚪全部室";
    const lines = ranking.map((r) => {
      const value = type === "visits" ? `${r.value}日` : formatDuration(r.value);
      return `${rankEmoji(r.rank)} ${r.user.displayName} — ${value}`;
    });
    return replyEmbed(
      `📊 ${typeLabel}ランキング（${PERIOD_LABELS[period]} / ${roomLabel}）`,
      lines.join("\n"),
      undefined,
      ctx.now,
    );
  },
};

export const meCommand: Command = {
  name: "me",
  async execute(ctx) {
    if (!ctx.discordUserId) {
      return reply("ユーザー情報を取得できませんでした。");
    }
    const roomId = getInteger(ctx.interaction, "room");

    const db = await ctx.db();
    if (!(await isStatsEnabled(db))) {
      return reply(UNDER_CONSTRUCTION);
    }
    const user = await findUserByDiscordId(db, ctx.discordUserId);
    if (!user) {
      return reply(
        `Rooms のアカウントが見つかりません。先に Web アプリ（${WEB_URL}）にログインしてください。`,
      );
    }
    ctx.waitUntil(
      recordView(ctx.env.VIEW_LOGS_DB, {
        source: "discord",
        category: "stats",
        discordId: ctx.discordUserId,
      }),
    );

    // 旧システムと同じく、全期間の統計を表示する
    const stats = await getMyStats(db, { userId: user.id, period: "all", now: ctx.now });
    const target = roomId ? stats.perRoom.find((r) => r.room.id === roomId) : null;
    if (roomId && !target) {
      return reply(`第${roomId}部室が見つかりません。`);
    }
    const rank = await getUserRank(db, { userId: user.id, roomId, now: ctx.now });

    const lines: Array<string> = [];
    if (rank.visits.position !== null) {
      lines.push(
        `🏅 訪問日数ランキング: **${rank.visits.position}位** / ${rank.visits.totalUsers}人中`,
      );
    }
    if (rank.duration.position !== null) {
      lines.push(
        `⏱️ 滞在時間ランキング: **${rank.duration.position}位** / ${rank.duration.totalUsers}人中`,
      );
    }
    if (lines.length > 0) {
      lines.push("");
    }
    lines.push(
      `訪問日数: **${target ? target.visitDays : stats.totalVisitDays}日**`,
      `滞在時間: **${formatDuration(target ? target.totalSeconds : stats.totalSeconds)}**`,
    );

    const roomLabel = roomId ? `🚪第${roomId}部室` : "全体";
    return replyEmbed(
      `📊 ${user.displayName} の部室利用統計（${roomLabel}）`,
      lines.join("\n"),
      undefined,
      ctx.now,
    );
  },
};
