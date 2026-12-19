-- V2 の Worker が実行時に使う PostgreSQL ロール（jyogi_rooms_app）に、必要最小限の権限を付与する
--
-- 使い方
-- - ロールは先に作成しておく（docs/operations.md「初回の構築」の手順2）。
--   Neon では、パスワードを SQL に残さないよう、一時パスワードで作成してから管理画面でリセットする。
--   このファイルはロールを作成しない（パスワードのないロールは Neon の管理画面でリセットできないため）。
-- - 管理者ロールで、psql から実行する（何度実行しても同じ状態になる）。本番では docs/operations.md 2.3 のコンテナ内で
--     psql -f /sql/runtime-role.sql "$NEON_URL"
-- - 全体を1つのトランザクションで実行する。途中でエラーが起きた場合は psql が止まり、何も変更されない。
--   権限の取り消しと付け直しも同時に反映されるため、稼働中に再実行しても権限が一時的に欠けることはない。
-- Hyperdrive にはこのロールの接続URLを設定する。マイグレーションは管理者ロールで行う。
--
-- 方針
-- - 実装（apps/server/src）が実際に読み書きするテーブル・列だけに権限を与える
-- - 過去の記録（入退室・開閉室・鍵の譲渡履歴）は、追記と「退室・閉室」の記録だけを許可し、
--   入室日時・利用者・部室の書き換えや削除はできないようにする
-- - 学生証の紐付け（nfc_cards）は登録と解除のみ。内容の書き換えはできない
-- - ユーザーの Discord ID・旧認証基盤の ID は書き換えられない（同一人物の判定に使うため）
-- - 旧システム専用のテーブル（room_statuses・access_tokens・schema_migrations など）は参照もできない
--
-- マイグレーションでテーブルや列を追加した場合は、このファイルを更新して再実行すること。
-- apps/server/test/runtime-role.test.ts が、このロールで実際の処理を実行して権限の過不足を確認する。

\set ON_ERROR_STOP on
BEGIN;

-- 前提の確認。満たさない場合はここで中断する
DO $$
DECLARE
  app_role oid;
BEGIN
  SELECT oid INTO app_role FROM pg_roles WHERE rolname = 'jyogi_rooms_app';
  IF app_role IS NULL THEN
    RAISE EXCEPTION 'ロール jyogi_rooms_app がありません。docs/operations.md の手順で作成してください';
  END IF;
  -- Neon の管理画面などで作成したロールは neon_superuser に所属し、ここで付与する権限に関係なく
  -- 全データを読み書きできてしまうため、強い属性やほかのロールへの所属があれば中断する
  IF EXISTS (
    SELECT 1 FROM pg_roles
    WHERE oid = app_role
      AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
  ) OR EXISTS (SELECT 1 FROM pg_auth_members WHERE member = app_role) THEN
    RAISE EXCEPTION 'ロール jyogi_rooms_app に強い権限があるか、ほかのロールに所属しています。SQL で作成し直してください';
  END IF;
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO jyogi_rooms_app', current_database());
END $$;

-- 付け直す前に、public スキーマの権限をすべて取り消す（再実行しても余分な権限が残らないように）
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM jyogi_rooms_app;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM jyogi_rooms_app;
REVOKE ALL ON SCHEMA public FROM jyogi_rooms_app;
GRANT USAGE ON SCHEMA public TO jyogi_rooms_app;

-- マスターデータ（参照のみ）
GRANT SELECT ON roles TO jyogi_rooms_app;
-- 部室: 入退室処理で行ロック（SELECT ... FOR UPDATE）を取るために UPDATE 権限が必要。
-- 実際に更新できる列は updated_at に限定する
GRANT SELECT, UPDATE (updated_at) ON rooms TO jyogi_rooms_app;

-- ユーザー: ログイン時の作成と、表示名・Discord サーバーの所属情報・ロールの更新
GRANT SELECT, INSERT ON users TO jyogi_rooms_app;
GRANT UPDATE (username, display_name, avatar_url, guild_nickname, guild_roles, last_synced_at, role_id, updated_at)
  ON users TO jyogi_rooms_app;
GRANT SELECT, INSERT, UPDATE ON user_sessions TO jyogi_rooms_app;

-- 入退室・開閉室: 記録の追加と、退室・閉室の記録のみ
GRANT SELECT, INSERT ON room_visits TO jyogi_rooms_app;
GRANT UPDATE (exited_at, source, updated_at) ON room_visits TO jyogi_rooms_app;
GRANT SELECT, INSERT ON room_sessions TO jyogi_rooms_app;
GRANT UPDATE (closed_at, closed_by_id, updated_at) ON room_sessions TO jyogi_rooms_app;

-- 学生証: 登録と解除のみ。登録申請とリーダーの再送判定は一時データ
GRANT SELECT, INSERT, DELETE ON nfc_cards TO jyogi_rooms_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON nfc_registration_requests TO jyogi_rooms_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON reader_requests TO jyogi_rooms_app;

-- 鍵: 所持者の変更のみ（鍵そのものの追加・削除はしない）。譲渡履歴は追記のみ
GRANT SELECT ON keys TO jyogi_rooms_app;
GRANT UPDATE (user_id, updated_at) ON keys TO jyogi_rooms_app;
GRANT SELECT, INSERT ON key_transfer_logs TO jyogi_rooms_app;

-- 予約・設定・更新情報
GRANT SELECT, INSERT, UPDATE, DELETE ON reservations TO jyogi_rooms_app;
GRANT SELECT, INSERT, UPDATE ON settings TO jyogi_rooms_app;
GRANT SELECT, INSERT, UPDATE ON scheduled_announcements TO jyogi_rooms_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON app_updates TO jyogi_rooms_app;

-- ゲーム状況: 記録の追加と、退出・終了の記録のみ。ゲーム名は登録と、候補から外す・戻す操作のみ
GRANT SELECT, INSERT ON games TO jyogi_rooms_app;
GRANT UPDATE (hidden_at, updated_at) ON games TO jyogi_rooms_app;
GRANT SELECT, INSERT ON game_sessions TO jyogi_rooms_app;
GRANT UPDATE (last_activity_at, note, recruit_count, ended_at, ended_by_id, updated_at) ON game_sessions TO jyogi_rooms_app;
GRANT SELECT, INSERT ON game_participants TO jyogi_rooms_app;
GRANT UPDATE (left_at, updated_at) ON game_participants TO jyogi_rooms_app;

-- 来室予定: 登録・削除と、時間帯の変更のみ
GRANT SELECT, INSERT, DELETE ON visit_plans TO jyogi_rooms_app;
GRANT UPDATE (slots, open_ended, updated_at) ON visit_plans TO jyogi_rooms_app;

-- 行を追加するテーブルの ID の採番
GRANT USAGE ON SEQUENCE
  users_id_seq,
  user_sessions_id_seq,
  room_visits_id_seq,
  room_sessions_id_seq,
  nfc_cards_id_seq,
  nfc_registration_requests_id_seq,
  reader_requests_id_seq,
  key_transfer_logs_id_seq,
  reservations_id_seq,
  settings_id_seq,
  scheduled_announcements_id_seq,
  app_updates_id_seq,
  games_id_seq,
  game_sessions_id_seq,
  game_participants_id_seq,
  visit_plans_id_seq
TO jyogi_rooms_app;

COMMIT;
