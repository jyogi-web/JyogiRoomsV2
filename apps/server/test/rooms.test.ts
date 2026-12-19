import { describe, expect, test } from "vite-plus/test";
import { buildMessages } from "../src/discord/notifier.ts";
import { handleTouch } from "../src/domain/cards.ts";
import {
  closeRoom,
  enterRoom,
  exitRoom,
  getRoomStatuses,
  getVisitLogs,
  openRoom,
} from "../src/domain/rooms.ts";
import {
  actionOf,
  activeVisits,
  createUser,
  giveKey,
  jst,
  openRoomIds,
  setupTestDb,
} from "./helpers.ts";

const db = setupTestDb();
const now = jst("2026-12-14 10:00");
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);

const touch = (roomId: number, cardUid: string, at = now, requestKey?: string) =>
  handleTouch(db, { roomId, cardUid, now: at, requestKey });

describe("学生証のタッチによる入退室", () => {
  test("閉室中の部室に入室すると自動で開室し、最後の退室で自動で閉室する", async () => {
    const user = await createUser(db, { cardUid: "CARD1" });

    const entered = await touch(1, "CARD1");
    expect(entered.response).toMatchObject({
      action: "enter",
      user: { id: user.id },
      room: { id: 1 },
    });
    expect(entered.events.map((e) => e.type)).toEqual(["room_opened", "room_entered"]);
    expect(await openRoomIds(db)).toEqual([1]);

    const exited = await touch(1, "CARD1", later(30));
    expect(actionOf(exited)).toBe("exit");
    expect(exited.events.map((e) => e.type)).toEqual(["room_exited", "room_closed"]);
    expect(await openRoomIds(db)).toEqual([]);
    expect(await activeVisits(db)).toEqual([]);
  });

  test("2人在室中の部室から1人が移動しても、移動元は開室したまま", async () => {
    const a = await createUser(db, { cardUid: "A" });
    const b = await createUser(db, { cardUid: "B" });
    await touch(1, "A");
    await touch(1, "B", later(1));

    const moved = await touch(2, "A", later(2));
    expect(actionOf(moved)).toBe("enter");
    expect(moved.events.map((e) => e.type)).toEqual(["room_exited", "room_opened", "room_entered"]);
    expect(await openRoomIds(db)).toEqual([1, 2]);
    expect(await activeVisits(db)).toEqual([
      { roomId: 1, userId: b.id },
      { roomId: 2, userId: a.id },
    ]);
  });

  test("最後の在室者が移動すると、移動元は閉室する", async () => {
    const a = await createUser(db, { cardUid: "A" });
    await touch(1, "A");
    const moved = await touch(3, "A", later(5));
    expect(moved.events.map((e) => e.type)).toEqual([
      "room_exited",
      "room_closed",
      "room_opened",
      "room_entered",
    ]);
    expect(await openRoomIds(db)).toEqual([3]);
    expect(await activeVisits(db)).toEqual([{ roomId: 3, userId: a.id }]);
  });

  test("同時にタッチされても、在室状態が二重に記録されない", async () => {
    await createUser(db, { cardUid: "A" });
    const results = await Promise.all([touch(1, "A"), touch(1, "A"), touch(1, "A")]);
    const actions = results.map(actionOf).sort();
    // 直列に処理されるため、入室 → 退室 → 入室 の順になる
    expect(actions).toEqual(["enter", "enter", "exit"]);
    expect((await activeVisits(db)).length).toBe(1);
  });

  test("同じリクエストIDの再送では、入退室が反転せず通知も重複しない", async () => {
    await createUser(db, { cardUid: "A" });
    const first = await touch(1, "A", now, "req-1");
    const resent = await touch(1, "A", later(0), "req-1");
    expect(resent.replayed).toBe(true);
    expect(resent.response).toEqual(first.response);
    expect(resent.events).toEqual([]);
    expect((await activeVisits(db)).length).toBe(1);

    // 新しいリクエストIDは別のタッチとして扱う（再タッチ）
    const retouch = await touch(1, "A", later(1), "req-2");
    expect(actionOf(retouch)).toBe("exit");
  });

  test("同じリクエストIDが同時に届いても1回だけ処理される", async () => {
    await createUser(db, { cardUid: "A" });
    const results = await Promise.all([touch(1, "A", now, "same"), touch(1, "A", now, "same")]);
    expect(results.filter((r) => r.replayed).length).toBe(1);
    expect((await activeVisits(db)).length).toBe(1);
  });

  test("未登録の学生証では入退室できない", async () => {
    const result = await touch(1, "UNKNOWN");
    expect(result).toMatchObject({ status: 422, response: { error: "未登録のカードです" } });
    expect(await activeVisits(db)).toEqual([]);
  });

  test("存在しない部室はエラーになる", async () => {
    await createUser(db, { cardUid: "A" });
    await expect(touch(99, "A")).rejects.toThrow("部室が見つかりません");
  });
});

describe("Web・Discord からの操作", () => {
  test("明示的な入室は、同じ部室に在室中ならエラーになる（タッチと同一視しない）", async () => {
    const user = await createUser(db);
    await enterRoom(db, { roomId: 1, userId: user.id, source: "web", now });
    await expect(
      enterRoom(db, { roomId: 1, userId: user.id, source: "web", now: later(1) }),
    ).rejects.toThrow("既にこの部室に入室中です");
  });

  test("本人は在室中の部室から退室できる", async () => {
    const user = await createUser(db);
    await enterRoom(db, { roomId: 2, userId: user.id, source: "web", now });
    await expect(exitRoom(db, { roomId: 1, userId: user.id, actor: user, now })).rejects.toThrow(
      "この部室に入室していません",
    );
    const events = await exitRoom(db, { roomId: 2, userId: user.id, actor: user, now: later(10) });
    expect(events[0]).toMatchObject({ type: "room_exited", source: "web" });
  });

  test("代理退室は admin / manager / observer のみ実行できる", async () => {
    const target = await createUser(db);
    const member = await createUser(db);
    const observer = await createUser(db, { role: "observer" });
    await enterRoom(db, { roomId: 1, userId: target.id, source: "web", now });

    await expect(
      exitRoom(db, { roomId: 1, userId: target.id, actor: member, now }),
    ).rejects.toThrow("代理退室の権限がありません");
    const events = await exitRoom(db, {
      roomId: 1,
      userId: target.id,
      actor: observer,
      now: later(5),
    });
    expect(events[0]).toMatchObject({
      type: "room_exited",
      source: "forced",
      exitedBy: { id: observer.id },
    });
  });

  test("閉室すると在室者全員が退室になる。閉室できるのは鍵の所持者と admin / manager", async () => {
    const a = await createUser(db);
    const b = await createUser(db);
    const holder = await createUser(db);
    await giveKey(db, 1, holder.id);
    await enterRoom(db, { roomId: 1, userId: a.id, source: "web", now });
    await enterRoom(db, { roomId: 1, userId: b.id, source: "web", now });

    await expect(closeRoom(db, { roomId: 1, actor: a, now })).rejects.toThrow(
      "鍵の所持者または管理者のみ",
    );
    await closeRoom(db, { roomId: 1, actor: holder, now: later(60) });
    expect(await activeVisits(db)).toEqual([]);
    expect(await openRoomIds(db)).toEqual([]);

    const manager = await createUser(db, { role: "manager" });
    await openRoom(db, { roomId: 3, actor: manager, now });
    await expect(openRoom(db, { roomId: 3, actor: manager, now })).rejects.toThrow(
      "既に開室しています",
    );
    await closeRoom(db, { roomId: 3, actor: manager, now: later(1) });
  });

  test("手動開室では在室者のいない開室状態になる", async () => {
    const holder = await createUser(db);
    await giveKey(db, 2, holder.id);
    await openRoom(db, { roomId: 2, actor: holder, now });
    const statuses = await getRoomStatuses(db);
    const room2 = statuses.find((s) => s.ok && s.status.room.id === 2);
    expect(room2).toMatchObject({
      ok: true,
      status: { isOpen: true, occupants: [], openedBy: { id: holder.id } },
    });
  });
});

describe("部室状況と履歴", () => {
  test("在室者一覧・人数・鍵の所持者を部室ごとに返す", async () => {
    const a = await createUser(db, { cardUid: "A", name: "A" });
    const b = await createUser(db, { cardUid: "B", name: "B" });
    await giveKey(db, 3, b.id);
    await touch(1, "A");
    await touch(1, "B", later(1));

    const statuses = await getRoomStatuses(db);
    expect(statuses.map((s) => s.ok)).toEqual([true, true, true]);
    const [room1, room2, room3] = statuses.map((s) => (s.ok ? s.status : null));
    expect(room1).toMatchObject({ isOpen: true, openedBy: { id: a.id }, keyCount: 5 });
    expect(room1!.occupants.map((o) => o.user.id)).toEqual([a.id, b.id]);
    expect(room2).toMatchObject({ isOpen: false, occupants: [], keyHolders: [] });
    expect(room3!.keyHolders.map((u) => u.id)).toEqual([b.id]);
  });

  test("入退室履歴を日付（JST）で絞り込める", async () => {
    await createUser(db, { cardUid: "A" });
    await touch(1, "A", jst("2026-12-13 23:30"));
    await touch(1, "A", jst("2026-12-14 00:30"));

    const { entries: logs, visits } = await getVisitLogs(db, {
      dayStart: jst("2026-12-14 00:00"),
      dayEnd: jst("2026-12-15 00:00"),
    });
    expect(logs.map((l) => l.type)).toEqual(["exit"]);
    // 滞在の記録には、日をまたいでも入室・退室の両方の時刻が含まれる
    expect(visits).toMatchObject([
      { enteredAt: jst("2026-12-13 23:30"), exitedAt: jst("2026-12-14 00:30"), source: "nfc" },
    ]);
    const { entries: prevDay } = await getVisitLogs(db, {
      dayStart: jst("2026-12-13 00:00"),
      dayEnd: jst("2026-12-14 00:00"),
    });
    expect(prevDay.map((l) => l.type)).toEqual(["enter"]);
  });
});

test("入室通知には、Web から入室した場合だけ入室方法を表示する", async () => {
  const user = await createUser(db, { cardUid: "CARD1" });
  const enteredText = (events: Awaited<ReturnType<typeof enterRoom>>) =>
    events
      .filter((e) => e.type === "room_entered")
      .flatMap((e) => buildMessages(e, { now }))
      .map((m) => JSON.stringify(m.body))
      .join();

  const byWeb = await enterRoom(db, { roomId: 1, userId: user.id, source: "web", now });
  expect(enteredText(byWeb)).toContain("⏏️ Webアプリ");
  const byCard = await handleTouch(db, { roomId: 2, cardUid: "CARD1", now: later(1) });
  expect(enteredText(byCard.events)).toContain("入室しました");
  expect(enteredText(byCard.events)).not.toContain("⏏️");
});
