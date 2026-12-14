-- V2 で追加するテーブル・制約（既存データを変更しない追加のみ）
-- 適用前に scripts/precheck.ts で既存データが制約を満たすことを確認すること
CREATE TABLE "reader_requests" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"request_key" varchar(100) NOT NULL,
	"room_id" bigint NOT NULL,
	"response_status" integer NOT NULL,
	"response_body" jsonb NOT NULL,
	"created_at" timestamp (6) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_sessions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" bigint NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp (6) NOT NULL,
	"last_used_at" timestamp (6) NOT NULL,
	"revoked_at" timestamp (6),
	"created_at" timestamp (6) NOT NULL,
	"updated_at" timestamp (6) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "nfc_registration_requests" ADD COLUMN "room_id" bigint;--> statement-breakpoint
ALTER TABLE "reader_requests" ADD CONSTRAINT "reader_requests_room_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "reader_requests_room_id_request_key_unique" ON "reader_requests" USING btree ("room_id","request_key");--> statement-breakpoint
CREATE INDEX "reader_requests_created_at_idx" ON "reader_requests" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "user_sessions_token_hash_unique" ON "user_sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "user_sessions_user_id_idx" ON "user_sessions" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "nfc_registration_requests" ADD CONSTRAINT "nfc_registration_requests_room_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "index_nfc_registration_requests_on_room_id" ON "nfc_registration_requests" USING btree ("room_id");--> statement-breakpoint
CREATE UNIQUE INDEX "index_room_visits_on_user_id_active_unique" ON "room_visits" USING btree ("user_id") WHERE (exited_at IS NULL);--> statement-breakpoint
-- 予約の終了時刻は開始時刻より後
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_end_after_start" CHECK ("end_at" > "start_at");--> statement-breakpoint
-- 同一時間帯の重複予約を禁止する（終了時刻と次の開始時刻が同じ場合は許可）
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_no_overlap" EXCLUDE USING gist (tsrange("start_at", "end_at", '[)') WITH &&);
