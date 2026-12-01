CREATE TYPE "public"."fiscal_environment" AS ENUM('homologation', 'production');--> statement-breakpoint
CREATE TYPE "public"."fiscal_provider" AS ENUM('fake', 'focus_nfe');--> statement-breakpoint
CREATE TYPE "public"."issuance_status" AS ENUM('requested', 'processing', 'authorized', 'rejected', 'failed', 'cancelled');--> statement-breakpoint
CREATE TABLE "invoice_issuances" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"store_id" uuid NOT NULL,
	"sale_id" uuid NOT NULL,
	"reference" text NOT NULL,
	"provider" "fiscal_provider" NOT NULL,
	"environment" "fiscal_environment" NOT NULL,
	"status" "issuance_status" DEFAULT 'requested' NOT NULL,
	"access_key" char(44),
	"number" text,
	"series" text,
	"sefaz_code" text,
	"sefaz_message" text,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"authorized_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoice_issuances_reference_uq" UNIQUE("reference"),
	CONSTRAINT "invoice_issuances_access_key_ck" CHECK ("invoice_issuances"."access_key" ~ '^[0-9]{44}$'),
	CONSTRAINT "invoice_issuances_authorized_ck" CHECK (("invoice_issuances"."status" = 'authorized') = ("invoice_issuances"."access_key" is not null and "invoice_issuances"."authorized_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "invoice_issuances" ADD CONSTRAINT "invoice_issuances_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_issuances" ADD CONSTRAINT "invoice_issuances_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_issuances" ADD CONSTRAINT "invoice_issuances_sale_fk" FOREIGN KEY ("store_id","sale_id") REFERENCES "public"."sales"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_issuances_active_sale_uq" ON "invoice_issuances" USING btree ("store_id","sale_id") WHERE "invoice_issuances"."status" in ('requested', 'processing', 'authorized');--> statement-breakpoint
CREATE INDEX "invoice_issuances_store_sale_idx" ON "invoice_issuances" USING btree ("store_id","sale_id","requested_at");--> statement-breakpoint
-- Separação por loja (RLS), na mesma migração da tabela: ver CLAUDE.md.
ALTER TABLE "invoice_issuances" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "invoice_issuances_tenant" ON "invoice_issuances"
  USING ("store_id" = app_current_store_id())
  WITH CHECK ("store_id" = app_current_store_id());
--> statement-breakpoint
-- O aviso (webhook) do provedor chega sem loja no contexto. Esta função devolve só a loja
-- de um pedido, a partir da referência exata; com ela, o resto roda sob o RLS da loja.
CREATE FUNCTION app_issuance_store_by_reference(p_reference text)
  RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$ SELECT store_id FROM invoice_issuances WHERE reference = p_reference $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_issuance_store_by_reference(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_issuance_store_by_reference(text) TO notamotors_app;
