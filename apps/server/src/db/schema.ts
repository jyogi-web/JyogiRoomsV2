// データベーススキーマ定義（Drizzle ORM）
//
// 旧 JyogiRooms（Rails）が作成した既存テーブルを、そのままの形で継承している。
// - 型・制約・インデックス名・外部キー名は Rails が作成したものと一致させている
//   （外部キー名 fk_rails_xxx は Rails の命名規則から算出した値）
// - created_at / updated_at は Rails と同様に DB 側のデフォルト値を持たず、アプリ側で設定する
// - 日時は timestamp without time zone に UTC で保存する（Rails の既定と同じ）
//
// 既存テーブルの列や制約を変更・削除する場合は、既存データへの影響と復旧方法を
// 確認した上で行うこと（README「データベース」参照）。
import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

/** Rails の datetime 型（timestamp(6) without time zone、UTC で保存） */
const datetime = (name: string) => timestamp(name, { precision: 6, mode: "date" });

/** Rails の t.timestamps 相当 */
const timestamps = {
  createdAt: datetime("created_at")
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: datetime("updated_at")
    .notNull()
    .$defaultFn(() => new Date())
    .$onUpdateFn(() => new Date()),
};

const id = () => bigserial("id", { mode: "number" }).primaryKey();
const ref = (name: string) => bigint(name, { mode: "number" });

// ---------------------------------------------------------------------------
// 既存テーブル（旧 JyogiRooms から継承）
// ---------------------------------------------------------------------------

export const roles = pgTable(
  "roles",
  {
    id: id(),
    name: varchar("name").notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("index_roles_on_name").on(t.name)],
);

export const users = pgTable(
  "users",
  {
    id: id(),
    avatarUrl: varchar("avatar_url"),
    discordId: varchar("discord_id"),
    displayName: varchar("display_name"),
    guildNickname: varchar("guild_nickname"),
    /** Discord サーバー内のロールID一覧（旧 jyogi-auth 由来。既定値は {}） */
    guildRoles: jsonb("guild_roles").default({}),
    /** 旧認証基盤 jyogi-auth のユーザーID。V2 では参照のみ（新規ユーザーは NULL） */
    jyogiUserId: varchar("jyogi_user_id", { length: 36 }),
    lastSyncedAt: datetime("last_synced_at"),
    roleId: ref("role_id"),
    username: varchar("username"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("index_users_on_discord_id").on(t.discordId),
    uniqueIndex("index_users_on_jyogi_user_id").on(t.jyogiUserId),
    index("index_users_on_role_id").on(t.roleId),
    foreignKey({ name: "fk_rails_642f17018b", columns: [t.roleId], foreignColumns: [roles.id] }),
  ],
);

export const rooms = pgTable(
  "rooms",
  {
    id: id(),
    name: varchar("name").notNull(),
    roomNumber: varchar("room_number").notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("index_rooms_on_room_number").on(t.roomNumber)],
);

/** 旧認証方式のアクセストークン。V2 では使用しない（移行後に削除を検討） */
export const accessTokens = pgTable(
  "access_tokens",
  {
    id: id(),
    expiresAt: datetime("expires_at").notNull(),
    revoked: boolean("revoked").notNull().default(false),
    token: varchar("token").notNull(),
    userId: ref("user_id").notNull(),
    ...timestamps,
  },
  (t) => [
    index("index_access_tokens_on_expires_at").on(t.expiresAt),
    uniqueIndex("index_access_tokens_on_token").on(t.token),
    index("index_access_tokens_on_user_id_and_revoked").on(t.userId, t.revoked),
    index("index_access_tokens_on_user_id").on(t.userId),
    foreignKey({ name: "fk_rails_96fc070778", columns: [t.userId], foreignColumns: [users.id] }),
  ],
);

export const appUpdates = pgTable(
  "app_updates",
  {
    id: id(),
    description: text("description").notNull(),
    releasedOn: date("released_on", { mode: "string" }).notNull(),
    title: varchar("title").notNull(),
    ...timestamps,
  },
  (t) => [index("index_app_updates_on_released_on").on(t.releasedOn)],
);

export const keys = pgTable(
  "keys",
  {
    id: id(),
    roomId: ref("room_id").notNull(),
    /** 所持者。NULL は未割り当て */
    userId: ref("user_id"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("index_keys_on_room_id_and_user_id").on(t.roomId, t.userId),
    index("index_keys_on_room_id").on(t.roomId),
    index("index_keys_on_user_id").on(t.userId),
    foreignKey({ name: "fk_rails_9f3258cfbe", columns: [t.roomId], foreignColumns: [rooms.id] }),
    foreignKey({ name: "fk_rails_3d10ea6ad7", columns: [t.userId], foreignColumns: [users.id] }),
  ],
);

export const keyTransferLogs = pgTable(
  "key_transfer_logs",
  {
    id: id(),
    fromUserId: ref("from_user_id").notNull(),
    roomId: ref("room_id").notNull(),
    toUserId: ref("to_user_id").notNull(),
    ...timestamps,
  },
  (t) => [
    index("index_key_transfer_logs_on_created_at").on(t.createdAt),
    index("index_key_transfer_logs_on_from_user_id").on(t.fromUserId),
    index("index_key_transfer_logs_on_room_id_and_created_at").on(t.roomId, t.createdAt),
    index("index_key_transfer_logs_on_to_user_id").on(t.toUserId),
    foreignKey({ name: "fk_rails_1f438ea4cb", columns: [t.roomId], foreignColumns: [rooms.id] }),
    foreignKey({
      name: "fk_rails_3bf5d2a625",
      columns: [t.fromUserId],
      foreignColumns: [users.id],
    }),
    foreignKey({ name: "fk_rails_6b507d58f0", columns: [t.toUserId], foreignColumns: [users.id] }),
  ],
);

/** 学生証（NFCカード）とユーザーの紐付け。1カード1ユーザー、1ユーザー1カード */
export const nfcCards = pgTable(
  "nfc_cards",
  {
    id: id(),
    cardUid: varchar("card_uid").notNull(),
    studentId: varchar("student_id"),
    studentName: varchar("student_name"),
    userId: ref("user_id").notNull(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("index_nfc_cards_on_card_uid").on(t.cardUid),
    uniqueIndex("index_nfc_cards_on_user_id").on(t.userId),
    foreignKey({ name: "fk_rails_b72db7190d", columns: [t.userId], foreignColumns: [users.id] }),
  ],
);

/** 学生証の登録申請（短時間だけ存在する一時データ） */
export const nfcRegistrationRequests = pgTable(
  "nfc_registration_requests",
  {
    id: id(),
    cardUid: varchar("card_uid"),
    expiresAt: datetime("expires_at").notNull(),
    studentId: varchar("student_id"),
    studentName: varchar("student_name"),
    userId: ref("user_id").notNull(),
    /** V2 で追加。学生証をかざす部室（この部室のリーダーでのみ受け付ける） */
    roomId: ref("room_id"),
    /**
     * V2 で追加。申請者が入力した学籍番号（正規化済み）。
     * 読み取った学生証の学籍番号と一致した場合のみ受け付ける（他人の学生証の誤登録・情報の表示を防ぐ）
     */
    expectedStudentId: varchar("expected_student_id"),
    /** V2 で追加。学籍番号が一致しないカードが読み取られた最後の日時（誰のカードかは記録しない） */
    rejectedAt: datetime("rejected_at"),
    ...timestamps,
  },
  (t) => [
    index("index_nfc_registration_requests_on_expires_at").on(t.expiresAt),
    index("index_nfc_registration_requests_on_user_id").on(t.userId),
    index("index_nfc_registration_requests_on_room_id").on(t.roomId),
    foreignKey({ name: "fk_rails_c840bf2677", columns: [t.userId], foreignColumns: [users.id] }),
    foreignKey({
      name: "nfc_registration_requests_room_id_fk",
      columns: [t.roomId],
      foreignColumns: [rooms.id],
    }).onDelete("cascade"),
  ],
);

/**
 * 予約（現在は第三部室のみが対象のため部室の列を持たない）
 * 時間帯の重複は排他制約 reservations_no_overlap で DB が禁止する（V2 で追加）
 */
export const reservations = pgTable(
  "reservations",
  {
    id: id(),
    endAt: datetime("end_at").notNull(),
    purpose: varchar("purpose"),
    startAt: datetime("start_at").notNull(),
    userId: ref("user_id").notNull(),
    ...timestamps,
  },
  (t) => [
    index("index_reservations_on_start_at_and_end_at").on(t.startAt, t.endAt),
    index("index_reservations_on_user_id").on(t.userId),
    foreignKey({ name: "fk_rails_48a92fce51", columns: [t.userId], foreignColumns: [users.id] }),
  ],
);

/** 開閉室の記録。closed_at が NULL の行が「開室中」 */
export const roomSessions = pgTable(
  "room_sessions",
  {
    id: id(),
    closedAt: datetime("closed_at"),
    closedById: ref("closed_by_id"),
    openedAt: datetime("opened_at").notNull(),
    openedById: ref("opened_by_id").notNull(),
    roomId: ref("room_id").notNull(),
    ...timestamps,
  },
  (t) => [
    index("index_room_sessions_on_closed_by_id").on(t.closedById),
    index("index_room_sessions_on_opened_by_id").on(t.openedById),
    index("index_room_sessions_on_room_id_and_closed_at").on(t.roomId, t.closedAt),
    index("index_room_sessions_on_room_id").on(t.roomId),
    uniqueIndex("index_room_sessions_on_room_id_active_unique")
      .on(t.roomId)
      .where(sql`(closed_at IS NULL)`),
    foreignKey({ name: "fk_rails_231aba81ef", columns: [t.roomId], foreignColumns: [rooms.id] }),
    foreignKey({
      name: "fk_rails_b84612a98b",
      columns: [t.closedById],
      foreignColumns: [users.id],
    }),
    foreignKey({
      name: "fk_rails_a3e56798a2",
      columns: [t.openedById],
      foreignColumns: [users.id],
    }),
  ],
);

/**
 * 旧システムの部室状況スナップショット。
 * V2 では room_sessions / room_visits から状況を直接求めるため読み書きしない。
 * 旧システムへ切り戻す場合は scripts/sql/rebuild-room-statuses.sql で再構築する。
 */
export const roomStatuses = pgTable(
  "room_statuses",
  {
    id: id(),
    isOpen: boolean("is_open").notNull().default(false),
    occupantCount: integer("occupant_count").notNull().default(0),
    occupants: jsonb("occupants").notNull().default([]),
    openedAt: datetime("opened_at"),
    openedById: ref("opened_by_id"),
    roomId: ref("room_id").notNull(),
    ...timestamps,
  },
  (t) => [
    index("index_room_statuses_on_opened_by_id").on(t.openedById),
    uniqueIndex("index_room_statuses_on_room_id").on(t.roomId),
    foreignKey({ name: "fk_rails_4f73ecf923", columns: [t.roomId], foreignColumns: [rooms.id] }),
    foreignKey({
      name: "fk_rails_ca785f5472",
      columns: [t.openedById],
      foreignColumns: [users.id],
    }),
  ],
);

/**
 * 入退室の記録。exited_at が NULL の行が「在室中」。
 * source は退室方法を表す（nfc / web / discord / forced / room_close）。入室時は入室方法を仮に入れておき、
 * 退室時に退室方法で上書きする（旧システムと同じ運用）。
 */
export const roomVisits = pgTable(
  "room_visits",
  {
    id: id(),
    enteredAt: datetime("entered_at").notNull(),
    exitedAt: datetime("exited_at"),
    roomId: ref("room_id").notNull(),
    source: varchar("source").notNull().default("web"),
    userId: ref("user_id").notNull(),
    ...timestamps,
  },
  (t) => [
    index("index_room_visits_on_room_id_and_exited_at").on(t.roomId, t.exitedAt),
    index("index_room_visits_on_room_id").on(t.roomId),
    index("index_room_visits_on_user_id_and_exited_at").on(t.userId, t.exitedAt),
    index("index_room_visits_on_user_id").on(t.userId),
    // V2 で追加: 同時に在室できる部室は1室まで
    uniqueIndex("index_room_visits_on_user_id_active_unique")
      .on(t.userId)
      .where(sql`(exited_at IS NULL)`),
    foreignKey({ name: "fk_rails_e9662b574d", columns: [t.roomId], foreignColumns: [rooms.id] }),
    foreignKey({ name: "fk_rails_ad8df68176", columns: [t.userId], foreignColumns: [users.id] }),
  ],
);

/** 施錠アナウンス設定（1行のみ使用） */
export const scheduledAnnouncements = pgTable("scheduled_announcements", {
  id: id(),
  enabled: boolean("enabled").notNull().default(true),
  hour: integer("hour").notNull().default(20),
  message: text("message").notNull(),
  minute: integer("minute").notNull().default(0),
  ...timestamps,
});

/** アプリ全体の設定（1行のみ使用） */
export const settings = pgTable("settings", {
  id: id(),
  statsEnabled: boolean("stats_enabled").notNull().default(true),
  ...timestamps,
});

// ---------------------------------------------------------------------------
// V2 で追加したテーブル
// ---------------------------------------------------------------------------

/**
 * ログインセッション。端末ごとに1行作られるため、PC とスマートフォンで同時に利用できる。
 * Cookie にはランダムなトークンを保存し、DB にはそのハッシュのみを保存する。
 */
export const userSessions = pgTable(
  "user_sessions",
  {
    id: id(),
    userId: ref("user_id").notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: datetime("expires_at").notNull(),
    lastUsedAt: datetime("last_used_at").notNull(),
    revokedAt: datetime("revoked_at"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("user_sessions_token_hash_unique").on(t.tokenHash),
    index("user_sessions_user_id_idx").on(t.userId),
    foreignKey({
      name: "user_sessions_user_id_fk",
      columns: [t.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
  ],
);

/**
 * 学生証リーダーからのリクエストの重複排除用。
 * リーダーが同じリクエストID（Idempotency-Key）で再送した場合、最初の結果を返す。
 */
export const readerRequests = pgTable(
  "reader_requests",
  {
    id: id(),
    requestKey: varchar("request_key", { length: 100 }).notNull(),
    roomId: ref("room_id").notNull(),
    responseStatus: integer("response_status").notNull(),
    responseBody: jsonb("response_body").notNull(),
    createdAt: datetime("created_at")
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [
    uniqueIndex("reader_requests_room_id_request_key_unique").on(t.roomId, t.requestKey),
    index("reader_requests_created_at_idx").on(t.createdAt),
    foreignKey({
      name: "reader_requests_room_id_fk",
      columns: [t.roomId],
      foreignColumns: [rooms.id],
    }).onDelete("cascade"),
  ],
);

/** 第２部室で遊ぶゲームの名前。部員が登録する */
export const games = pgTable(
  "games",
  {
    id: id(),
    name: varchar("name").notNull(),
    /** 重複の判定に使う名前（全角・半角、大文字・小文字、空白の違いをなくしたもの） */
    nameKey: varchar("name_key").notNull(),
    createdById: ref("created_by_id").notNull(),
    /** 候補から外した日時。過去の履歴が参照するため、行は削除しない */
    hiddenAt: datetime("hidden_at"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("games_name_key_unique").on(t.nameKey),
    foreignKey({
      name: "games_created_by_id_fk",
      columns: [t.createdById],
      foreignColumns: [users.id],
    }),
  ],
);

/** ゲームのプレイ記録。ended_at が NULL の行が「プレイ中」。同時に何件あってもよい */
export const gameSessions = pgTable(
  "game_sessions",
  {
    id: id(),
    roomId: ref("room_id").notNull(),
    gameId: ref("game_id").notNull(),
    startedById: ref("started_by_id").notNull(),
    startedAt: datetime("started_at").notNull(),
    /** 開始・参加・退出・継続の確認があった最後の日時（終了し忘れの確認に使う） */
    lastActivityAt: datetime("last_activity_at").notNull(),
    /** ひとことメモ（進み具合や募集の条件など） */
    note: varchar("note"),
    /** 一緒に遊ぶ人を募集しているか */
    recruiting: boolean("recruiting").notNull().default(false),
    endedAt: datetime("ended_at"),
    /** 終了操作（閉室を含む）をした人。参加者がいなくなって自動で終了した場合は NULL */
    endedById: ref("ended_by_id"),
    ...timestamps,
  },
  (t) => [
    index("game_sessions_room_id_active_idx")
      .on(t.roomId)
      .where(sql`(ended_at IS NULL)`),
    index("game_sessions_game_id_idx").on(t.gameId),
    foreignKey({
      name: "game_sessions_room_id_fk",
      columns: [t.roomId],
      foreignColumns: [rooms.id],
    }),
    foreignKey({
      name: "game_sessions_game_id_fk",
      columns: [t.gameId],
      foreignColumns: [games.id],
    }),
    foreignKey({
      name: "game_sessions_started_by_id_fk",
      columns: [t.startedById],
      foreignColumns: [users.id],
    }),
    foreignKey({
      name: "game_sessions_ended_by_id_fk",
      columns: [t.endedById],
      foreignColumns: [users.id],
    }),
  ],
);

/** ゲームの参加記録。left_at が NULL の行が「参加中」。抜けて入り直すと新しい行になる */
export const gameParticipants = pgTable(
  "game_participants",
  {
    id: id(),
    sessionId: ref("session_id").notNull(),
    userId: ref("user_id").notNull(),
    joinedAt: datetime("joined_at").notNull(),
    leftAt: datetime("left_at"),
    ...timestamps,
  },
  (t) => [
    index("game_participants_session_id_idx").on(t.sessionId),
    index("game_participants_user_id_idx").on(t.userId),
    // 同時に参加できるゲームは1人1つまで
    uniqueIndex("game_participants_user_id_active_unique")
      .on(t.userId)
      .where(sql`(left_at IS NULL)`),
    foreignKey({
      name: "game_participants_session_id_fk",
      columns: [t.sessionId],
      foreignColumns: [gameSessions.id],
    }),
    foreignKey({
      name: "game_participants_user_id_fk",
      columns: [t.userId],
      foreignColumns: [users.id],
    }),
  ],
);

/**
 * 来室予定（いつ・どの部室に行くつもりかの共有）。予約や入退室の記録とは関係しない。
 * 同じ人・日・部室の予定は1行にまとめ、離れた時間帯も slots に並べて表す。
 */
export const visitPlans = pgTable(
  "visit_plans",
  {
    id: id(),
    userId: ref("user_id").notNull(),
    roomId: ref("room_id").notNull(),
    /** 日本時間の日付 */
    date: date("date", { mode: "string" }).notNull(),
    /** 時間帯（1〜5 は 1〜5限、6 は放課後）。昇順 */
    slots: integer("slots").array().notNull(),
    /** 最後の時間帯から先の終了が未定 */
    openEnded: boolean("open_ended").notNull(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("visit_plans_date_room_id_user_id_unique").on(t.date, t.roomId, t.userId),
    index("visit_plans_user_id_idx").on(t.userId),
    check(
      "visit_plans_slots_valid",
      sql`cardinality(slots) > 0 AND slots <@ ARRAY[1, 2, 3, 4, 5, 6]`,
    ),
    foreignKey({
      name: "visit_plans_user_id_fk",
      columns: [t.userId],
      foreignColumns: [users.id],
    }),
    foreignKey({
      name: "visit_plans_room_id_fk",
      columns: [t.roomId],
      foreignColumns: [rooms.id],
    }),
  ],
);
