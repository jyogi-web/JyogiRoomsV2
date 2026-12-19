CREATE TABLE "visit_plans" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" bigint NOT NULL,
	"room_id" bigint NOT NULL,
	"date" date NOT NULL,
	"slots" integer[] NOT NULL,
	"open_ended" boolean NOT NULL,
	"created_at" timestamp (6) NOT NULL,
	"updated_at" timestamp (6) NOT NULL,
	CONSTRAINT "visit_plans_slots_valid" CHECK (cardinality(slots) > 0 AND slots <@ ARRAY[1, 2, 3, 4, 5, 6])
);
--> statement-breakpoint
ALTER TABLE "visit_plans" ADD CONSTRAINT "visit_plans_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_plans" ADD CONSTRAINT "visit_plans_room_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "visit_plans_date_room_id_user_id_unique" ON "visit_plans" USING btree ("date","room_id","user_id");--> statement-breakpoint
CREATE INDEX "visit_plans_user_id_idx" ON "visit_plans" USING btree ("user_id");