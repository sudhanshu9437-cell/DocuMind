CREATE TABLE "document_explanations" (
	"document_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"language" text NOT NULL,
	"basis" text NOT NULL,
	"content" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_explanations_document_id_language_pk" PRIMARY KEY("document_id","language")
);
--> statement-breakpoint
ALTER TABLE "document_explanations" ADD CONSTRAINT "document_explanations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_explanations" ADD CONSTRAINT "document_explanations_document_id_user_id_documents_id_user_id_fk" FOREIGN KEY ("document_id","user_id") REFERENCES "public"."documents"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_explanations_user_id_index" ON "document_explanations" USING btree ("user_id");