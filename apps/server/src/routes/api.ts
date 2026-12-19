// Web アプリ向け API（ログインが必要）
// ここで定義した型は Web 側から `hc<AppType>` で型付きで呼び出せる（apps/web/src/lib/api.ts）
import { Hono } from "hono";
import { z } from "zod";
import * as cards from "../domain/cards.ts";
import * as keys from "../domain/keys.ts";
import * as reservations from "../domain/reservations.ts";
import * as rooms from "../domain/rooms.ts";
import * as visitPlans from "../domain/visit-plans.ts";
import * as stats from "../domain/stats.ts";
import { listAppUpdates } from "../domain/admin.ts";
import type { UserSummary } from "../domain/users.ts";
import { canForceExit, isAdmin, isAdminOrManager, listUserSummaries } from "../domain/users.ts";
import type { AppEnv } from "../env.ts";
import { badRequest } from "../lib/errors.ts";
import { jstDateString, parseJstDate } from "../lib/time.ts";
import { requireUser, validate } from "../middleware.ts";
import { notifyAfterResponse } from "../notify.ts";
import { VIEW_CATEGORIES, recordView } from "../view-logs.ts";

/** Web に返すユーザー情報（Discord ID などは含めない） */
export function publicUser(user: UserSummary) {
  return {
    id: user.id,
    displayName: user.displayName,
    username: user.username,
    avatarUrl: user.avatarUrl,
  };
}

const idParam = z.object({ id: z.coerce.number().int().positive() });
const roomParam = z.object({ roomId: z.coerce.number().int().positive() });
const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const periodSchema = z.enum(stats.PERIODS).default("all");

const reservationBody = z.object({
  date: dateString,
  startTime: z.string(),
  endTime: z.string(),
  purpose: z.string().max(100).nullish(),
});

const visitPlanTime = z.object({
  slots: z.array(z.number().int()).max(visitPlans.LAST_SLOT),
  openEnded: z.boolean(),
});

function serializeReservation(r: reservations.Reservation) {
  return {
    id: r.id,
    startAt: r.startAt,
    endAt: r.endAt,
    purpose: r.purpose,
    user: publicUser(r.user),
  };
}

export const apiRoutes = new Hono<AppEnv>()
  .use(requireUser)

  // ---------------------------------------------------------------- ユーザー
  .get("/me", async (c) => {
    const user = c.get("user");
    const db = c.get("db");
    const [keyRoomIds, visit, card] = await Promise.all([
      rooms.keyRoomIdsOf(db, user.id),
      rooms.currentVisitOf(db, user.id),
      cards.getCardOf(db, user.id),
    ]);
    c.executionCtx.waitUntil(
      recordView(c.env.VIEW_LOGS_DB, { source: "web", category: "app", userId: user.id }),
    );
    return c.json({
      user: {
        id: user.id,
        displayName: user.displayName,
        username: user.username,
        avatarUrl: user.avatarUrl,
        role: user.role,
      },
      permissions: {
        admin: isAdmin(user),
        adminOrManager: isAdminOrManager(user),
        forceExit: canForceExit(user),
      },
      keyRoomIds,
      currentVisit: visit ? { roomId: visit.roomId, enteredAt: visit.enteredAt } : null,
      hasCard: Boolean(card),
    });
  })
  .get("/users", async (c) => {
    const users = await listUserSummaries(c.get("db"));
    return c.json({ users: users.map(publicUser) });
  })
  .post(
    "/view-logs",
    validate("json", z.object({ category: z.enum(VIEW_CATEGORIES) })),
    async (c) => {
      const { category } = c.req.valid("json");
      c.executionCtx.waitUntil(
        recordView(c.env.VIEW_LOGS_DB, { source: "web", category, userId: c.get("user").id }),
      );
      return c.json({ ok: true });
    },
  )

  // ---------------------------------------------------------------- 部室
  .get("/rooms", async (c) => {
    const db = c.get("db");
    const user = c.get("user");
    const [results, keyRoomIds] = await Promise.all([
      rooms.getRoomStatuses(db),
      rooms.keyRoomIdsOf(db, user.id),
    ]);
    return c.json({
      rooms: results.map((r) => {
        if (!r.ok) {
          return { ok: false as const, room: r.room, error: r.error };
        }
        const s = r.status;
        const canOperate = isAdminOrManager(user) || keyRoomIds.includes(s.room.id);
        return {
          ok: true as const,
          room: s.room,
          isOpen: s.isOpen,
          openedAt: s.openedAt,
          openedBy: s.openedBy ? publicUser(s.openedBy) : null,
          occupants: s.occupants.map((o) => ({ user: publicUser(o.user), enteredAt: o.enteredAt })),
          keyHolders: s.keyHolders.map(publicUser),
          keyCount: s.keyCount,
          canOpen: canOperate && !s.isOpen,
          canClose: canOperate && s.isOpen,
        };
      }),
    });
  })
  .post("/rooms/:roomId/open", validate("param", roomParam), async (c) => {
    const events = await rooms.openRoom(c.get("db"), {
      roomId: c.req.valid("param").roomId,
      actor: c.get("user"),
      now: new Date(),
    });
    await notifyAfterResponse(c, events);
    return c.json({ ok: true });
  })
  .post("/rooms/:roomId/close", validate("param", roomParam), async (c) => {
    const events = await rooms.closeRoom(c.get("db"), {
      roomId: c.req.valid("param").roomId,
      actor: c.get("user"),
      now: new Date(),
    });
    await notifyAfterResponse(c, events);
    return c.json({ ok: true });
  })
  .post("/rooms/:roomId/exit", validate("param", roomParam), async (c) => {
    const user = c.get("user");
    const events = await rooms.exitRoom(c.get("db"), {
      roomId: c.req.valid("param").roomId,
      userId: user.id,
      actor: user,
      now: new Date(),
    });
    await notifyAfterResponse(c, events);
    return c.json({ ok: true });
  })
  .post(
    "/rooms/:roomId/force-exit",
    validate("param", roomParam),
    validate("json", z.object({ userId: z.number().int().positive() })),
    async (c) => {
      const events = await rooms.exitRoom(c.get("db"), {
        roomId: c.req.valid("param").roomId,
        userId: c.req.valid("json").userId,
        actor: c.get("user"),
        now: new Date(),
      });
      await notifyAfterResponse(c, events);
      return c.json({ ok: true });
    },
  )
  .get(
    "/visit-logs",
    validate(
      "query",
      z.object({
        date: dateString.optional(),
        roomId: z.coerce.number().int().positive().optional(),
        userId: z.coerce.number().int().positive().optional(),
      }),
    ),
    async (c) => {
      const query = c.req.valid("query");
      const date = query.date ?? jstDateString(new Date());
      const range = stats.jstDayRange(date);
      if (!range) {
        throw badRequest("日付の形式が正しくありません");
      }
      const { entries, visits } = await rooms.getVisitLogs(c.get("db"), {
        dayStart: range.start,
        dayEnd: range.end,
        roomId: query.roomId,
        userId: query.userId,
      });
      return c.json({
        date,
        logs: entries.map((l) => ({
          type: l.type,
          at: l.at,
          room: l.room,
          user: publicUser(l.user),
          source: l.source,
        })),
        visits: visits.map((v) => ({
          room: v.room,
          user: publicUser(v.user),
          enteredAt: v.enteredAt,
          exitedAt: v.exitedAt,
          source: v.source,
        })),
      });
    },
  )

  // ---------------------------------------------------------------- 予約
  .get(
    "/reservations",
    validate("query", z.object({ from: dateString, to: dateString })),
    async (c) => {
      const { from, to } = c.req.valid("query");
      const fromDate = parseJstDate(from);
      const toDate = parseJstDate(to);
      if (!fromDate || !toDate || toDate <= fromDate) {
        throw badRequest("期間の指定が正しくありません");
      }
      if (toDate.getTime() - fromDate.getTime() > 62 * 24 * 60 * 60 * 1000) {
        throw badRequest("期間は62日以内で指定してください");
      }
      const list = await reservations.listReservations(c.get("db"), { from: fromDate, to: toDate });
      return c.json({ reservations: list.map(serializeReservation) });
    },
  )
  .get("/reservations/upcoming", async (c) => {
    const list = await reservations.listUpcomingReservations(c.get("db"), {
      now: new Date(),
      limit: 10,
    });
    return c.json({ reservations: list.map(serializeReservation) });
  })
  .get("/reservations/:id", validate("param", idParam), async (c) => {
    const reservation = await reservations.findReservation(c.get("db"), c.req.valid("param").id);
    const user = c.get("user");
    return c.json({
      reservation: serializeReservation(reservation),
      canEdit: reservation.user.id === user.id || isAdminOrManager(user),
    });
  })
  .post(
    "/reservations",
    validate("json", reservationBody.extend({ notifyKeyHolders: z.boolean().default(true) })),
    async (c) => {
      const body = c.req.valid("json");
      const event = await reservations.createReservation(c.get("db"), {
        userId: c.get("user").id,
        input: body,
        notifyKeyHolders: body.notifyKeyHolders,
        now: new Date(),
      });
      await notifyAfterResponse(c, [event]);
      return c.json({ reservation: serializeReservation(event.reservation) }, 201);
    },
  )
  .patch(
    "/reservations/:id",
    validate("param", idParam),
    validate("json", reservationBody),
    async (c) => {
      const event = await reservations.updateReservation(c.get("db"), {
        id: c.req.valid("param").id,
        input: c.req.valid("json"),
        actor: c.get("user"),
        now: new Date(),
      });
      await notifyAfterResponse(c, [event]);
      return c.json({ reservation: serializeReservation(event.reservation) });
    },
  )
  .delete("/reservations/:id", validate("param", idParam), async (c) => {
    const event = await reservations.deleteReservation(c.get("db"), {
      id: c.req.valid("param").id,
      actor: c.get("user"),
    });
    await notifyAfterResponse(c, [event]);
    return c.json({ ok: true });
  })

  // ---------------------------------------------------------------- 来室予定
  .get(
    "/visit-plans",
    validate("query", z.object({ from: dateString, to: dateString })),
    async (c) => {
      const { from, to } = c.req.valid("query");
      const fromDate = parseJstDate(from);
      const toDate = parseJstDate(to);
      if (!fromDate || !toDate || toDate <= fromDate) {
        throw badRequest("期間の指定が正しくありません");
      }
      if (toDate.getTime() - fromDate.getTime() > 62 * 24 * 60 * 60 * 1000) {
        throw badRequest("期間は62日以内で指定してください");
      }
      const db = c.get("db");
      const plans = await visitPlans.listVisitPlans(db, { from, to });
      return c.json({
        rooms: await rooms.listRooms(db),
        plans: plans.map((p) => ({
          ...p,
          user: publicUser(p.user),
          canEdit: visitPlans.canEditVisitPlan(c.get("user"), p.user.id),
        })),
      });
    },
  )
  .post(
    "/visit-plans",
    validate(
      "json",
      visitPlanTime.extend({ date: dateString, roomId: z.number().int().positive() }),
    ),
    async (c) => {
      const { date, roomId, ...time } = c.req.valid("json");
      const id = await visitPlans.createVisitPlan(c.get("db"), {
        date,
        roomId,
        time,
        actor: c.get("user"),
        now: new Date(),
      });
      return c.json({ id }, 201);
    },
  )
  .patch(
    "/visit-plans/:id",
    validate("param", idParam),
    validate("json", visitPlanTime),
    async (c) => {
      await visitPlans.updateVisitPlan(c.get("db"), {
        id: c.req.valid("param").id,
        time: c.req.valid("json"),
        actor: c.get("user"),
        now: new Date(),
      });
      return c.json({ ok: true });
    },
  )
  .delete("/visit-plans/:id", validate("param", idParam), async (c) => {
    await visitPlans.deleteVisitPlan(c.get("db"), {
      id: c.req.valid("param").id,
      actor: c.get("user"),
    });
    return c.json({ ok: true });
  })

  // ---------------------------------------------------------------- 鍵
  .get("/keys", async (c) => {
    const list = await keys.listKeys(c.get("db"));
    return c.json({
      rooms: list.map((r) => ({
        room: r.room,
        keys: r.keys.map((k) => ({ id: k.id, holder: k.holder ? publicUser(k.holder) : null })),
      })),
    });
  })
  .post(
    "/rooms/:roomId/key/transfer",
    validate("param", roomParam),
    validate(
      "json",
      z.object({
        fromUserId: z.number().int().positive().optional(),
        toUserId: z.number().int().positive(),
      }),
    ),
    async (c) => {
      const user = c.get("user");
      const body = c.req.valid("json");
      const event = await keys.transferKey(c.get("db"), {
        roomId: c.req.valid("param").roomId,
        fromUserId: body.fromUserId ?? user.id,
        toUserId: body.toUserId,
        actor: user,
        now: new Date(),
      });
      await notifyAfterResponse(c, [event]);
      return c.json({ ok: true });
    },
  )
  .post(
    "/rooms/:roomId/key/assign",
    validate("param", roomParam),
    validate("json", z.object({ toUserId: z.number().int().positive() })),
    async (c) => {
      const event = await keys.assignKey(c.get("db"), {
        roomId: c.req.valid("param").roomId,
        toUserId: c.req.valid("json").toUserId,
        actor: c.get("user"),
        now: new Date(),
      });
      await notifyAfterResponse(c, [event]);
      return c.json({ ok: true });
    },
  )
  .post(
    "/rooms/:roomId/key/unassign",
    validate("param", roomParam),
    validate("json", z.object({ userId: z.number().int().positive() })),
    async (c) => {
      const event = await keys.unassignKey(c.get("db"), {
        roomId: c.req.valid("param").roomId,
        userId: c.req.valid("json").userId,
        actor: c.get("user"),
        now: new Date(),
      });
      await notifyAfterResponse(c, [event]);
      return c.json({ ok: true });
    },
  )

  // ---------------------------------------------------------------- 学生証
  .get("/card", async (c) => {
    const card = await cards.getCardOf(c.get("db"), c.get("user").id);
    return c.json({
      card: card
        ? {
            studentId: card.studentId,
            studentName: card.studentName,
            registeredAt: card.createdAt,
            cardUidSuffix: card.cardUid.slice(-4),
          }
        : null,
    });
  })
  .delete("/card", async (c) => {
    await cards.deleteCardOf(c.get("db"), c.get("user").id);
    return c.json({ ok: true });
  })
  .post(
    "/card/registrations",
    validate(
      "json",
      z.object({ roomId: z.number().int().positive(), studentId: z.string().min(1).max(40) }),
    ),
    async (c) => {
      const body = c.req.valid("json");
      const registration = await cards.startRegistration(c.get("db"), {
        userId: c.get("user").id,
        roomId: body.roomId,
        studentId: body.studentId,
        now: new Date(),
      });
      return c.json({ registration }, 201);
    },
  )
  .get("/card/registrations/:id", validate("param", idParam), async (c) => {
    const registration = await cards.getRegistration(c.get("db"), {
      id: c.req.valid("param").id,
      userId: c.get("user").id,
      now: new Date(),
    });
    return c.json({ registration });
  })
  .post("/card/registrations/:id/confirm", validate("param", idParam), async (c) => {
    await cards.confirmRegistration(c.get("db"), {
      id: c.req.valid("param").id,
      userId: c.get("user").id,
      now: new Date(),
    });
    return c.json({ ok: true });
  })
  .delete("/card/registrations/:id", validate("param", idParam), async (c) => {
    await cards.cancelRegistration(c.get("db"), {
      id: c.req.valid("param").id,
      userId: c.get("user").id,
    });
    return c.json({ ok: true });
  })

  // ---------------------------------------------------------------- 統計
  .get("/stats/me", validate("query", z.object({ period: periodSchema })), async (c) => {
    const db = c.get("db");
    if (!(await stats.isStatsEnabled(db))) {
      return c.json({ enabled: false as const });
    }
    const user = c.get("user");
    const result = await stats.getMyStats(db, {
      userId: user.id,
      period: c.req.valid("query").period,
      now: new Date(),
    });
    c.executionCtx.waitUntil(
      recordView(c.env.VIEW_LOGS_DB, { source: "web", category: "stats", userId: user.id }),
    );
    return c.json({ enabled: true as const, stats: result });
  })
  .get(
    "/stats/ranking",
    validate(
      "query",
      z.object({
        type: z.enum(["visits", "duration"]).default("visits"),
        period: periodSchema,
        roomId: z.coerce.number().int().positive().optional(),
      }),
    ),
    async (c) => {
      const db = c.get("db");
      if (!(await stats.isStatsEnabled(db))) {
        return c.json({ enabled: false as const });
      }
      const query = c.req.valid("query");
      const ranking = await stats.getRanking(db, { ...query, now: new Date() });
      c.executionCtx.waitUntil(
        recordView(c.env.VIEW_LOGS_DB, {
          source: "web",
          category: "ranking",
          userId: c.get("user").id,
        }),
      );
      return c.json({
        enabled: true as const,
        ranking: ranking.map((r) => ({ rank: r.rank, value: r.value, user: publicUser(r.user) })),
      });
    },
  )

  // ---------------------------------------------------------------- 更新情報
  .get("/app-updates", async (c) => {
    return c.json({ appUpdates: await listAppUpdates(c.get("db")) });
  });
