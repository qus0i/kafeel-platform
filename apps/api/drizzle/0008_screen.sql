CREATE TABLE "screen_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"link_id" uuid NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"requested_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"ended_by" uuid
);
--> statement-breakpoint
ALTER TABLE "screen_sessions" ADD CONSTRAINT "screen_sessions_link_id_sponsor_worker_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."sponsor_worker_links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "screen_sessions_link_idx" ON "screen_sessions" USING btree ("link_id","requested_at");