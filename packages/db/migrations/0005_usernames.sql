ALTER TABLE "document_shares" ALTER COLUMN "recipient_email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "document_shares" ADD COLUMN "recipient_id" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "username" text;--> statement-breakpoint
-- Accounts from before get a username like new ones do: first name plus six digits.
UPDATE "users" SET "username" =
	coalesce(nullif(left(regexp_replace(regexp_replace(lower(split_part(trim("name"), ' ', 1)), '[^a-z0-9]', '', 'g'), '^[0-9]+', ''), 14), ''), 'user')
	|| floor(100000 + random() * 900000)::int;--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "username" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "document_shares" ADD CONSTRAINT "document_shares_recipient_id_users_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_shares_recipient_id_created_at_index" ON "document_shares" USING btree ("recipient_id","created_at");--> statement-breakpoint
ALTER TABLE "document_shares" ADD CONSTRAINT "document_shares_document_id_recipient_id_unique" UNIQUE("document_id","recipient_id");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_username_unique" UNIQUE("username");--> statement-breakpoint
ALTER TABLE "document_shares" ADD CONSTRAINT "document_shares_one_recipient" CHECK (num_nonnulls("document_shares"."recipient_email", "document_shares"."recipient_id") = 1);