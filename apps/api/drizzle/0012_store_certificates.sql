CREATE TABLE "store_certificates" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"store_id" uuid NOT NULL,
	"holder_name" text NOT NULL,
	"cnpj" text NOT NULL,
	"serial_number" text NOT NULL,
	"fingerprint_sha256" text NOT NULL,
	"valid_from" timestamp with time zone NOT NULL,
	"valid_to" timestamp with time zone NOT NULL,
	"pfx_encrypted" "bytea",
	"password_encrypted" "bytea",
	"deactivated_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_certificates_cnpj_format_ck" CHECK ("store_certificates"."cnpj" ~ '^[0-9A-Z]{12}[0-9]{2}$'),
	CONSTRAINT "store_certificates_validity_ck" CHECK ("store_certificates"."valid_to" > "store_certificates"."valid_from"),
	CONSTRAINT "store_certificates_secrets_ck" CHECK (case when "store_certificates"."deactivated_at" is null
        then "store_certificates"."pfx_encrypted" is not null and "store_certificates"."password_encrypted" is not null
        else "store_certificates"."pfx_encrypted" is null and "store_certificates"."password_encrypted" is null end)
);
--> statement-breakpoint
ALTER TABLE "store_certificates" ADD CONSTRAINT "store_certificates_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_certificates" ADD CONSTRAINT "store_certificates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "store_certificates_active_uq" ON "store_certificates" USING btree ("store_id") WHERE "store_certificates"."deactivated_at" is null;--> statement-breakpoint
CREATE INDEX "store_certificates_store_idx" ON "store_certificates" USING btree ("store_id","created_at");--> statement-breakpoint
-- Separação por loja (RLS), na mesma migração da tabela: ver CLAUDE.md.
ALTER TABLE "store_certificates" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "store_certificates_tenant" ON "store_certificates"
  USING ("store_id" = app_current_store_id())
  WITH CHECK ("store_id" = app_current_store_id());
