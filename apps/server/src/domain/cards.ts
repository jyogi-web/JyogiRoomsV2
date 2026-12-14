// 学生証（NFCカード）の登録と、学生証リーダーからのタッチ処理
//
// 登録の流れ
// 1. Web で部室を選んで登録を開始する（その部室のリーダーで2分間だけ受け付ける）
// 2. その部室のリーダーに未登録の学生証をかざすと、申請に読み取り結果が記録される
// 3. Web で読み取り結果（学籍番号・氏名）を確認し、本人のものであれば確定する
// 登録申請は部室ごとに同時に1件までとし、別の部室・別の利用者の操作で
// 意図しない学生証が登録されないようにしている。
import { and, eq, gt, isNull, lt, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { nfcCards, nfcRegistrationRequests, readerRequests, rooms } from "../db/schema.ts";
import { PG_UNIQUE_VIOLATION, notFound, pgErrorCode, unprocessable } from "../lib/errors.ts";
import { DAY_MS, toJstIso } from "../lib/time.ts";
import type { RoomEvent } from "./rooms.ts";
import { toggleByCard } from "./rooms.ts";
import { displayNameOf, findUserById } from "./users.ts";

/** 登録申請の有効期間 */
export const REGISTRATION_TTL_MS = 2 * 60 * 1000;

// ---------------------------------------------------------------------------
// 登録済みの学生証
// ---------------------------------------------------------------------------

export async function getCardOf(db: Db, userId: number) {
  const [card] = await db
    .select({
      id: nfcCards.id,
      cardUid: nfcCards.cardUid,
      studentId: nfcCards.studentId,
      studentName: nfcCards.studentName,
      createdAt: nfcCards.createdAt,
    })
    .from(nfcCards)
    .where(eq(nfcCards.userId, userId));
  return card ?? null;
}

/** 自分の学生証の登録を解除する */
export async function deleteCardOf(db: Db, userId: number) {
  const deleted = await db
    .delete(nfcCards)
    .where(eq(nfcCards.userId, userId))
    .returning({ id: nfcCards.id });
  if (deleted.length === 0) {
    throw notFound("登録済みの学生証がありません");
  }
}

// ---------------------------------------------------------------------------
// 登録申請
// ---------------------------------------------------------------------------

export type RegistrationState = "waiting" | "read" | "expired";

function toRegistration(row: typeof nfcRegistrationRequests.$inferSelect, now: Date) {
  const state: RegistrationState =
    row.expiresAt <= now ? "expired" : row.cardUid ? "read" : "waiting";
  return {
    id: row.id,
    roomId: row.roomId,
    state,
    expiresAt: row.expiresAt,
    studentId: row.studentId,
    studentName: row.studentName,
  };
}

export async function startRegistration(
  db: Db,
  args: { userId: number; roomId: number; now: Date },
) {
  const { userId, roomId, now } = args;
  return db.transaction(async (tx) => {
    // 同じ部室への同時申請を直列化する
    const [room] = await tx
      .select({ id: rooms.id })
      .from(rooms)
      .where(eq(rooms.id, roomId))
      .for("update");
    if (!room) {
      throw notFound("部室が見つかりません");
    }

    if (await getCardOf(tx, userId)) {
      throw unprocessable("既に学生証が登録されています");
    }

    // 期限切れの申請と、本人の古い申請を削除する
    await tx.delete(nfcRegistrationRequests).where(lt(nfcRegistrationRequests.expiresAt, now));
    await tx.delete(nfcRegistrationRequests).where(eq(nfcRegistrationRequests.userId, userId));

    const [pending] = await tx
      .select({ id: nfcRegistrationRequests.id })
      .from(nfcRegistrationRequests)
      .where(
        and(eq(nfcRegistrationRequests.roomId, roomId), gt(nfcRegistrationRequests.expiresAt, now)),
      );
    if (pending) {
      throw unprocessable("この部室では他の部員が登録中です。しばらく待ってから再度お試しください");
    }

    const [created] = await tx
      .insert(nfcRegistrationRequests)
      .values({
        userId,
        roomId,
        expiresAt: new Date(now.getTime() + REGISTRATION_TTL_MS),
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return toRegistration(created, now);
  });
}

async function findOwnRequest(db: Db, id: number, userId: number) {
  const [row] = await db
    .select()
    .from(nfcRegistrationRequests)
    .where(and(eq(nfcRegistrationRequests.id, id), eq(nfcRegistrationRequests.userId, userId)));
  if (!row) {
    throw notFound("登録申請が見つかりません");
  }
  return row;
}

export async function getRegistration(db: Db, args: { id: number; userId: number; now: Date }) {
  return toRegistration(await findOwnRequest(db, args.id, args.userId), args.now);
}

export async function cancelRegistration(db: Db, args: { id: number; userId: number }) {
  await findOwnRequest(db, args.id, args.userId);
  await db.delete(nfcRegistrationRequests).where(eq(nfcRegistrationRequests.id, args.id));
}

/** 読み取った学生証を本人のものとして登録する */
export async function confirmRegistration(db: Db, args: { id: number; userId: number; now: Date }) {
  try {
    await db.transaction(async (tx) => {
      const [request] = await tx
        .select()
        .from(nfcRegistrationRequests)
        .where(
          and(
            eq(nfcRegistrationRequests.id, args.id),
            eq(nfcRegistrationRequests.userId, args.userId),
          ),
        )
        .for("update");
      if (!request) {
        throw notFound("登録申請が見つかりません");
      }
      if (request.expiresAt <= args.now) {
        throw unprocessable("登録申請の有効期限が切れています。最初からやり直してください");
      }
      if (!request.cardUid) {
        throw unprocessable("学生証がまだ読み取られていません");
      }
      if (!request.studentId || !request.studentName) {
        throw unprocessable("学生証の情報を読み取れませんでした。長めにかざしてみてください");
      }

      await tx.insert(nfcCards).values({
        userId: args.userId,
        cardUid: request.cardUid,
        studentId: request.studentId,
        studentName: request.studentName,
        createdAt: args.now,
        updatedAt: args.now,
      });
      await tx.delete(nfcRegistrationRequests).where(eq(nfcRegistrationRequests.id, request.id));
    });
  } catch (error) {
    // 一意制約: 同じ学生証が登録済み、または本人に別の学生証が登録済み
    if (pgErrorCode(error) === PG_UNIQUE_VIOLATION) {
      throw unprocessable("この学生証、またはあなたのアカウントには既に学生証が登録されています");
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// 学生証リーダーからのタッチ
// ---------------------------------------------------------------------------

export interface TouchInput {
  roomId: number;
  cardUid: string;
  studentId?: string | null;
  studentName?: string | null;
  /** リーダーが付与するリクエストID。再送の判定に使う（省略可） */
  requestKey?: string | null;
  now: Date;
}

/** リーダーへ返すレスポンス（旧システムと同じ形式。リーダーは action と user.display_name を使う） */
export type TouchResponse =
  | {
      action: "enter" | "exit";
      user: { id: number; display_name: string };
      room: { id: number; name: string };
      timestamp: string;
    }
  | {
      action: "registration";
      user: { id: number; display_name: string };
      card_uid: string;
      timestamp: string;
    };

/**
 * 学生証のタッチを処理する。
 * - 登録済みの学生証: 入室 / 退室 / 移動
 * - 未登録の学生証: その部室で登録申請中であれば読み取り結果を記録、なければエラー
 * requestKey が同じリクエストが再送された場合は、処理を繰り返さず最初の結果を返す。
 */
export async function handleTouch(
  db: Db,
  input: TouchInput,
): Promise<{ response: TouchResponse; events: Array<RoomEvent>; replayed: boolean }> {
  const cardUid = input.cardUid.trim();
  if (!cardUid) {
    throw unprocessable("card_uid がありません");
  }

  const result = await db.transaction(async (tx) => {
    const [room] = await tx.select({ id: rooms.id }).from(rooms).where(eq(rooms.id, input.roomId));
    if (!room) {
      throw notFound("部室が見つかりません");
    }

    if (input.requestKey) {
      // 同じ requestKey の処理が進行中なら、その完了を待ってから重複と判定される
      const inserted = await tx
        .insert(readerRequests)
        .values({
          roomId: input.roomId,
          requestKey: input.requestKey,
          responseStatus: 0,
          responseBody: {},
          createdAt: input.now,
        })
        .onConflictDoNothing()
        .returning({ id: readerRequests.id });
      if (inserted.length === 0) {
        return { replay: true as const };
      }
    }

    const processed = await processTouch(tx, { ...input, cardUid });

    if (input.requestKey) {
      await tx
        .update(readerRequests)
        .set({ responseStatus: 200, responseBody: processed.response })
        .where(
          and(
            eq(readerRequests.roomId, input.roomId),
            eq(readerRequests.requestKey, input.requestKey),
          ),
        );
      // 古い記録を掃除する（再送の判定には直近の記録だけあればよい）
      await tx
        .delete(readerRequests)
        .where(lt(readerRequests.createdAt, new Date(input.now.getTime() - DAY_MS)));
    }
    return { replay: false as const, ...processed };
  });

  if (!result.replay) {
    return { response: result.response, events: result.events, replayed: false };
  }

  const [stored] = await db
    .select({ responseBody: readerRequests.responseBody })
    .from(readerRequests)
    .where(
      and(
        eq(readerRequests.roomId, input.roomId),
        eq(readerRequests.requestKey, input.requestKey!),
      ),
    );
  return { response: stored.responseBody as TouchResponse, events: [], replayed: true };
}

async function processTouch(tx: Db, input: TouchInput & { cardUid: string }) {
  const timestamp = toJstIso(input.now);
  const [card] = await tx
    .select({ userId: nfcCards.userId })
    .from(nfcCards)
    .where(eq(nfcCards.cardUid, input.cardUid));

  if (card) {
    const result = await toggleByCard(tx, {
      roomId: input.roomId,
      userId: card.userId,
      now: input.now,
    });
    const response: TouchResponse = {
      action: result.action,
      user: { id: result.user.id, display_name: result.user.displayName },
      room: { id: result.room.id, name: result.room.name },
      timestamp,
    };
    return { response, events: result.events };
  }

  // 未登録の学生証: この部室で受付中の登録申請に記録する
  const [pending] = await tx
    .select()
    .from(nfcRegistrationRequests)
    .where(
      and(
        eq(nfcRegistrationRequests.roomId, input.roomId),
        isNull(nfcRegistrationRequests.cardUid),
        gt(nfcRegistrationRequests.expiresAt, input.now),
      ),
    )
    .orderBy(nfcRegistrationRequests.createdAt)
    .limit(1)
    .for("update");
  if (!pending) {
    throw unprocessable("未登録のカードです");
  }

  await tx
    .update(nfcRegistrationRequests)
    .set({
      cardUid: input.cardUid,
      studentId: input.studentId || null,
      studentName: input.studentName || null,
      updatedAt: input.now,
    })
    .where(eq(nfcRegistrationRequests.id, pending.id));

  const user = await findUserById(tx, pending.userId);
  const response: TouchResponse = {
    action: "registration",
    user: { id: pending.userId, display_name: user ? displayNameOf(user) : "" },
    card_uid: input.cardUid,
    timestamp,
  };
  return { response, events: [] as Array<RoomEvent> };
}

/** 管理画面用: 登録済みの学生証一覧 */
export async function listCards(db: Db) {
  return db
    .select({
      id: nfcCards.id,
      userId: nfcCards.userId,
      studentId: nfcCards.studentId,
      studentName: nfcCards.studentName,
      createdAt: nfcCards.createdAt,
    })
    .from(nfcCards)
    .orderBy(sql`${nfcCards.createdAt} desc`);
}
