import { describe, expect, test } from "vite-plus/test";
import {
  createVisitPlan,
  deleteVisitPlan,
  listVisitPlans,
  updateVisitPlan,
} from "../src/domain/visit-plans.ts";
import type { Actor } from "../src/domain/users.ts";
import { activeVisits, createUser, jst, openRoomIds, setupTestDb } from "./helpers.ts";

const db = setupTestDb();
const now = jst("2026-12-14 23:30");

const create = (
  actor: Actor,
  options: { date?: string; roomId?: number; slots?: number[]; openEnded?: boolean } = {},
) =>
  createVisitPlan(db, {
    date: options.date ?? "2026-12-15",
    roomId: options.roomId ?? 2,
    time: { slots: options.slots ?? [3], openEnded: options.openEnded ?? false },
    actor,
    now,
  });
const list = (from = "2026-12-14", to = "2026-12-21") => listVisitPlans(db, { from, to });

describe("来室予定", () => {
  test("「2限」と「4限から終了未定」のような離れた時間帯を1つの予定に登録できる", async () => {
    const user = await createUser(db);
    await create(user, { slots: [4, 2, 4], openEnded: true });
    expect(await list()).toMatchObject([
      {
        date: "2026-12-15",
        room: { id: 2 },
        user: { id: user.id },
        slots: [2, 4],
        openEnded: true,
      },
    ]);
  });

  test("他の人や他の部室と重なっても登録でき、入退室の記録には影響しない", async () => {
    const [a, b] = [await createUser(db), await createUser(db)];
    await create(a);
    await create(b);
    await create(a, { roomId: 3 });
    expect((await list()).map((p) => [p.room.id, p.user.id])).toEqual([
      [2, a.id],
      [2, b.id],
      [3, a.id],
    ]);
    expect(await activeVisits(db)).toEqual([]);
    expect(await openRoomIds(db)).toEqual([]);
  });

  test("同じ人が同じ日・部室に二重に登録できない（同時に送信しても1件になる）", async () => {
    const user = await createUser(db);
    const results = await Promise.allSettled([create(user), create(user), create(user)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    await expect(create(user)).rejects.toThrow("既に登録されています");
  });

  test("日本時間の今日から登録でき、過去の日付や不正な入力は登録できない", async () => {
    const user = await createUser(db);
    await create(user, { date: "2026-12-14" });
    await expect(create(user, { date: "2026-12-13" })).rejects.toThrow("過去の日付");
    await expect(create(user, { date: "2026-02-30" })).rejects.toThrow("日付の形式");
    await expect(create(user, { slots: [] })).rejects.toThrow("1つ以上");
    await expect(create(user, { slots: [0] })).rejects.toThrow("時間帯の指定");
    await expect(create(user, { slots: [7] })).rejects.toThrow("時間帯の指定");
    await expect(create(user, { roomId: 99 })).rejects.toThrow("部室が見つかりません");
  });

  test("変更・削除できるのは本人と管理者だけ。過去の予定は変更できない", async () => {
    const [user, other] = [await createUser(db), await createUser(db)];
    const manager = await createUser(db, { role: "manager" });
    const id = await create(user);
    const update = (actor: Actor, slots: number[], at = now) =>
      updateVisitPlan(db, { id, time: { slots, openEnded: false }, actor, now: at });

    await expect(update(other, [1])).rejects.toMatchObject({ status: 403 });
    await expect(deleteVisitPlan(db, { id, actor: other })).rejects.toMatchObject({ status: 403 });
    await update(user, [1, 2]);
    await update(manager, [5, 6]);
    expect((await list())[0]!.slots).toEqual([5, 6]);
    await expect(update(user, [1], jst("2026-12-16 00:00"))).rejects.toThrow("過去の日付");

    await deleteVisitPlan(db, { id, actor: manager });
    expect(await list()).toEqual([]);
    await expect(update(user, [1])).rejects.toMatchObject({ status: 404 });
  });

  test("指定した期間の予定だけを返す", async () => {
    const user = await createUser(db);
    await create(user, { date: "2026-12-20" });
    await create(user, { date: "2026-12-21" });
    expect((await list()).map((p) => p.date)).toEqual(["2026-12-20"]);
  });
});
