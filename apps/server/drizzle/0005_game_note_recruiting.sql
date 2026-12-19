ALTER TABLE "game_sessions" ADD COLUMN "note" varchar;--> statement-breakpoint
ALTER TABLE "game_sessions" ADD COLUMN "recruiting" boolean DEFAULT false NOT NULL;