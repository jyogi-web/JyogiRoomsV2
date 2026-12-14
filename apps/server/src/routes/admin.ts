// 管理機能の API（admin / manager のみ。一部は admin のみ）
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import * as admin from "../domain/admin.ts";
import { listCards } from "../domain/cards.ts";
import { listKeyTransferLogs } from "../domain/keys.ts";
import { ROLES, getUserSummariesByIds, isAdminOrManager } from "../domain/users.ts";
import type { AppEnv } from "../env.ts";
import { forbidden } from "../lib/errors.ts";
import { requireUser, validate } from "../middleware.ts";
import { VIEW_CATEGORIES, getViewLogStats } from "../view-logs.ts";
import { publicUser } from "./api.ts";
import { syncAnnouncementCache } from "../announcement.ts";

const requireAdminOrManager = createMiddleware<AppEnv>(async (c, next) => {
  if (!isAdminOrManager(c.get("user"))) {
    throw forbidden();
  }
  await next();
});

const idParam = z.object({ id: z.coerce.number().int().positive() });
const appUpdateBody = z.object({
  title: z.string().trim().min(1).max(255),
  description: z.string().trim().min(1),
  releasedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const adminRoutes = new Hono<AppEnv>()
  .use(requireUser, requireAdminOrManager)

  .get("/users", async (c) => c.json({ users: await admin.listUsersForAdmin(c.get("db")) }))
  .get("/users/:id", validate("param", idParam), async (c) => {
    return c.json({
      user: await admin.getUserDetailForAdmin(c.get("db"), c.req.valid("param").id, new Date()),
    });
  })
  .patch(
    "/users/:id",
    validate("param", idParam),
    validate("json", z.object({ role: z.enum(ROLES) })),
    async (c) => {
      await admin.changeUserRole(c.get("db"), {
        userId: c.req.valid("param").id,
        role: c.req.valid("json").role,
        actor: c.get("user"),
      });
      return c.json({ ok: true });
    },
  )
  .post("/users/:id/revoke-sessions", validate("param", idParam), async (c) => {
    await admin.revokeUserSessions(c.get("db"), {
      userId: c.req.valid("param").id,
      actor: c.get("user"),
      now: new Date(),
    });
    return c.json({ ok: true });
  })
  .get("/roles", async (c) => c.json({ roles: await admin.listRolesWithCounts(c.get("db")) }))

  .get("/cards", async (c) => {
    const db = c.get("db");
    const list = await listCards(db);
    const users = await getUserSummariesByIds(
      db,
      list.map((card) => card.userId),
    );
    return c.json({
      cards: list.map(({ userId, ...card }) => ({ ...card, user: publicUser(users.get(userId)!) })),
    });
  })
  .get("/key-transfer-logs", async (c) => {
    const logs = await listKeyTransferLogs(c.get("db"));
    return c.json({
      logs: logs.map((l) => ({
        id: l.id,
        room: l.room,
        from: publicUser(l.from),
        to: publicUser(l.to),
        createdAt: l.createdAt,
      })),
    });
  })

  .get(
    "/view-logs",
    validate("query", z.object({ category: z.enum(VIEW_CATEGORIES).optional() })),
    async (c) => {
      if (!c.env.VIEW_LOGS_DB) {
        return c.json({ available: false as const });
      }
      const stats = await getViewLogStats(c.env.VIEW_LOGS_DB, {
        days: 30,
        recentLimit: 100,
        category: c.req.valid("query").category,
      });
      // 閲覧者を Rooms のユーザーに対応付ける（Web は users.id、Discord は Discord ID で記録している）
      const db = c.get("db");
      const all = await admin.listUsersForAdmin(db);
      const byId = new Map(all.map((u) => [u.id, u]));
      const byDiscordId = new Map(
        all.flatMap((u) => (u.discordId ? [[u.discordId, u] as const] : [])),
      );
      return c.json({
        available: true as const,
        days: 30,
        ...stats,
        recent: stats.recent.map((r) => {
          const user = r.user_id
            ? byId.get(r.user_id)
            : r.discord_id
              ? byDiscordId.get(r.discord_id)
              : undefined;
          return {
            id: r.id,
            source: r.source,
            category: r.category,
            viewedAt: r.viewed_at,
            user: user
              ? { id: user.id, displayName: user.displayName, username: user.username }
              : null,
          };
        }),
      });
    },
  )

  .get("/settings", async (c) => c.json({ settings: await admin.getSettings(c.get("db")) }))
  .patch("/settings", validate("json", z.object({ statsEnabled: z.boolean() })), async (c) => {
    await admin.updateSettings(c.get("db"), {
      statsEnabled: c.req.valid("json").statsEnabled,
      actor: c.get("user"),
      now: new Date(),
    });
    return c.json({ ok: true });
  })

  .get("/announcement", async (c) =>
    c.json({
      announcement: await admin.getAnnouncement(c.get("db")),
      defaultMessage: admin.DEFAULT_ANNOUNCEMENT_MESSAGE,
    }),
  )
  .patch(
    "/announcement",
    validate(
      "json",
      z.object({
        enabled: z.boolean(),
        hour: z.number().int().min(0).max(23),
        minute: z.number().int().min(0).max(59),
        message: z.string().max(2000),
      }),
    ),
    async (c) => {
      const value = c.req.valid("json");
      await admin.updateAnnouncement(c.get("db"), { value, actor: c.get("user"), now: new Date() });
      await syncAnnouncementCache(c.env, value);
      return c.json({ ok: true });
    },
  )

  .get("/app-updates", async (c) => {
    if (c.get("user").role !== "admin") {
      throw forbidden("この機能は開発者のみ利用できます");
    }
    return c.json({ appUpdates: await admin.listAppUpdates(c.get("db")) });
  })
  .post("/app-updates", validate("json", appUpdateBody), async (c) => {
    const id = await admin.createAppUpdate(c.get("db"), {
      value: c.req.valid("json"),
      actor: c.get("user"),
      now: new Date(),
    });
    return c.json({ id }, 201);
  })
  .patch(
    "/app-updates/:id",
    validate("param", idParam),
    validate("json", appUpdateBody),
    async (c) => {
      await admin.updateAppUpdate(c.get("db"), {
        id: c.req.valid("param").id,
        value: c.req.valid("json"),
        actor: c.get("user"),
        now: new Date(),
      });
      return c.json({ ok: true });
    },
  )
  .delete("/app-updates/:id", validate("param", idParam), async (c) => {
    await admin.deleteAppUpdate(c.get("db"), { id: c.req.valid("param").id, actor: c.get("user") });
    return c.json({ ok: true });
  });
