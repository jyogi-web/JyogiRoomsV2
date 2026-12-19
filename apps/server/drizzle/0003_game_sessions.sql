CREATE TABLE "game_participants" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"session_id" bigint NOT NULL,
	"user_id" bigint NOT NULL,
	"joined_at" timestamp (6) NOT NULL,
	"left_at" timestamp (6),
	"created_at" timestamp (6) NOT NULL,
	"updated_at" timestamp (6) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "game_sessions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"room_id" bigint NOT NULL,
	"game_id" bigint NOT NULL,
	"started_by_id" bigint NOT NULL,
	"started_at" timestamp (6) NOT NULL,
	"last_activity_at" timestamp (6) NOT NULL,
	"ended_at" timestamp (6),
	"ended_by_id" bigint,
	"created_at" timestamp (6) NOT NULL,
	"updated_at" timestamp (6) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "games" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar NOT NULL,
	"name_key" varchar NOT NULL,
	"created_by_id" bigint NOT NULL,
	"hidden_at" timestamp (6),
	"created_at" timestamp (6) NOT NULL,
	"updated_at" timestamp (6) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "game_participants" ADD CONSTRAINT "game_participants_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."game_sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_participants" ADD CONSTRAINT "game_participants_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_sessions" ADD CONSTRAINT "game_sessions_room_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_sessions" ADD CONSTRAINT "game_sessions_game_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_sessions" ADD CONSTRAINT "game_sessions_started_by_id_fk" FOREIGN KEY ("started_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_sessions" ADD CONSTRAINT "game_sessions_ended_by_id_fk" FOREIGN KEY ("ended_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_created_by_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "game_participants_session_id_idx" ON "game_participants" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "game_participants_user_id_idx" ON "game_participants" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "game_participants_user_id_active_unique" ON "game_participants" USING btree ("user_id") WHERE (left_at IS NULL);--> statement-breakpoint
CREATE INDEX "game_sessions_room_id_active_idx" ON "game_sessions" USING btree ("room_id") WHERE (ended_at IS NULL);--> statement-breakpoint
CREATE INDEX "game_sessions_game_id_idx" ON "game_sessions" USING btree ("game_id");--> statement-breakpoint
CREATE UNIQUE INDEX "games_name_key_unique" ON "games" USING btree ("name_key");