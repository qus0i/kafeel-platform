ALTER TABLE "subscriptions" ADD COLUMN "store" text;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "store_ref" text;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "store_environment" text;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "store_signed_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "subscriptions_store_ref_idx" ON "subscriptions" USING btree ("store","store_ref");