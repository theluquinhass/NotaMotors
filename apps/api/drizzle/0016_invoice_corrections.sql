ALTER TABLE "invoice_issuances" ADD CONSTRAINT "invoice_issuances_store_id_uq" UNIQUE("store_id","id");--> statement-breakpoint
CREATE TYPE "public"."correction_status" AS ENUM('authorized', 'rejected');--> statement-breakpoint
CREATE TABLE "invoice_corrections" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"store_id" uuid NOT NULL,
	"issuance_id" uuid NOT NULL,
	"text" text NOT NULL,
	"status" "correction_status" NOT NULL,
	"sequence" integer,
	"sefaz_code" text,
	"sefaz_message" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoice_corrections_text_ck" CHECK (char_length("invoice_corrections"."text") between 15 and 1000),
	CONSTRAINT "invoice_corrections_sequence_ck" CHECK ("invoice_corrections"."sequence" is null or "invoice_corrections"."sequence" between 1 and 20)
);
--> statement-breakpoint
ALTER TABLE "invoice_corrections" ADD CONSTRAINT "invoice_corrections_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_corrections" ADD CONSTRAINT "invoice_corrections_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_corrections" ADD CONSTRAINT "invoice_corrections_issuance_fk" FOREIGN KEY ("store_id","issuance_id") REFERENCES "public"."invoice_issuances"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invoice_corrections_issuance_idx" ON "invoice_corrections" USING btree ("store_id","issuance_id","created_at");--> statement-breakpoint
-- Separação por loja (RLS), na mesma migração da tabela: ver CLAUDE.md.
ALTER TABLE "invoice_corrections" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "invoice_corrections_tenant" ON "invoice_corrections"
  USING ("store_id" = app_current_store_id())
  WITH CHECK ("store_id" = app_current_store_id());
--> statement-breakpoint
-- Histórico das cartas: a API só grava (como status_events).
REVOKE UPDATE, DELETE ON "invoice_corrections" FROM notamotors_app;
