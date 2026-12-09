CREATE TABLE "salary_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"link_id" uuid NOT NULL,
	"month" text NOT NULL,
	"paid_on" date NOT NULL,
	"amount_minor" integer NOT NULL,
	"currency" text NOT NULL,
	"receipt_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "salary_records_receiptKey_unique" UNIQUE("receipt_key")
);
--> statement-breakpoint
ALTER TABLE "salary_records" ADD CONSTRAINT "salary_records_link_id_sponsor_worker_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."sponsor_worker_links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "salary_link_month_idx" ON "salary_records" USING btree ("link_id","month");--> statement-breakpoint
CREATE INDEX "salary_created_idx" ON "salary_records" USING btree ("created_at");