import { describe, expect, test } from "vite-plus/test";
import {
  cancelRegistration,
  confirmRegistration,
  deleteCardOf,
  getCardOf,
  getRegistration,
  handleTouch,
  startRegistration,
} from "../src/domain/cards.ts";
import { activeVisits, createUser, jst, setupTestDb } from "./helpers.ts";

const db = setupTestDb();
const now = jst("2026-12-14 10:00");
const after = (seconds: number) => new Date(now.getTime() + seconds * 1000);

const touch = (roomId: number, cardUid: string, at = now) =>
  handleTouch(db, {
    roomId,
    cardUid,
    studentId: "s24a001",
    studentName: "テスト　タロウ",
    now: at,
  });

describe("学生証の登録", () => {
  test("登録を開始した部室でかざした学生証を、確認後に登録できる", async () => {
    const user = await createUser(db);
    const request = await startRegistration(db, { userId: user.id, roomId: 1, now });
    expect(request.state).toBe("waiting");

    const touched = await touch(1, "NEWCARD", after(10));
    expect(touched.response).toMatchObject({
      action: "registration",
      user: { id: user.id },
      card_uid: "NEWCARD",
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
    expect((await touch(1, "NEWCARD", after(30))).response.action).toBe("enter");
  });

  test("別の部室のリーダーでかざした学生証は登録されない", async () => {
    const user = await createUser(db);
    await startRegistration(db, { userId: user.id, roomId: 1, now });
    await expect(touch(2, "OTHER", after(5))).rejects.toThrow("未登録のカードです");
  });

  test("同じ部室で同時に登録できるのは1人まで", async () => {
    const a = await createUser(db);
    const b = await createUser(db);
    await startRegistration(db, { userId: a.id, roomId: 1, now });
    await expect(startRegistration(db, { userId: b.id, roomId: 1, now: after(1) })).rejects.toThrow(
      "他の部員が登録中",
    );
    // 別の部室なら登録できる
    await startRegistration(db, { userId: b.id, roomId: 2, now: after(1) });
    // 期限が切れれば登録できる
    await startRegistration(db, { userId: b.id, roomId: 1, now: after(180) });
  });

  test("期限切れの申請では登録が成立しない", async () => {
    const user = await createUser(db);
    const request = await startRegistration(db, { userId: user.id, roomId: 1, now });
    await touch(1, "CARD", after(60));
    await expect(
      confirmRegistration(db, { id: request.id, userId: user.id, now: after(121) }),
    ).rejects.toThrow("有効期限");
    expect(await getCardOf(db, user.id)).toBeNull();
    // 期限切れの申請に学生証は記録されない
    const request2 = await startRegistration(db, { userId: user.id, roomId: 1, now: after(200) });
    await expect(touch(1, "LATE", after(400))).rejects.toThrow("未登録のカードです");
    expect(
      (await getRegistration(db, { id: request2.id, userId: user.id, now: after(400) })).state,
    ).toBe("expired");
  });

  test("キャンセルした申請では登録が成立しない", async () => {
    const user = await createUser(db);
    const request = await startRegistration(db, { userId: user.id, roomId: 1, now });
    await touch(1, "CARD", after(10));
    await cancelRegistration(db, { id: request.id, userId: user.id });
    await expect(
      confirmRegistration(db, { id: request.id, userId: user.id, now: after(20) }),
    ).rejects.toThrow("見つかりません");
  });

  test("他人の申請は確認・確定できない", async () => {
    const owner = await createUser(db);
    const other = await createUser(db);
    const request = await startRegistration(db, { userId: owner.id, roomId: 1, now });
    await touch(1, "CARD", after(10));
    await expect(getRegistration(db, { id: request.id, userId: other.id, now })).rejects.toThrow(
      "見つかりません",
    );
    await expect(
      confirmRegistration(db, { id: request.id, userId: other.id, now }),
    ).rejects.toThrow("見つかりません");
  });

  test("学生証の情報が読み取れていない場合は登録できない", async () => {
    const user = await createUser(db);
    const request = await startRegistration(db, { userId: user.id, roomId: 1, now });
    await handleTouch(db, { roomId: 1, cardUid: "IC-CARD", now: after(5) });
    await expect(
      confirmRegistration(db, { id: request.id, userId: user.id, now: after(10) }),
    ).rejects.toThrow("読み取れませんでした");
  });

  test("1人に2枚目の学生証は登録できず、登録済みなら解除してから再登録する", async () => {
    const user = await createUser(db, { cardUid: "FIRST" });
    await expect(startRegistration(db, { userId: user.id, roomId: 1, now })).rejects.toThrow(
      "既に学生証が登録されています",
    );
    await deleteCardOf(db, user.id);
    const request = await startRegistration(db, { userId: user.id, roomId: 1, now });
    await touch(1, "SECOND", after(5));
    await confirmRegistration(db, { id: request.id, userId: user.id, now: after(10) });
    expect(await getCardOf(db, user.id)).toMatchObject({ cardUid: "SECOND" });
  });

  test("他人に登録済みの学生証は登録できない（DB の一意制約でも防ぐ）", async () => {
    await createUser(db, { cardUid: "TAKEN" });
    const user = await createUser(db);
    const request = await startRegistration(db, { userId: user.id, roomId: 1, now });
    // 登録済みの学生証をかざすと、登録ではなく持ち主の入退室になる
    expect((await touch(1, "TAKEN", after(5))).response.action).toBe("enter");
    expect(
      (await getRegistration(db, { id: request.id, userId: user.id, now: after(6) })).state,
    ).toBe("waiting");
  });
});
