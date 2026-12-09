CREATE TABLE "chat_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"link_id" uuid NOT NULL,
	"sender_id" uuid NOT NULL,
	"body" text NOT NULL,
	"source_lang" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chat_translations" (
	"message_id" uuid NOT NULL,
	"lang" text NOT NULL,
	"text" text NOT NULL,
	"provider" text NOT NULL,
	CONSTRAINT "chat_translations_message_id_lang_pk" PRIMARY KEY("message_id","lang")
);
--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_link_id_sponsor_worker_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."sponsor_worker_links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_sender_id_users_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_translations" ADD CONSTRAINT "chat_translations_message_id_chat_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."chat_messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_messages_link_created_idx" ON "chat_messages" USING btree ("link_id","created_at");