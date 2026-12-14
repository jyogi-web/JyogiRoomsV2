-- V2 の Worker が実行時に使う PostgreSQL ロール（必要最小限の権限）
--
-- 使い方（管理者ロールで実行する。何度実行しても同じ状態になる）
--   psql "<管理者の接続URL>" -f apps/server/scripts/sql/runtime-role.sql
--   psql "<管理者の接続URL>" -c "\password jyogi_rooms_app"   -- パスワードはファイルに書かず、対話的に設定する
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

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'jyogi_rooms_app') THEN
    CREATE ROLE jyogi_rooms_app LOGIN;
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
  app_updates_id_seq
TO jyogi_rooms_app;
