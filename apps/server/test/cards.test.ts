import { describe, expect, test } from "vite-plus/test";
import {
  cancelRegistration,
  confirmRegistration,
  deleteCardOf,
  getCardOf,
  getRegistration,
  handleTouch,
  normalizeStudentId,
  startRegistration,
} from "../src/domain/cards.ts";
import { actionOf, activeVisits, createUser, jst, setupTestDb } from "./helpers.ts";

const db = setupTestDb();
const now = jst("2026-12-14 10:00");
const after = (seconds: number) => new Date(now.getTime() + seconds * 1000);

/** 学生証をかざす（学籍番号・氏名はリーダーが学生証から読み取った値） */
const touch = (
  roomId: number,
  cardUid: string,
  card: { studentId?: string; studentName?: string } = {
    studentId: "s24a001",
    studentName: "テスト　タロウ",
  },
  at = now,
) => handleTouch(db, { roomId, cardUid, ...card, now: at });

const start = (userId: number, roomId = 1, studentId = "s24a001", at = now) =>
  startRegistration(db, { userId, roomId, studentId, now: at });

describe("学籍番号の正規化", () => {
  test.each([
    ["s24a001", "s24a001"],
    ["S24A001", "s24a001"],
    ["Ｓ２４Ａ００１", "s24a001"],
    [" s24-a001 ", "s24a001"],
  ])("%s → %s", (input, expected) => {
    expect(normalizeStudentId(input)).toBe(expected);
  });

  test("学籍番号として扱えない値は null", () => {
    expect(normalizeStudentId("")).toBeNull();
    expect(normalizeStudentId("ab")).toBeNull();
    expect(normalizeStudentId("s24a001; DROP")).toBeNull();
  });
});

describe("学生証の登録", () => {
  test("入力した学籍番号と一致する学生証を、その部室のリーダーでかざすと登録できる", async () => {
    const user = await createUser(db);
    const request = await start(user.id, 1, "S24A001");
    expect(request.state).toBe("waiting");

    const touched = await touch(1, "NEWCARD", undefined, after(10));
    expect(touched).toMatchObject({
      status: 200,
      response: { action: "registration", user: { id: user.id }, card_uid: "NEWCARD" },
    });
    // 登録処理では入退室しない
    expect(await activeVisits(db)).toEqual([]);

    const read = await getRegistration(db, { id: request.id, userId: user.id, now: after(15) });
    expect(read).toMatchObject({
      state: "read",
      studentId: "s24a001",
      studentName: "テスト　タロウ",
    });

    await confirmRegistration(db, { id: request.id, userId: user.id, now: after(20) });
    expect(await getCardOf(db, user.id)).toMatchObject({ cardUid: "NEWCARD" });

    // 登録後は入退室に使える
    expect(actionOf(await touch(1, "NEWCARD", undefined, after(30)))).toBe("enter");
  });

  test("同じ部室で別の人が未登録の学生証をかざしても、その人の情報は記録・表示されず登録もされない", async () => {
    const user = await createUser(db);
    const request = await start(user.id, 1, "s24a001");

    const other = await touch(
      1,
      "OTHERCARD",
      { studentId: "s24a999", studentName: "ベツノ　ヒト" },
      after(5),
    );
    expect(other).toMatchObject({ status: 422, response: { error: "未登録のカードです" } });

    const registration = await getRegistration(db, {
      id: request.id,
      userId: user.id,
      now: after(6),
    });
    // 一致しないカードが読み取られたことだけが分かる
    expect(registration).toMatchObject({
      state: "waiting",
      studentId: null,
      studentName: null,
      rejectedAt: after(5),
    });
    await expect(
      confirmRegistration(db, { id: request.id, userId: user.id, now: after(7) }),
    ).rejects.toThrow("まだ読み取られていません");

    // その後、本人の学生証をかざせば登録できる
    expect(actionOf(await touch(1, "MYCARD", undefined, after(8)))).toBe("registration");
  });

  test("学籍番号を読み取れないカード（学生証以外の IC カードなど）は登録されない", async () => {
    const user = await createUser(db);
    const request = await start(user.id);
    const result = await touch(1, "IC-CARD", {}, after(5));
    expect(result.status).toBe(422);
    expect(
      (await getRegistration(db, { id: request.id, userId: user.id, now: after(6) })).state,
    ).toBe("waiting");
  });

  test("別の部室のリーダーでかざした学生証は登録されない", async () => {
    const user = await createUser(db);
    await start(user.id, 1);
    expect((await touch(2, "NEWCARD", undefined, after(5))).status).toBe(422);
  });

  test("同じ部室で複数の部員が同時に登録できる（それぞれ自分の学生証だけが登録される）", async () => {
    const a = await createUser(db);
    const b = await createUser(db);
    const requestA = await start(a.id, 1, "s24a001");
    const requestB = await start(b.id, 1, "s24b002");

    await touch(1, "CARD-B", { studentId: "s24b002", studentName: "ビー" }, after(5));
    await touch(1, "CARD-A", { studentId: "s24a001", studentName: "エー" }, after(6));

    expect(
      await getRegistration(db, { id: requestA.id, userId: a.id, now: after(7) }),
    ).toMatchObject({
      state: "read",
      studentName: "エー",
    });
    expect(
      await getRegistration(db, { id: requestB.id, userId: b.id, now: after(7) }),
    ).toMatchObject({
      state: "read",
      studentName: "ビー",
    });
  });

  test("同じ学籍番号の申請が複数ある場合は、どちらにも登録しない", async () => {
    const a = await createUser(db);
    const b = await createUser(db);
    await start(a.id, 1, "s24a001");
    await start(b.id, 1, "s24a001");
    expect((await touch(1, "CARD", undefined, after(5))).status).toBe(422);
  });

  test("期限切れの申請では登録が成立しない", async () => {
    const user = await createUser(db);
    const request = await start(user.id);
    await touch(1, "CARD", undefined, after(60));
    await expect(
      confirmRegistration(db, { id: request.id, userId: user.id, now: after(121) }),
    ).rejects.toThrow("有効期限");
    expect(await getCardOf(db, user.id)).toBeNull();

    // 期限切れの申請に学生証は記録されない
    const request2 = await start(user.id, 1, "s24a001", after(200));
    expect((await touch(1, "LATE", undefined, after(400))).status).toBe(422);
    expect(
      (await getRegistration(db, { id: request2.id, userId: user.id, now: after(400) })).state,
    ).toBe("expired");
  });

  test("キャンセルした申請では登録が成立しない", async () => {
    const user = await createUser(db);
    const request = await start(user.id);
    await touch(1, "CARD", undefined, after(10));
    await cancelRegistration(db, { id: request.id, userId: user.id });
    await expect(
      confirmRegistration(db, { id: request.id, userId: user.id, now: after(20) }),
    ).rejects.toThrow("見つかりません");
  });

  test("他人の申請は確認・確定できない", async () => {
    const owner = await createUser(db);
    const other = await createUser(db);
    const request = await start(owner.id);
    await touch(1, "CARD", undefined, after(10));
    await expect(getRegistration(db, { id: request.id, userId: other.id, now })).rejects.toThrow(
      "見つかりません",
    );
    await expect(
      confirmRegistration(db, { id: request.id, userId: other.id, now }),
    ).rejects.toThrow("見つかりません");
  });

  test("学籍番号が正しくない形式の場合は登録を開始できない", async () => {
    const user = await createUser(db);
    await expect(start(user.id, 1, "??")).rejects.toThrow("学籍番号を正しく入力してください");
  });

  test("1人に2枚目の学生証は登録できず、登録済みなら解除してから再登録する", async () => {
    const user = await createUser(db, { cardUid: "FIRST" });
    await expect(start(user.id)).rejects.toThrow("既に学生証が登録されています");
    await deleteCardOf(db, user.id);
    const request = await start(user.id);
    await touch(1, "SECOND", undefined, after(5));
    await confirmRegistration(db, { id: request.id, userId: user.id, now: after(10) });
    expect(await getCardOf(db, user.id)).toMatchObject({ cardUid: "SECOND" });
  });

  test("登録済みの学生証をかざすと、登録ではなく持ち主の入退室になる", async () => {
    await createUser(db, { cardUid: "TAKEN" });
    const user = await createUser(db);
    const request = await start(user.id);
    expect(actionOf(await touch(1, "TAKEN", undefined, after(5)))).toBe("enter");
    expect(
      (await getRegistration(db, { id: request.id, userId: user.id, now: after(6) })).state,
    ).toBe("waiting");
  });

  test("一致しないカードの読み取り（エラー）も再送の判定の対象になる", async () => {
    const user = await createUser(db);
    await start(user.id);
    const first = await handleTouch(db, {
      roomId: 1,
      cardUid: "X",
      studentId: "zzz999",
      now: after(5),
      requestKey: "k1",
    });
    const resent = await handleTouch(db, {
      roomId: 1,
      cardUid: "X",
      studentId: "zzz999",
      now: after(6),
      requestKey: "k1",
    });
    expect(first.status).toBe(422);
    expect(resent).toMatchObject({
      status: 422,
      replayed: true,
      response: { error: "未登録のカードです" },
    });
  });
});
