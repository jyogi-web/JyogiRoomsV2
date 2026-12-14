import { describe, expect, test } from "vite-plus/test";
import { handleTouch } from "../src/domain/cards.ts";
import {
  assignKey,
  listKeys,
  listKeyTransferLogs,
  transferKey,
  unassignKey,
} from "../src/domain/keys.ts";
import {
  createReservation,
  deleteReservation,
  listUpcomingReservations,
  updateReservation,
} from "../src/domain/reservations.ts";
import { createUser, giveKey, jst, setupTestDb } from "./helpers.ts";

const db = setupTestDb();
const now = jst("2026-12-14 10:00");

async function holdersOf(roomId: number) {
  const rooms = await listKeys(db);
  return rooms
    .find((r) => r.room.id === roomId)!
    .keys.flatMap((k) => (k.holder ? [k.holder.id] : []));
}

describe("鍵", () => {
  test("所持者は自分の鍵を譲渡でき、履歴が残る", async () => {
    const from = await createUser(db);
    const to = await createUser(db);
    await giveKey(db, 1, from.id);

    const event = await transferKey(db, {
      roomId: 1,
      fromUserId: from.id,
      toUserId: to.id,
      actor: from,
      now,
    });
    expect(event).toMatchObject({
      type: "key_transferred",
      from: { id: from.id },
      to: { id: to.id },
    });
    expect(await holdersOf(1)).toEqual([to.id]);
    const [log] = await listKeyTransferLogs(db);
    expect(log).toMatchObject({
      room: { id: 1 },
      from: { id: from.id },
      to: { id: to.id },
      createdAt: now,
    });
  });

  test("一般部員は他人の鍵を譲渡できないが、admin / manager は代理で譲渡できる", async () => {
    const holder = await createUser(db);
    const member = await createUser(db);
    const manager = await createUser(db, { role: "manager" });
    await giveKey(db, 1, holder.id);

    await expect(
      transferKey(db, {
        roomId: 1,
        fromUserId: holder.id,
        toUserId: member.id,
        actor: member,
        now,
      }),
    ).rejects.toThrow("権限がありません");
    await transferKey(db, {
      roomId: 1,
      fromUserId: holder.id,
      toUserId: member.id,
      actor: manager,
      now,
    });
    expect(await holdersOf(1)).toEqual([member.id]);
  });

  test("同じ部室の鍵を既に持つ部員には譲渡・割り当てできず、失敗しても所在は変わらない", async () => {
    const a = await createUser(db);
    const b = await createUser(db);
    const admin = await createUser(db, { role: "admin" });
    await giveKey(db, 1, a.id);
    await giveKey(db, 1, b.id);

    await expect(
      transferKey(db, { roomId: 1, fromUserId: a.id, toUserId: b.id, actor: a, now }),
    ).rejects.toThrow("既にこの部室の鍵を所持しています");
    await expect(assignKey(db, { roomId: 1, toUserId: b.id, actor: admin, now })).rejects.toThrow(
      "既にこの部室の鍵を所持しています",
    );
    expect((await holdersOf(1)).toSorted((x, y) => x - y)).toEqual(
      [a.id, b.id].toSorted((x, y) => x - y),
    );
  });

  test("割り当て・解除は admin / manager のみ", async () => {
    const member = await createUser(db);
    const manager = await createUser(db, { role: "manager" });
    await expect(
      assignKey(db, { roomId: 2, toUserId: member.id, actor: member, now }),
    ).rejects.toThrow("権限がありません");
    await assignKey(db, { roomId: 2, toUserId: member.id, actor: manager, now });
    expect(await holdersOf(2)).toEqual([member.id]);
    await expect(
      unassignKey(db, { roomId: 2, userId: member.id, actor: member, now }),
    ).rejects.toThrow("権限がありません");
    await unassignKey(db, { roomId: 2, userId: member.id, actor: manager, now });
    expect(await holdersOf(2)).toEqual([]);
  });

  test("入退室や部室間の移動で鍵の所持状態は変わらない", async () => {
    const holder = await createUser(db, { cardUid: "H" });
    await giveKey(db, 1, holder.id);
    await handleTouch(db, { roomId: 1, cardUid: "H", now });
    await handleTouch(db, { roomId: 2, cardUid: "H", now: jst("2026-12-14 11:00") });
    await handleTouch(db, { roomId: 2, cardUid: "H", now: jst("2026-12-14 12:00") });
    expect(await holdersOf(1)).toEqual([holder.id]);
    expect(await holdersOf(2)).toEqual([]);
  });
});

describe("予約", () => {
  const input = (date: string, startTime: string, endTime: string, purpose = "勉強会") => ({
    date,
    startTime,
    endTime,
    purpose,
  });

  test("業務ルールに反する予約は作成できない", async () => {
    const user = await createUser(db);
    const create = (i: ReturnType<typeof input>) =>
      createReservation(db, { userId: user.id, input: i, notifyKeyHolders: true, now });

    await expect(create(input("2026-12-14", "09:00", "11:00"))).rejects.toThrow("現在時刻より先");
    await expect(create(input("2026-12-15", "13:00", "13:00"))).rejects.toThrow(
      "終了時刻は開始時刻より後",
    );
    await expect(create(input("2026-12-15", "13:00", "12:00"))).rejects.toThrow(
      "終了時刻は開始時刻より後",
    );
    await expect(
      create(input("2026-12-15", "13:00", "14:00", "あいうえおかきくけこさしすせそた")),
    ).rejects.toThrow("15文字以内");
    await create(input("2026-12-15", "13:00", "14:00", "あいうえおかきくけこさしすせそ"));
  });

  test("重複する時間帯は予約できないが、終了時刻と開始時刻が同じなら予約できる", async () => {
    const a = await createUser(db, { name: "Aさん" });
    const b = await createUser(db);
    await createReservation(db, {
      userId: a.id,
      input: input("2026-12-15", "13:00", "15:00"),
      notifyKeyHolders: true,
      now,
    });

    await expect(
      createReservation(db, {
        userId: b.id,
        input: input("2026-12-15", "14:00", "16:00"),
        notifyKeyHolders: true,
        now,
      }),
    ).rejects.toThrow("既に予約が入っています（13:00〜15:00 Aさん）");
    await createReservation(db, {
      userId: b.id,
      input: input("2026-12-15", "15:00", "16:00"),
      notifyKeyHolders: true,
      now,
    });
    await createReservation(db, {
      userId: b.id,
      input: input("2026-12-15", "12:00", "13:00"),
      notifyKeyHolders: true,
      now,
    });
  });

  test("同じ時間帯を同時に予約しても、成立するのは1件だけ", async () => {
    const users = await Promise.all([
      createUser(db),
      createUser(db),
      createUser(db),
      createUser(db),
    ]);
    const results = await Promise.allSettled(
      users.map((u) =>
        createReservation(db, {
          userId: u.id,
          input: input("2026-12-20", "10:00", "12:00"),
          notifyKeyHolders: true,
          now,
        }),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled").length).toBe(1);
    for (const r of results.filter((r) => r.status === "rejected")) {
      expect(String(r.reason)).toContain("既に予約が入っています");
    }
  });

  test("編集時は変更前の自分の予約と重複扱いにならない", async () => {
    const user = await createUser(db);
    const created = await createReservation(db, {
      userId: user.id,
      input: input("2026-12-15", "13:00", "15:00"),
      notifyKeyHolders: true,
      now,
    });
    const updated = await updateReservation(db, {
      id: created.reservation.id,
      input: input("2026-12-15", "14:00", "16:00", "変更後"),
      actor: user,
      now,
    });
    expect(updated.reservation).toMatchObject({
      startAt: jst("2026-12-15 14:00"),
      endAt: jst("2026-12-15 16:00"),
      purpose: "変更後",
    });
  });

  test("一般部員は自分の予約のみ、admin / manager は他人の予約も編集・削除できる", async () => {
    const owner = await createUser(db);
    const member = await createUser(db);
    const manager = await createUser(db, { role: "manager" });
    const { reservation } = await createReservation(db, {
      userId: owner.id,
      input: input("2026-12-15", "13:00", "15:00"),
      notifyKeyHolders: true,
      now,
    });

    await expect(deleteReservation(db, { id: reservation.id, actor: member })).rejects.toThrow(
      "他のユーザーの予約",
    );
    await expect(
      updateReservation(db, {
        id: reservation.id,
        input: input("2026-12-15", "13:00", "14:00"),
        actor: member,
        now,
      }),
    ).rejects.toThrow("他のユーザーの予約");
    await deleteReservation(db, { id: reservation.id, actor: manager });
    expect(await listUpcomingReservations(db, { now, limit: 10 })).toEqual([]);
  });
});
