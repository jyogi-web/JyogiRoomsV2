// 学生証リーダー（Raspberry Pi）向け API
// 旧システムと同じ URL・ヘッダー・レスポンス形式を維持している（リーダー側の変更は不要）
//   POST /api/rooms/:room_id/touch
//   X-Api-Key: <READER_API_KEY>
//   { "card_uid": "...", "student_id": "...", "student_name": "..." }
// 再送の判定のため、Idempotency-Key ヘッダー（または request_id）を付けることができる（任意）。
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import { handleTouch } from "../domain/cards.ts";
import type { AppEnv } from "../env.ts";
import { AppError } from "../lib/errors.ts";
import { notifyAfterResponse } from "../notify.ts";
import { validate } from "../middleware.ts";
import { timingSafeEqual } from "../lib/crypto.ts";

export const requireReaderKey = createMiddleware<AppEnv>(async (c, next) => {
  const expected = c.env.READER_API_KEY;
  // キーが未設定の場合は誰も利用できない（設定漏れで無認証にならないようにする）
  if (!expected) {
    return c.json({ error: "Server configuration error" }, 401);
  }
  const provided = c.req.header("X-Api-Key") ?? "";
  if (!timingSafeEqual(provided, expected)) {
    return c.json({ error: "Invalid API Key" }, 401);
  }
  await next();
});

const touchBody = z.object({
  card_uid: z.string().min(1).max(100),
  student_id: z.string().max(50).nullish(),
  student_name: z.string().max(100).nullish(),
  request_id: z.string().max(100).nullish(),
});

export const readerRoutes = new Hono<AppEnv>().post(
  "/rooms/:roomId/touch",
  requireReaderKey,
  validate("param", z.object({ roomId: z.coerce.number().int().positive() })),
  validate("json", touchBody),
  async (c) => {
    const body = c.req.valid("json");
    try {
      const result = await handleTouch(c.get("db"), {
        roomId: c.req.valid("param").roomId,
        cardUid: body.card_uid,
        studentId: body.student_id,
        studentName: body.student_name,
        requestKey: c.req.header("Idempotency-Key") ?? body.request_id ?? null,
        now: new Date(),
      });
      await notifyAfterResponse(c, result.events);
      return c.json(result.response, result.status);
    } catch (error) {
      // 業務エラーはリーダーが表示できるよう { error } で返す（旧システムと同じ）
      if (error instanceof AppError) {
        return c.json({ error: error.message }, error.status);
      }
      throw error;
    }
  },
);
