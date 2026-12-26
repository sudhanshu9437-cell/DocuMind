CREATE TABLE "id_numbers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"key" text NOT NULL,
	"kind" text NOT NULL,
	"sealed" text NOT NULL,
	"page_number" integer,
	CONSTRAINT "id_numbers_document_id_key_unique" UNIQUE("document_id","key")
);
--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "starred" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "id_numbers" ADD CONSTRAINT "id_numbers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "id_numbers" ADD CONSTRAINT "id_numbers_document_id_user_id_documents_id_user_id_fk" FOREIGN KEY ("document_id","user_id") REFERENCES "public"."documents"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "id_numbers_user_id_kind_index" ON "id_numbers" USING btree ("user_id","kind");