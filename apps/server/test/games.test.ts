import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, test } from "vite-plus/test";
import { gameSessions } from "../src/db/schema.ts";
import { buildMessages, channelIdOf } from "../src/discord/notifier.ts";
import { handleTouch } from "../src/domain/cards.ts";
import type { GameEvent } from "../src/domain/game-sessions.ts";
import * as games from "../src/domain/games.ts";
import { closeRoom, enterRoom, exitRoom } from "../src/domain/rooms.ts";
import type { Actor } from "../src/domain/users.ts";
import { createUser, jst, setupTestDb } from "./helpers.ts";

const db = setupTestDb();
const now = jst("2026-12-14 15:00");
const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);

let admin: Actor;
let smash: { id: number; name: string };
let momotetsu: { id: number; name: string };

beforeEach(async () => {
  admin = await createUser(db, { role: "admin" });
  smash = await games.createGame(db, { name: "スマブラSP", actor: admin, now });
  momotetsu = await games.createGame(db, { name: "桃太郎電鉄", actor: admin, now });
});

/** 第２部室に入室中の部員を作る */
async function player(cardUid?: string) {
  const user = await createUser(db, { cardUid });
  await enterRoom(db, { roomId: 2, userId: user.id, source: "web", now });
  return user;
}

const start = (actor: Actor, gameId = smash.id, time = now) =>
  games.startGame(db, { gameId, actor, now: time });
const join = (actor: Actor, sessionId: number, time = now) =>
  games.joinGame(db, { sessionId, actor, now: time });

/** プレイ中のゲームと参加者（名前 → 参加者の ID） */
async function playing() {
  const { sessions } = await games.getGameStatus(db, now);
  return sessions.map((s) => [s.game.name, s.participants.map((p) => p.user.id)]);
}

describe("ゲームの名前", () => {
  test("表記が違うだけの名前は登録できず、既存の名前を案内する", async () => {
    for (const name of ["スマブラSP", "スマブラ ｓｐ", " ｽﾏﾌﾞﾗSP "]) {
      await expect(games.createGame(db, { name, actor: admin, now })).rejects.toMatchObject({
        status: 409,
        message: expect.stringContaining("「スマブラSP」は既に登録されています"),
      });
    }
    await expect(games.createGame(db, { name: " 　", actor: admin, now })).rejects.toThrow(
      "入力してください",
    );
  });

  test("同時に同じ名前を登録しても1つだけ成立する", async () => {
    const results = await Promise.allSettled(
      [1, 2, 3].map(() => games.createGame(db, { name: "マリカ", actor: admin, now })),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  test("最近よく遊ばれている順に並ぶ", async () => {
    const a = await player();
    await start(a, momotetsu.id);
    const list = await games.listGames(db, { now: at(1) });
    expect(list.map((g) => g.name)).toEqual(["桃太郎電鉄", "スマブラSP"]);
  });

  test("候補から外せるのは管理者だけで、外したゲームは選べなくなる", async () => {
    const a = await player();
    const hide = (actor: Actor) =>
      games.setGameHidden(db, { gameId: smash.id, hidden: true, actor, now });
    await expect(hide(a)).rejects.toMatchObject({ status: 403 });
    await hide(admin);
    expect((await games.listGames(db, { now })).map((g) => g.name)).toEqual(["桃太郎電鉄"]);
    await expect(start(a)).rejects.toMatchObject({ status: 404 });
    await expect(games.createGame(db, { name: "スマブラSP", actor: a, now })).rejects.toThrow(
      "管理者が候補から外した",
    );
  });
});

describe("開始・参加・退出・終了", () => {
  test("開始した人が最初の参加者になり、別の人が途中参加・途中退出できる", async () => {
    const [a, b] = [await player(), await player()];
    const { sessionId, events } = await start(a);
    expect(events.map((e) => e.type)).toEqual(["game_started"]);

    const joined = await join(b, sessionId, at(10));
    expect(joined.events).toMatchObject([{ type: "game_joined", count: 2 }]);
    expect(await playing()).toEqual([["スマブラSP", [a.id, b.id]]]);

    const left = await games.leaveGame(db, { actor: a, now: at(20) });
    expect(left.events).toMatchObject([{ type: "game_left", count: 1 }]);
    expect(await playing()).toEqual([["スマブラSP", [b.id]]]);

    const last = await games.leaveGame(db, { actor: b, now: at(30) });
    expect(last.events.map((e) => e.type)).toEqual(["game_ended"]);
    expect(await playing()).toEqual([]);
  });

  test("第２部室に入室していない人は開始も参加もできない", async () => {
    const a = await player();
    const { sessionId } = await start(a);
    const outside = await createUser(db);
    const inRoom1 = await createUser(db);
    await enterRoom(db, { roomId: 1, userId: inRoom1.id, source: "web", now });
    for (const user of [outside, inRoom1]) {
      await expect(start(user)).rejects.toThrow("入室中の人だけ");
      await expect(join(user, sessionId)).rejects.toThrow("入室中の人だけ");
    }
  });

  test("複数のゲームを同時に管理でき、別のゲームに参加すると今のゲームからは抜ける", async () => {
    const [a, b, c] = [await player(), await player(), await player()];
    const first = await start(a);
    await join(b, first.sessionId);
    const second = await start(c, momotetsu.id, at(5));
    // 同じゲームも、別のグループとして同時に始められる
    const moved = await join(b, second.sessionId, at(10));
    expect(moved.events.map((e) => e.type)).toEqual(["game_left", "game_joined"]);
    expect(await playing()).toEqual([
      ["スマブラSP", [a.id]],
      ["桃太郎電鉄", [c.id, b.id]],
    ]);
    const third = await start(b, smash.id, at(15));
    expect(third.sessionId).not.toBe(first.sessionId);
    expect((await playing()).map(([name]) => name)).toEqual([
      "スマブラSP",
      "桃太郎電鉄",
      "スマブラSP",
    ]);
  });

  test("終了できるのは開始した人・参加中の人・管理者で、終了後は参加できない", async () => {
    const [a, b, other] = [await player(), await player(), await player()];
    const end = (actor: Actor, sessionId: number) =>
      games.endGame(db, { sessionId, actor, now: at(90) });

    const first = await start(a);
    await join(b, first.sessionId);
    await expect(end(other, first.sessionId)).rejects.toMatchObject({ status: 403 });
    const { events } = await end(b, first.sessionId);
    expect(events[0]).toMatchObject({
      type: "game_ended",
      participants: [{ id: a.id }, { id: b.id }],
    });
    await expect(join(other, first.sessionId)).rejects.toThrow("既に終了しています");
    await expect(end(a, first.sessionId)).rejects.toThrow("既に終了しています");

    const second = await start(a);
    await end(admin, second.sessionId);
    expect(await playing()).toEqual([]);
  });

  test("ゲームを変更すると参加者を引き継ぎ、履歴にはそれぞれのゲームが残る", async () => {
    const [a, b, other] = [await player(), await player(), await player()];
    const { sessionId } = await start(a);
    await join(b, sessionId);
    const change = (actor: Actor) =>
      games.changeGame(db, { sessionId, gameId: momotetsu.id, actor, now: at(30) });
    await expect(change(other)).rejects.toMatchObject({ status: 403 });
    const { events } = await change(b);
    expect(events).toMatchObject([{ type: "game_changed", previousGame: { name: "スマブラSP" } }]);
    expect(await playing()).toEqual([["桃太郎電鉄", [a.id, b.id]]]);
    const history = await games.listGameHistory(db, { limit: 10 });
    expect(history).toMatchObject([{ game: { name: "スマブラSP" }, endedAt: at(30) }]);
  });

  test("長時間更新がないと確認が必要になり、継続を確認すると消える", async () => {
    const a = await player();
    const { sessionId } = await start(a);
    const needs = async (time: Date) =>
      (await games.getGameStatus(db, time)).sessions[0]!.needsConfirmation;
    expect(await needs(at(179))).toBe(false);
    expect(await needs(at(180))).toBe(true);
    await games.confirmPlaying(db, { sessionId, actor: a, now: at(180) });
    expect(await needs(at(181))).toBe(false);
  });
});

describe("部室の退室・閉室との連動", () => {
  test("学生証で退室すると抜け、他の参加者がいれば継続、最後の1人なら自動で終了する", async () => {
    const a = await player("A");
    const b = await player("B");
    const { sessionId } = await start(a);
    await join(b, sessionId);

    const first = await handleTouch(db, { roomId: 2, cardUid: "A", now: at(10) });
    // 途中退出は退室の通知と重なるため知らせない
    expect(first.events.map((e) => e.type)).toEqual(["room_exited"]);
    expect(await playing()).toEqual([["スマブラSP", [b.id]]]);

    const last = await handleTouch(db, { roomId: 2, cardUid: "B", now: at(20) });
    expect(last.events.map((e) => e.type)).toEqual(["room_exited", "game_ended", "room_closed"]);
    const [session] = await db.select().from(gameSessions).where(eq(gameSessions.id, sessionId));
    expect(session).toMatchObject({ endedAt: at(20), endedById: null });
  });

  test("別の部室への移動・代理退室でも抜ける", async () => {
    const a = await player("A");
    const b = await player();
    const { sessionId } = await start(a);
    await join(b, sessionId);
    await handleTouch(db, { roomId: 1, cardUid: "A", now: at(5) });
    expect(await playing()).toEqual([["スマブラSP", [b.id]]]);
    await exitRoom(db, { roomId: 2, userId: b.id, actor: admin, now: at(6) });
    expect(await playing()).toEqual([]);
  });

  test("閉室するとその部室のゲームがすべて終了し、他の部室の閉室では終了しない", async () => {
    const [a, b] = [await player(), await player()];
    await start(a);
    await start(b, momotetsu.id);
    const other = await createUser(db);
    await enterRoom(db, { roomId: 1, userId: other.id, source: "web", now });
    await closeRoom(db, { roomId: 1, actor: admin, now: at(1) });
    expect(await playing()).toHaveLength(2);

    const events = await closeRoom(db, { roomId: 2, actor: admin, now: at(2) });
    expect(events.map((e) => e.type)).toEqual(["room_closed", "game_ended", "game_ended"]);
    expect(await playing()).toEqual([]);
  });

  test("退室と参加・開始が同時に行われても、退室した人がゲームに残らない", async () => {
    for (let i = 0; i < 5; i++) {
      const [a, b] = [await player(), await player()];
      const { sessionId } = await start(a);
      await Promise.allSettled([
        join(b, sessionId),
        exitRoom(db, { roomId: 2, userId: b.id, actor: b, now }),
        exitRoom(db, { roomId: 2, userId: a.id, actor: a, now }),
      ]);
      expect(await playing()).toEqual([]);
    }
  });

  test("参加・開始の二度押しで二重に記録されない", async () => {
    const [a, b] = [await player(), await player()];
    const starts = await Promise.allSettled([start(a), start(a)]);
    expect(starts.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const { sessions } = await games.getGameStatus(db, now);
    const joins = await Promise.allSettled([1, 2, 3].map(() => join(b, sessions[0]!.id)));
    expect(joins.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await playing()).toEqual([["スマブラSP", [a.id, b.id]]]);
  });
});

describe("メモと募集", () => {
  const texts = (events: Array<GameEvent>) =>
    events.flatMap((e) => buildMessages(e, { now })).map((m) => JSON.stringify(m.body));

  test("開始時に付けられ、一覧と通知に表示される。付けなくても開始できる", async () => {
    const [a, b] = [await player(), await player()];
    const { events } = await games.startGame(db, {
      gameId: smash.id,
      note: "  白犬隊\n ",
      recruitCount: 2,
      actor: a,
      now,
    });
    await start(b, momotetsu.id);
    expect((await games.getGameStatus(db, now)).sessions).toMatchObject([
      { note: "白犬隊", recruitCount: 2 },
      { note: null, recruitCount: null },
    ]);
    expect(texts(events)[0]).toContain("📝 白犬隊");
    expect(texts(events)[0]).toContain("**@2** 募集中");
  });

  test("途中で変更でき、募集を始めたとき・増やしたときだけ参加ボタン付きで通知する", async () => {
    const a = await player();
    const { sessionId } = await start(a);
    const update = (note: string | null, recruitCount: number | null) =>
      games.updateSessionDetails(db, { sessionId, note, recruitCount, actor: a, now });

    expect((await update("練習中", null)).events).toEqual([]);
    const [message] = texts((await update("練習中", 2)).events);
    expect(message).toContain("**@2** 募集中");
    expect(message).toContain(`game-join:${sessionId}`);
    expect((await update("練習中", 1)).events).toEqual([]);
    expect((await update("練習中", 3)).events).toHaveLength(1);
    expect((await update("", null)).events).toEqual([]);
    expect((await games.getGameStatus(db, now)).sessions).toMatchObject([
      { note: null, recruitCount: null },
    ]);
    await expect(update("あ".repeat(51), null)).rejects.toThrow("50文字以内");
    await expect(update(null, 11)).rejects.toThrow("1〜10人");
  });

  test("無関係な部員は変更できず、別のゲームに変えると引き継がない", async () => {
    const [a, other] = [await player(), await player()];
    const { sessionId } = await start(a);
    const details = { sessionId, note: "募集", recruitCount: 1, now };
    await expect(
      games.updateSessionDetails(db, { ...details, actor: other }),
    ).rejects.toMatchObject({ status: 403 });
    await games.updateSessionDetails(db, { ...details, actor: a });
    await games.changeGame(db, { sessionId, gameId: momotetsu.id, actor: a, now });
    expect((await games.getGameStatus(db, now)).sessions).toMatchObject([
      { game: { name: "桃太郎電鉄" }, note: null, recruitCount: null },
    ]);
  });

  test("参加のたびに募集人数が減り、埋まったら募集が終わる", async () => {
    const [a, ...others] = [await player(), await player(), await player(), await player()];
    const counts = async () =>
      (await games.getGameStatus(db, now)).sessions.map((s) => s.recruitCount);
    const recruit = { gameId: smash.id, note: null, recruitCount: 2, actor: a, now };
    await games.recruitPlayers(db, recruit);
    const [session] = (await games.getGameStatus(db, now)).sessions;
    // 同時に参加しても数え間違えない
    await Promise.all(others.slice(0, 2).map((u) => join(u, session!.id)));
    expect(await counts()).toEqual([null]);
    await join(others[2]!, session!.id);
    expect(await counts()).toEqual([null]);
  });

  test("募集中に抜けたら枠を戻し、入り直しても二重に減らない。埋まった後は再開しない", async () => {
    const [a, b, c] = [await player(), await player(), await player()];
    const recruitCount = async () => (await games.getGameStatus(db, now)).sessions[0]!.recruitCount;
    await games.recruitPlayers(db, {
      gameId: smash.id,
      note: null,
      recruitCount: 2,
      actor: a,
      now,
    });
    const sessionId = (await games.getGameStatus(db, now)).sessions[0]!.id;
    await join(b, sessionId);
    expect(await recruitCount()).toBe(1);
    await games.leaveGame(db, { actor: b, now });
    expect(await recruitCount()).toBe(2);
    await join(b, sessionId);
    expect(await recruitCount()).toBe(1);
    await join(c, sessionId);
    expect(await recruitCount()).toBeNull();
    await games.leaveGame(db, { actor: c, now });
    expect(await recruitCount()).toBeNull();
  });

  test("募集のコマンドは、まだなら開始し、参加中なら同じ記録のまま募集して通知する", async () => {
    const a = await player();
    const recruit = (gameId: number, note: string | null, recruitCount: number) =>
      games.recruitPlayers(db, { gameId, note, recruitCount, actor: a, now });
    const started = await recruit(smash.id, "白犬隊", 2);
    expect(started.events.map((e) => e.type)).toEqual(["game_started"]);
    // 人数が同じでも、募集し直したら通知する。メモを省略したら元のメモを残す
    const again = await recruit(smash.id, null, 2);
    expect(again.events).toMatchObject([
      { type: "game_recruiting", note: "白犬隊", recruitCount: 2 },
    ]);
    expect(await playing()).toEqual([["スマブラSP", [a.id]]]);
  });
});

test("履歴は新しい順に続きを取得でき、入り直した人を重複して数えない", async () => {
  const [a, b] = [await player(), await player()];
  const { sessionId } = await start(a);
  await join(b, sessionId, at(1));
  await games.leaveGame(db, { actor: b, now: at(2) });
  await join(b, sessionId, at(3));
  await games.endGame(db, { sessionId, actor: a, now: at(4) });
  const second = await start(a, momotetsu.id, at(5));
  await games.endGame(db, { sessionId: second.sessionId, actor: a, now: at(6) });

  const page1 = await games.listGameHistory(db, { limit: 1 });
  expect(page1.map((s) => s.game.name)).toEqual(["桃太郎電鉄"]);
  const page2 = await games.listGameHistory(db, { limit: 10, beforeId: page1[0]!.id });
  expect(page2.map((s) => s.participants.map((u) => u.id))).toEqual([[a.id, b.id]]);
});

test("通知はゲーム用のチャンネル（未設定なら入退室のチャンネル）に送り、開始の通知には参加ボタンを付ける", async () => {
  const a = await player();
  const { sessionId, events } = await start(a);
  const [message] = buildMessages(events[0]!, { now });
  expect(message!.channel).toBe("game");
  const channels = { ANNOUNCE_CHANNEL_ID: "1", ENTRY_CHANNEL_ID: "2" };
  expect(channelIdOf({ ...channels, GAME_CHANNEL_ID: "3" }, message!)).toBe("3");
  expect(channelIdOf({ ...channels, GAME_CHANNEL_ID: "" }, message!)).toBe("2");
  // スレッドを指定したゲームはそのスレッドへ。名前の全角・半角や空白の違いは無視し、ほかのゲームと入退室には影響しない
  const threads = { ...channels, GAME_CHANNEL_ID: "3", GAME_THREAD_IDS: "モンスト=9, ｽﾏﾌﾞﾗ SP = 8" };
  expect(channelIdOf(threads, message!)).toBe("8");
  expect(channelIdOf(threads, { channel: "game", gameName: "モンスト" })).toBe("9");
  expect(channelIdOf(threads, { channel: "game", gameName: "桃太郎電鉄" })).toBe("3");
  expect(channelIdOf(threads, { channel: "entry" })).toBe("2");
  expect(message!.body.embeds![0]!.description).toContain("**スマブラSP** をプレイ中です");
  expect(message!.body.components![0]!.components[0]!.custom_id).toBe(`game-join:${sessionId}`);
  const ended = await games.endGame(db, { sessionId, actor: a, now: at(95) });
  const [endMessage] = buildMessages(ended.events[0]!, { now });
  expect(endMessage!.body.embeds![0]!.description).toContain("1時間35分");
});
