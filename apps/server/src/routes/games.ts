// ゲーム状況の API（ログインが必要）
import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";
import type { GameEvent } from "../domain/game-sessions.ts";
import * as games from "../domain/games.ts";
import { isAdminOrManager } from "../domain/users.ts";
import type { AppEnv } from "../env.ts";
import { requireUser, validate } from "../middleware.ts";
import { notifyAfterResponse } from "../notify.ts";
import { publicUser } from "./api.ts";

const HISTORY_PAGE_SIZE = 20;

const id = z.coerce.number().int().positive();
const sessionParam = z.object({ sessionId: id });
const gameBody = z.object({ gameId: z.number().int().positive() });
const details = {
  note: z.string().max(200).nullable(),
  recruitCount: z.number().int().min(1).max(games.RECRUIT_MAX).nullable(),
};
const startBody = gameBody.extend(z.object(details).partial().shape);

/** 操作した人と日時 */
const operation = (c: Context<AppEnv>) => ({ actor: c.get("user"), now: new Date() });

async function respond(c: Context<AppEnv>, result: { events: Array<GameEvent> }) {
  await notifyAfterResponse(c, result.events);
  return c.json({ ok: true });
}

export const gameRoutes = new Hono<AppEnv>()
  .use(requireUser)

  .get("/status", async (c) => {
    const db = c.get("db");
    const user = c.get("user");
    const { room, sessions } = await games.getGameStatus(db, new Date());
    return c.json({
      room,
      // 開始・参加できる（第２部室に入室中）か
      isInside: await games.isInGameRoom(db, user.id),
      sessions: sessions.map((s) => {
        const participantIds = s.participants.map((p) => p.user.id);
        return {
          id: s.id,
          game: s.game,
          startedBy: publicUser(s.startedBy),
          startedAt: s.startedAt,
          lastActivityAt: s.lastActivityAt,
          note: s.note,
          recruitCount: s.recruitCount,
          needsConfirmation: s.needsConfirmation,
          participants: s.participants.map((p) => ({
            user: publicUser(p.user),
            joinedAt: p.joinedAt,
          })),
          isJoined: participantIds.includes(user.id),
          canManage: games.canManageSession(user, { startedById: s.startedBy.id, participantIds }),
        };
      }),
    });
  })

  // ---------------------------------------------------------------- ゲームの名前
  .get("/titles", async (c) => {
    const list = await games.listGames(c.get("db"), {
      now: new Date(),
      includeHidden: isAdminOrManager(c.get("user")),
    });
    return c.json({ games: list });
  })
  .post("/titles", validate("json", z.object({ name: z.string().max(200) })), async (c) => {
    const { name } = c.req.valid("json");
    const game = await games.createGame(c.get("db"), { name, ...operation(c) });
    return c.json({ game }, 201);
  })
  .patch(
    "/titles/:gameId",
    validate("param", z.object({ gameId: id })),
    validate("json", z.object({ hidden: z.boolean() })),
    async (c) => {
      const { gameId } = c.req.valid("param");
      const { hidden } = c.req.valid("json");
      await games.setGameHidden(c.get("db"), { gameId, hidden, ...operation(c) });
      return c.json({ ok: true });
    },
  )

  // ---------------------------------------------------------------- 開始・参加・退出・終了
  .post("/sessions", validate("json", startBody), async (c) => {
    const body = c.req.valid("json");
    return respond(c, await games.startGame(c.get("db"), { ...body, ...operation(c) }));
  })
  .patch(
    "/sessions/:sessionId",
    validate("param", sessionParam),
    validate("json", z.object(details)),
    async (c) => {
      const { sessionId } = c.req.valid("param");
      const body = c.req.valid("json");
      return respond(
        c,
        await games.updateSessionDetails(c.get("db"), { sessionId, ...body, ...operation(c) }),
      );
    },
  )
  .post("/sessions/:sessionId/join", validate("param", sessionParam), async (c) => {
    const { sessionId } = c.req.valid("param");
    return respond(c, await games.joinGame(c.get("db"), { sessionId, ...operation(c) }));
  })
  .post("/leave", async (c) => respond(c, await games.leaveGame(c.get("db"), operation(c))))
  .post("/sessions/:sessionId/end", validate("param", sessionParam), async (c) => {
    const { sessionId } = c.req.valid("param");
    return respond(c, await games.endGame(c.get("db"), { sessionId, ...operation(c) }));
  })
  .post(
    "/sessions/:sessionId/change",
    validate("param", sessionParam),
    validate("json", gameBody),
    async (c) => {
      const { sessionId } = c.req.valid("param");
      const { gameId } = c.req.valid("json");
      return respond(
        c,
        await games.changeGame(c.get("db"), { sessionId, gameId, ...operation(c) }),
      );
    },
  )
  .post("/sessions/:sessionId/confirm", validate("param", sessionParam), async (c) => {
    const { sessionId } = c.req.valid("param");
    await games.confirmPlaying(c.get("db"), { sessionId, ...operation(c) });
    return c.json({ ok: true });
  })

  // ---------------------------------------------------------------- 履歴
  .get("/history", validate("query", z.object({ beforeId: id.optional() })), async (c) => {
    // 続きがあるかを調べるため1件多く取得する
    const rows = await games.listGameHistory(c.get("db"), {
      beforeId: c.req.valid("query").beforeId,
      limit: HISTORY_PAGE_SIZE + 1,
    });
    const page = rows.slice(0, HISTORY_PAGE_SIZE);
    return c.json({
      sessions: page.map((s) => ({ ...s, participants: s.participants.map(publicUser) })),
      nextBeforeId: rows.length > HISTORY_PAGE_SIZE ? page.at(-1)!.id : null,
    });
  });
