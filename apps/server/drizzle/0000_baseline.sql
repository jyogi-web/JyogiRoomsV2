-- 旧 JyogiRooms（Rails）が作成した既存スキーマ（2026-08-25 時点の db/schema.rb と同等）
--
-- 本番DBにはすでに存在するため、users テーブルが存在しない場合（新しいローカルDBなど）のみ作成する。
-- 既存DBに対しては何も変更しない。
DO $$
BEGIN
  IF to_regclass('public.users') IS NULL THEN
    CREATE TABLE "access_tokens" (
    	"id" bigserial PRIMARY KEY NOT NULL,
    	"expires_at" timestamp (6) NOT NULL,
    	"revoked" boolean DEFAULT false NOT NULL,
    	"token" varchar NOT NULL,
    	"user_id" bigint NOT NULL,
    	"created_at" timestamp (6) NOT NULL,
    	"updated_at" timestamp (6) NOT NULL
    );
    CREATE TABLE "app_updates" (
    	"id" bigserial PRIMARY KEY NOT NULL,
    	"description" text NOT NULL,
    	"released_on" date NOT NULL,
    	"title" varchar NOT NULL,
    	"created_at" timestamp (6) NOT NULL,
    	"updated_at" timestamp (6) NOT NULL
    );
    CREATE TABLE "key_transfer_logs" (
    	"id" bigserial PRIMARY KEY NOT NULL,
    	"from_user_id" bigint NOT NULL,
    	"room_id" bigint NOT NULL,
    	"to_user_id" bigint NOT NULL,
    	"created_at" timestamp (6) NOT NULL,
    	"updated_at" timestamp (6) NOT NULL
    );
    CREATE TABLE "keys" (
    	"id" bigserial PRIMARY KEY NOT NULL,
    	"room_id" bigint NOT NULL,
    	"user_id" bigint,
    	"created_at" timestamp (6) NOT NULL,
    	"updated_at" timestamp (6) NOT NULL
    );
    CREATE TABLE "nfc_cards" (
    	"id" bigserial PRIMARY KEY NOT NULL,
    	"card_uid" varchar NOT NULL,
    	"student_id" varchar,
    	"student_name" varchar,
    	"user_id" bigint NOT NULL,
    	"created_at" timestamp (6) NOT NULL,
    	"updated_at" timestamp (6) NOT NULL
    );
    CREATE TABLE "nfc_registration_requests" (
    	"id" bigserial PRIMARY KEY NOT NULL,
    	"card_uid" varchar,
    	"expires_at" timestamp (6) NOT NULL,
    	"student_id" varchar,
    	"student_name" varchar,
    	"user_id" bigint NOT NULL,
    	"created_at" timestamp (6) NOT NULL,
    	"updated_at" timestamp (6) NOT NULL
    );
    CREATE TABLE "reservations" (
    	"id" bigserial PRIMARY KEY NOT NULL,
    	"end_at" timestamp (6) NOT NULL,
    	"purpose" varchar,
    	"start_at" timestamp (6) NOT NULL,
    	"user_id" bigint NOT NULL,
    	"created_at" timestamp (6) NOT NULL,
    	"updated_at" timestamp (6) NOT NULL
    );
    CREATE TABLE "roles" (
    	"id" bigserial PRIMARY KEY NOT NULL,
    	"name" varchar NOT NULL,
    	"created_at" timestamp (6) NOT NULL,
    	"updated_at" timestamp (6) NOT NULL
    );
    CREATE TABLE "room_sessions" (
    	"id" bigserial PRIMARY KEY NOT NULL,
    	"closed_at" timestamp (6),
    	"closed_by_id" bigint,
    	"opened_at" timestamp (6) NOT NULL,
    	"opened_by_id" bigint NOT NULL,
    	"room_id" bigint NOT NULL,
    	"created_at" timestamp (6) NOT NULL,
    	"updated_at" timestamp (6) NOT NULL
    );
    CREATE TABLE "room_statuses" (
    	"id" bigserial PRIMARY KEY NOT NULL,
    	"is_open" boolean DEFAULT false NOT NULL,
    	"occupant_count" integer DEFAULT 0 NOT NULL,
    	"occupants" jsonb DEFAULT '[]'::jsonb NOT NULL,
    	"opened_at" timestamp (6),
    	"opened_by_id" bigint,
    	"room_id" bigint NOT NULL,
    	"created_at" timestamp (6) NOT NULL,
    	"updated_at" timestamp (6) NOT NULL
    );
    CREATE TABLE "room_visits" (
    	"id" bigserial PRIMARY KEY NOT NULL,
    	"entered_at" timestamp (6) NOT NULL,
    	"exited_at" timestamp (6),
    	"room_id" bigint NOT NULL,
    	"source" varchar DEFAULT 'web' NOT NULL,
    	"user_id" bigint NOT NULL,
    	"created_at" timestamp (6) NOT NULL,
    	"updated_at" timestamp (6) NOT NULL
    );
    CREATE TABLE "rooms" (
    	"id" bigserial PRIMARY KEY NOT NULL,
    	"name" varchar NOT NULL,
    	"room_number" varchar NOT NULL,
    	"created_at" timestamp (6) NOT NULL,
    	"updated_at" timestamp (6) NOT NULL
    );
    CREATE TABLE "scheduled_announcements" (
    	"id" bigserial PRIMARY KEY NOT NULL,
    	"enabled" boolean DEFAULT true NOT NULL,
    	"hour" integer DEFAULT 20 NOT NULL,
    	"message" text NOT NULL,
    	"minute" integer DEFAULT 0 NOT NULL,
    	"created_at" timestamp (6) NOT NULL,
    	"updated_at" timestamp (6) NOT NULL
    );
    CREATE TABLE "settings" (
    	"id" bigserial PRIMARY KEY NOT NULL,
    	"stats_enabled" boolean DEFAULT true NOT NULL,
    	"created_at" timestamp (6) NOT NULL,
    	"updated_at" timestamp (6) NOT NULL
    );
    CREATE TABLE "users" (
    	"id" bigserial PRIMARY KEY NOT NULL,
    	"avatar_url" varchar,
    	"discord_id" varchar,
    	"display_name" varchar,
    	"guild_nickname" varchar,
    	"guild_roles" jsonb DEFAULT '{}'::jsonb,
    	"jyogi_user_id" varchar(36),
    	"last_synced_at" timestamp (6),
    	"role_id" bigint,
    	"username" varchar,
    	"created_at" timestamp (6) NOT NULL,
    	"updated_at" timestamp (6) NOT NULL
    );
    ALTER TABLE "access_tokens" ADD CONSTRAINT "fk_rails_96fc070778" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
    ALTER TABLE "key_transfer_logs" ADD CONSTRAINT "fk_rails_1f438ea4cb" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;
    ALTER TABLE "key_transfer_logs" ADD CONSTRAINT "fk_rails_3bf5d2a625" FOREIGN KEY ("from_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
    ALTER TABLE "key_transfer_logs" ADD CONSTRAINT "fk_rails_6b507d58f0" FOREIGN KEY ("to_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
    ALTER TABLE "keys" ADD CONSTRAINT "fk_rails_9f3258cfbe" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;
    ALTER TABLE "keys" ADD CONSTRAINT "fk_rails_3d10ea6ad7" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
    ALTER TABLE "nfc_cards" ADD CONSTRAINT "fk_rails_b72db7190d" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
    ALTER TABLE "nfc_registration_requests" ADD CONSTRAINT "fk_rails_c840bf2677" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
    ALTER TABLE "reservations" ADD CONSTRAINT "fk_rails_48a92fce51" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
    ALTER TABLE "room_sessions" ADD CONSTRAINT "fk_rails_231aba81ef" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;
    ALTER TABLE "room_sessions" ADD CONSTRAINT "fk_rails_b84612a98b" FOREIGN KEY ("closed_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
    ALTER TABLE "room_sessions" ADD CONSTRAINT "fk_rails_a3e56798a2" FOREIGN KEY ("opened_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
    ALTER TABLE "room_statuses" ADD CONSTRAINT "fk_rails_4f73ecf923" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;
    ALTER TABLE "room_statuses" ADD CONSTRAINT "fk_rails_ca785f5472" FOREIGN KEY ("opened_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
    ALTER TABLE "room_visits" ADD CONSTRAINT "fk_rails_e9662b574d" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;
    ALTER TABLE "room_visits" ADD CONSTRAINT "fk_rails_ad8df68176" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
    ALTER TABLE "users" ADD CONSTRAINT "fk_rails_642f17018b" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE no action ON UPDATE no action;
    CREATE INDEX "index_access_tokens_on_expires_at" ON "access_tokens" USING btree ("expires_at");
    CREATE UNIQUE INDEX "index_access_tokens_on_token" ON "access_tokens" USING btree ("token");
    CREATE INDEX "index_access_tokens_on_user_id_and_revoked" ON "access_tokens" USING btree ("user_id","revoked");
    CREATE INDEX "index_access_tokens_on_user_id" ON "access_tokens" USING btree ("user_id");
    CREATE INDEX "index_app_updates_on_released_on" ON "app_updates" USING btree ("released_on");
    CREATE INDEX "index_key_transfer_logs_on_created_at" ON "key_transfer_logs" USING btree ("created_at");
    CREATE INDEX "index_key_transfer_logs_on_from_user_id" ON "key_transfer_logs" USING btree ("from_user_id");
    CREATE INDEX "index_key_transfer_logs_on_room_id_and_created_at" ON "key_transfer_logs" USING btree ("room_id","created_at");
    CREATE INDEX "index_key_transfer_logs_on_to_user_id" ON "key_transfer_logs" USING btree ("to_user_id");
    CREATE UNIQUE INDEX "index_keys_on_room_id_and_user_id" ON "keys" USING btree ("room_id","user_id");
    CREATE INDEX "index_keys_on_room_id" ON "keys" USING btree ("room_id");
    CREATE INDEX "index_keys_on_user_id" ON "keys" USING btree ("user_id");
    CREATE UNIQUE INDEX "index_nfc_cards_on_card_uid" ON "nfc_cards" USING btree ("card_uid");
    CREATE UNIQUE INDEX "index_nfc_cards_on_user_id" ON "nfc_cards" USING btree ("user_id");
    CREATE INDEX "index_nfc_registration_requests_on_expires_at" ON "nfc_registration_requests" USING btree ("expires_at");
    CREATE INDEX "index_nfc_registration_requests_on_user_id" ON "nfc_registration_requests" USING btree ("user_id");
    CREATE INDEX "index_reservations_on_start_at_and_end_at" ON "reservations" USING btree ("start_at","end_at");
    CREATE INDEX "index_reservations_on_user_id" ON "reservations" USING btree ("user_id");
    CREATE UNIQUE INDEX "index_roles_on_name" ON "roles" USING btree ("name");
    CREATE INDEX "index_room_sessions_on_closed_by_id" ON "room_sessions" USING btree ("closed_by_id");
    CREATE INDEX "index_room_sessions_on_opened_by_id" ON "room_sessions" USING btree ("opened_by_id");
    CREATE INDEX "index_room_sessions_on_room_id_and_closed_at" ON "room_sessions" USING btree ("room_id","closed_at");
    CREATE INDEX "index_room_sessions_on_room_id" ON "room_sessions" USING btree ("room_id");
    CREATE UNIQUE INDEX "index_room_sessions_on_room_id_active_unique" ON "room_sessions" USING btree ("room_id") WHERE (closed_at IS NULL);
    CREATE INDEX "index_room_statuses_on_opened_by_id" ON "room_statuses" USING btree ("opened_by_id");
    CREATE UNIQUE INDEX "index_room_statuses_on_room_id" ON "room_statuses" USING btree ("room_id");
    CREATE INDEX "index_room_visits_on_room_id_and_exited_at" ON "room_visits" USING btree ("room_id","exited_at");
    CREATE INDEX "index_room_visits_on_room_id" ON "room_visits" USING btree ("room_id");
    CREATE INDEX "index_room_visits_on_user_id_and_exited_at" ON "room_visits" USING btree ("user_id","exited_at");
    CREATE INDEX "index_room_visits_on_user_id" ON "room_visits" USING btree ("user_id");
    CREATE UNIQUE INDEX "index_rooms_on_room_number" ON "rooms" USING btree ("room_number");
    CREATE UNIQUE INDEX "index_users_on_discord_id" ON "users" USING btree ("discord_id");
    CREATE UNIQUE INDEX "index_users_on_jyogi_user_id" ON "users" USING btree ("jyogi_user_id");
    CREATE INDEX "index_users_on_role_id" ON "users" USING btree ("role_id");
  END IF;
END $$;
