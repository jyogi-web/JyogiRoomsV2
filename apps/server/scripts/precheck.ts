// 本番DBの事前確認（読み取り専用。データは一切変更しない）
//
//   pnpm -C apps/server db:precheck --save <ファイル>      （接続先は環境変数 DATABASE_URL）
//   pnpm -C apps/server db:precheck --compare <ファイル>
//   相対パスは apps/server から解決されるため、リポジトリ直下の backups/ は絶対パスで指定する（docs/operations.md）
//
// 1. 既存のスキーマが想定（旧 Rails の db/schema.rb）と一致しているか
// 2. V2 で追加する制約を既存データが満たしているか（満たさないとマイグレーションが失敗する）
// 3. 重要なデータ（入退室履歴・学生証の紐付け・鍵・予約など）の件数と内容のハッシュ
//    → 移行の前後で --save / --compare すると、データが失われていないことを確認できる
//
// 結果のファイルには個人情報は含めない（件数とハッシュ値のみ）。
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import pg from "pg";
import { databaseUrl } from "./_shared.ts";

const { values } = parseArgs({
  // pnpm 経由で「--」付きで実行された場合も受け付ける
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
  options: { save: { type: "string" }, compare: { type: "string" } },
});

const client = new pg.Client({ connectionString: databaseUrl() });
await client.connect();
// 読み取り専用のトランザクションで実行する（誤って書き込む処理が混ざっても失敗する）
await client.query("BEGIN TRANSACTION READ ONLY");

const problems: string[] = [];
const warnings: string[] = [];
const q = async <T extends pg.QueryResultRow>(text: string) => (await client.query<T>(text)).rows;

try {
  const [{ server_version: version }] = await q<{ server_version: string }>("SHOW server_version");
  console.info(`PostgreSQL ${version}（${new URL(databaseUrl()).hostname}）`);

  // ------------------------------------------------------------ スキーマ
  const expectedColumns: Record<string, string[]> = {
    users: [
      "id",
      "avatar_url",
      "created_at",
      "discord_id",
      "display_name",
      "guild_nickname",
      "guild_roles",
      "jyogi_user_id",
      "last_synced_at",
      "role_id",
      "updated_at",
      "username",
    ],
    roles: ["id", "created_at", "name", "updated_at"],
    rooms: ["id", "created_at", "name", "room_number", "updated_at"],
    keys: ["id", "created_at", "room_id", "updated_at", "user_id"],
    key_transfer_logs: ["id", "created_at", "from_user_id", "room_id", "to_user_id", "updated_at"],
    nfc_cards: [
      "id",
      "card_uid",
      "created_at",
      "student_id",
      "student_name",
      "updated_at",
      "user_id",
    ],
    nfc_registration_requests: [
      "id",
      "card_uid",
      "created_at",
      "expires_at",
      "student_id",
      "student_name",
      "updated_at",
      "user_id",
    ],
    reservations: ["id", "created_at", "end_at", "purpose", "start_at", "updated_at", "user_id"],
    room_sessions: [
      "id",
      "closed_at",
      "closed_by_id",
      "created_at",
      "opened_at",
      "opened_by_id",
      "room_id",
      "updated_at",
    ],
    room_statuses: [
      "id",
      "created_at",
      "is_open",
      "occupant_count",
      "occupants",
      "opened_at",
      "opened_by_id",
      "room_id",
      "updated_at",
    ],
    room_visits: [
      "id",
      "created_at",
      "entered_at",
      "exited_at",
      "room_id",
      "source",
      "updated_at",
      "user_id",
    ],
    scheduled_announcements: [
      "id",
      "created_at",
      "enabled",
      "hour",
      "message",
      "minute",
      "updated_at",
    ],
    settings: ["id", "created_at", "stats_enabled", "updated_at"],
    app_updates: ["id", "created_at", "description", "released_on", "title", "updated_at"],
    access_tokens: ["id", "created_at", "expires_at", "revoked", "token", "updated_at", "user_id"],
  };
  // V2 のマイグレーションで追加した列（移行後の確認で「想定外」と表示しないため）
  const V2_ADDED_COLUMNS: Record<string, string[]> = {
    nfc_registration_requests: ["room_id", "expected_student_id", "rejected_at"],
  };
  const columns = await q<{ table_name: string; column_name: string; data_type: string }>(
    "SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'public'",
  );
  for (const [table, expected] of Object.entries(expectedColumns)) {
    const actual = columns.filter((c) => c.table_name === table).map((c) => c.column_name);
    if (actual.length === 0) {
      problems.push(`テーブル ${table} がありません`);
      continue;
    }
    const missing = expected.filter((c) => !actual.includes(c));
    const extra = actual.filter(
      (c) => !expected.includes(c) && !(V2_ADDED_COLUMNS[table] ?? []).includes(c),
    );
    if (missing.length > 0) problems.push(`${table} に列がありません: ${missing.join(", ")}`);
    if (extra.length > 0) warnings.push(`${table} に想定外の列があります: ${extra.join(", ")}`);
  }
  const timestampTypes = columns.filter(
    (c) => c.column_name.endsWith("_at") && c.data_type !== "timestamp without time zone",
  );
  for (const c of timestampTypes)
    problems.push(`${c.table_name}.${c.column_name} の型が想定と異なります（${c.data_type}）`);

  const migrated = await q<{ exists: boolean }>(
    "SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS exists",
  );
  if (migrated[0]!.exists) {
    const applied = await q<{ count: number }>(
      "SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations",
    );
    console.info(`V2 のマイグレーション適用済み: ${applied[0]!.count} 件`);
  } else {
    console.info("V2 のマイグレーションは未適用です");
  }

  // ------------------------------------------------------------ V2 で追加する制約を満たすか
  const activeDup = await q<{ user_id: number; count: number }>(
    "SELECT user_id, count(*)::int AS count FROM room_visits WHERE exited_at IS NULL GROUP BY user_id HAVING count(*) > 1",
  );
  if (activeDup.length > 0) {
    problems.push(
      `複数の部室に同時に在室中のユーザーがいます（ユーザーID: ${activeDup.map((r) => r.user_id).join(", ")}）`,
    );
  }
  const badPeriod = await q<{ id: number }>("SELECT id FROM reservations WHERE end_at <= start_at");
  if (badPeriod.length > 0)
    problems.push(
      `終了時刻が開始時刻以前の予約があります（ID: ${badPeriod.map((r) => r.id).join(", ")}）`,
    );
  const overlaps = await q<{ a: number; b: number }>(
    `SELECT r1.id AS a, r2.id AS b FROM reservations r1 JOIN reservations r2
       ON r1.id < r2.id AND r1.start_at < r2.end_at AND r2.start_at < r1.end_at`,
  );
  if (overlaps.length > 0) {
    problems.push(
      `時間帯が重複している予約があります（ID の組: ${overlaps.map((o) => `${o.a}-${o.b}`).join(", ")}）`,
    );
  }

  // ------------------------------------------------------------ ログインに関わるデータ
  const noDiscord = await q<{ count: number }>(
    "SELECT count(*)::int AS count FROM users WHERE discord_id IS NULL OR discord_id = ''",
  );
  if (noDiscord[0]!.count > 0) {
    warnings.push(
      `Discord ID のないユーザーが ${noDiscord[0]!.count} 人います（V2 ではログインで同じアカウントに対応付けられません）`,
    );
  }
  const roleNames = (await q<{ name: string }>("SELECT name FROM roles")).map((r) => r.name);
  for (const name of ["admin", "manager", "member", "observer"]) {
    if (!roleNames.includes(name)) problems.push(`ロール ${name} がありません`);
  }
  const noRole = await q<{ count: number }>(
    "SELECT count(*)::int AS count FROM users WHERE role_id IS NULL",
  );
  if (noRole[0]!.count > 0)
    warnings.push(
      `ロールが未設定のユーザーが ${noRole[0]!.count} 人います（一般部員として扱われます）`,
    );

  // ------------------------------------------------------------ 旧システムの部室状況との整合性（参考）
  const statusMismatch = await q<{ room_id: number }>(
    `SELECT rs.room_id FROM room_statuses rs
      WHERE rs.is_open <> EXISTS (SELECT 1 FROM room_sessions s WHERE s.room_id = rs.room_id AND s.closed_at IS NULL)
         OR rs.occupant_count <> (SELECT count(*) FROM room_visits v WHERE v.room_id = rs.room_id AND v.exited_at IS NULL)`,
  );
  if (statusMismatch.length > 0) {
    warnings.push(
      `旧システムの部室状況（room_statuses）と入退室記録が一致しない部室があります（部室ID: ${statusMismatch.map((r) => r.room_id).join(", ")}）。V2 は入退室記録を正として表示します`,
    );
  }

  // ------------------------------------------------------------ 重要データの件数とハッシュ
  const fingerprints: Record<string, string> = {};
  const fingerprint = async (name: string, query: string) => {
    const [row] = await q<{ count: number; hash: string | null }>(query);
    fingerprints[name] = `${row!.count}件 ${row!.hash ?? "-"}`;
  };
  await fingerprint(
    "入退室履歴（room_visits）",
    "SELECT count(*)::int AS count, md5(string_agg(concat_ws('|', id, room_id, user_id, entered_at, exited_at, source), ',' ORDER BY id)) AS hash FROM room_visits",
  );
  await fingerprint(
    "開閉室履歴（room_sessions）",
    "SELECT count(*)::int AS count, md5(string_agg(concat_ws('|', id, room_id, opened_by_id, opened_at, closed_by_id, closed_at), ',' ORDER BY id)) AS hash FROM room_sessions",
  );
  await fingerprint(
    "学生証の紐付け（nfc_cards）",
    "SELECT count(*)::int AS count, md5(string_agg(concat_ws('|', id, user_id, card_uid, student_id, student_name), ',' ORDER BY id)) AS hash FROM nfc_cards",
  );
  await fingerprint(
    "ユーザー（users の ID・Discord ID・ロール）",
    "SELECT count(*)::int AS count, md5(string_agg(concat_ws('|', id, discord_id, jyogi_user_id, role_id), ',' ORDER BY id)) AS hash FROM users",
  );
  await fingerprint(
    "鍵の所持者（keys）",
    "SELECT count(*)::int AS count, md5(string_agg(concat_ws('|', id, room_id, user_id), ',' ORDER BY id)) AS hash FROM keys",
  );
  await fingerprint(
    "鍵の譲渡履歴（key_transfer_logs）",
    "SELECT count(*)::int AS count, md5(string_agg(concat_ws('|', id, room_id, from_user_id, to_user_id, created_at), ',' ORDER BY id)) AS hash FROM key_transfer_logs",
  );
  await fingerprint(
    "予約（reservations）",
    "SELECT count(*)::int AS count, md5(string_agg(concat_ws('|', id, user_id, start_at, end_at, purpose), ',' ORDER BY id)) AS hash FROM reservations",
  );
  await fingerprint(
    "更新情報（app_updates）",
    "SELECT count(*)::int AS count, md5(string_agg(concat_ws('|', id, title, released_on), ',' ORDER BY id)) AS hash FROM app_updates",
  );
  await fingerprint(
    "ロール（roles）",
    "SELECT count(*)::int AS count, md5(string_agg(concat_ws('|', id, name), ',' ORDER BY id)) AS hash FROM roles",
  );
  await fingerprint(
    "部室（rooms）",
    "SELECT count(*)::int AS count, md5(string_agg(concat_ws('|', id, name, room_number), ',' ORDER BY id)) AS hash FROM rooms",
  );
  await fingerprint(
    "設定（settings / scheduled_announcements）",
    "SELECT (SELECT count(*) FROM settings)::int + (SELECT count(*) FROM scheduled_announcements)::int AS count, md5(concat((SELECT string_agg(stats_enabled::text, ',' ORDER BY id) FROM settings), '/', (SELECT string_agg(concat_ws('|', enabled, hour, minute, message), ',' ORDER BY id) FROM scheduled_announcements))) AS hash",
  );

  console.info("\n■ 重要データ（件数とハッシュ）");
  for (const [name, value] of Object.entries(fingerprints)) console.info(`  ${name}: ${value}`);

  if (values.save) {
    writeFileSync(values.save, JSON.stringify(fingerprints, null, 2));
    console.info(`\n${values.save} に保存しました。`);
  }
  if (values.compare) {
    const before = JSON.parse(readFileSync(values.compare, "utf8")) as Record<string, string>;
    console.info(`\n■ ${values.compare} との比較`);
    for (const [name, value] of Object.entries(before)) {
      const same = fingerprints[name] === value;
      console.info(`  ${same ? "一致  " : "不一致"} ${name}`);
      if (!same)
        problems.push(`${name} が移行前と一致しません（前: ${value} / 後: ${fingerprints[name]}）`);
    }
  }
} finally {
  await client.query("ROLLBACK");
  await client.end();
}

if (warnings.length > 0) {
  console.info("\n■ 注意");
  for (const w of warnings) console.info(`  - ${w}`);
}
if (problems.length > 0) {
  console.info("\n■ 問題（解消するまで移行しないこと）");
  for (const p of problems) console.info(`  - ${p}`);
  process.exit(1);
}
console.info("\n問題は見つかりませんでした。");
