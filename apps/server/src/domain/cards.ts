// 学生証（NFCカード）の登録と、学生証リーダーからのタッチ処理
//
// 登録の流れ
// 1. Web で部室を選び、自分の学籍番号を入力して登録を開始する（その部室のリーダーで2分間だけ受け付ける）
// 2. その部室のリーダーに未登録の学生証をかざすと、学籍番号が一致する申請にだけ読み取り結果が記録される
// 3. Web で読み取り結果を確認して確定する
//
// 学籍番号で照合するため、同じ部室で別の人が未登録のカードをかざしても、
// その人の学籍番号・氏名が申請者に表示されることも、誤って登録されることもない。
// 一致しないカードが読み取られた場合は、誰のカードかは記録せず、その日時だけを記録して申請者に知らせる。
// リーダーとの通信内容（API）は旧システムから変更していない。
import { and, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { nfcCards, nfcRegistrationRequests, readerRequests, rooms } from "../db/schema.ts";
import {
  PG_UNIQUE_VIOLATION,
  badRequest,
  notFound,
  pgErrorCode,
  unprocessable,
} from "../lib/errors.ts";
import { DAY_MS, toJstIso } from "../lib/time.ts";
import type { RoomOperationEvent } from "./rooms.ts";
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

/**
 * 学籍番号を比較用に正規化する（全角→半角、大文字→小文字、空白・ハイフンを除去）。
 * 学籍番号として扱えない値は null
 */
export function normalizeStudentId(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value.normalize("NFKC").toLowerCase().replace(/[\s-]/g, "");
  return /^[0-9a-z]{4,20}$/.test(normalized) ? normalized : null;
}

function toRegistration(row: typeof nfcRegistrationRequests.$inferSelect, now: Date) {
  const state: RegistrationState =
    row.expiresAt <= now ? "expired" : row.cardUid ? "read" : "waiting";
  return {
    id: row.id,
    roomId: row.roomId,
    state,
    expiresAt: row.expiresAt,
    /** 読み取った学生証の情報（申請者が入力した学籍番号と一致した場合のみ記録される） */
    studentId: row.studentId,
    studentName: row.studentName,
    /** 学籍番号が一致しないカードが最後に読み取られた日時 */
    rejectedAt: row.rejectedAt,
  };
}

export async function startRegistration(
  db: Db,
  args: { userId: number; roomId: number; studentId: string; now: Date },
) {
  const { userId, roomId, now } = args;
  const expectedStudentId = normalizeStudentId(args.studentId);
  if (!expectedStudentId) {
    throw badRequest("学籍番号を正しく入力してください");
  }
  return db.transaction(async (tx) => {
    const [room] = await tx.select({ id: rooms.id }).from(rooms).where(eq(rooms.id, roomId));
    if (!room) {
      throw notFound("部室が見つかりません");
    }

    if (await getCardOf(tx, userId)) {
      throw unprocessable("既に学生証が登録されています");
    }

    // 期限切れの申請（学籍番号を含む）と、本人の古い申請を削除する
    await tx.delete(nfcRegistrationRequests).where(lt(nfcRegistrationRequests.expiresAt, now));
    await tx.delete(nfcRegistrationRequests).where(eq(nfcRegistrationRequests.userId, userId));

    const [created] = await tx
      .insert(nfcRegistrationRequests)
      .values({
        userId,
        roomId,
        expectedStudentId,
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

/** タッチの処理結果。422 はリーダーにエラーメッセージを表示させる（旧システムと同じ形式） */
export type TouchResult =
  | { status: 200; response: TouchResponse; events: Array<RoomOperationEvent> }
  | { status: 422; response: { error: string }; events: Array<RoomOperationEvent> };

/**
 * 学生証のタッチを処理する。
 * - 登録済みの学生証: 入室 / 退室 / 移動
 * - 未登録の学生証: その部室で学籍番号が一致する登録申請があれば読み取り結果を記録、なければエラー
 * requestKey が同じリクエストが再送された場合は、処理を繰り返さず最初の結果を返す。
 */
export async function handleTouch(
  db: Db,
  input: TouchInput,
): Promise<TouchResult & { replayed: boolean }> {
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
        .set({ responseStatus: processed.status, responseBody: processed.response })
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
    const { replay: _replay, ...processed } = result;
    return { ...processed, replayed: false };
  }

  const [stored] = await db
    .select({ status: readerRequests.responseStatus, responseBody: readerRequests.responseBody })
    .from(readerRequests)
    .where(
      and(
        eq(readerRequests.roomId, input.roomId),
        eq(readerRequests.requestKey, input.requestKey!),
      ),
    );
  return stored.status === 422
    ? {
        status: 422,
        response: stored.responseBody as { error: string },
        events: [],
        replayed: true,
      }
    : { status: 200, response: stored.responseBody as TouchResponse, events: [], replayed: true };
}

async function processTouch(tx: Db, input: TouchInput & { cardUid: string }): Promise<TouchResult> {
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
    return { status: 200, response, events: result.events };
  }

  // 期限切れの申請（入力された学籍番号を含む）を残さないよう、ここでも削除する
  // （期限切れ直後は画面に「時間切れ」と表示できるよう、少し時間をおいてから削除する）
  await tx
    .delete(nfcRegistrationRequests)
    .where(lt(nfcRegistrationRequests.expiresAt, new Date(input.now.getTime() - 10 * 60 * 1000)));

  // 未登録の学生証: この部室で受付中の登録申請のうち、学籍番号が一致するものに記録する
  const pendings = await tx
    .select()
    .from(nfcRegistrationRequests)
    .where(
      and(
        eq(nfcRegistrationRequests.roomId, input.roomId),
        isNull(nfcRegistrationRequests.cardUid),
        gt(nfcRegistrationRequests.expiresAt, input.now),
      ),
    )
    .for("update");
  const readStudentId = normalizeStudentId(input.studentId);
  const matched = readStudentId
    ? pendings.filter((p) => p.expectedStudentId === readStudentId)
    : [];

  // 一致する申請がちょうど1件のときだけ受け付ける
  // （同じ学籍番号の申請が複数ある場合は、どちらの申請か判断できないため受け付けない）
  if (matched.length !== 1) {
    if (pendings.length > 0) {
      // 申請者には「一致しないカードが読み取られた」ことだけを知らせる（カードの情報は記録しない）
      await tx
        .update(nfcRegistrationRequests)
        .set({ rejectedAt: input.now, updatedAt: input.now })
        .where(
          inArray(
            nfcRegistrationRequests.id,
            pendings.map((p) => p.id),
          ),
        );
    }
    return { status: 422, response: { error: "未登録のカードです" }, events: [] };
  }

  const request = matched[0]!;
  await tx
    .update(nfcRegistrationRequests)
    .set({
      cardUid: input.cardUid,
      studentId: input.studentId?.trim() || null,
      studentName: input.studentName?.trim() || null,
      updatedAt: input.now,
    })
    .where(eq(nfcRegistrationRequests.id, request.id));

  const user = await findUserById(tx, request.userId);
  const response: TouchResponse = {
    action: "registration",
    user: { id: request.userId, display_name: user ? displayNameOf(user) : "" },
    card_uid: input.cardUid,
    timestamp,
  };
  return { status: 200, response, events: [] };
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
