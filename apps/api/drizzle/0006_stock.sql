CREATE TYPE "public"."acquisition_kind" AS ENUM('purchase', 'trade_in');--> statement-breakpoint
CREATE TYPE "public"."invoice_issuer" AS ENUM('store', 'seller');--> statement-breakpoint
CREATE TYPE "public"."seller_fiscal_type" AS ENUM('person', 'mei', 'company_simples', 'company_regular');--> statement-breakpoint
CREATE TYPE "public"."stock_status" AS ENUM('available', 'reserved', 'sold');--> statement-breakpoint
CREATE TABLE "acquisitions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"store_id" uuid NOT NULL,
	"stock_entry_id" uuid NOT NULL,
	"kind" "acquisition_kind" NOT NULL,
	"seller_party_id" uuid NOT NULL,
	"seller_fiscal_type" "seller_fiscal_type" NOT NULL,
	"acquired_on" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"invoice_key" char(44),
	"invoice_number" text,
	"invoice_series" text,
	"invoice_issuer" "invoice_issuer",
	"presumed_credit_amount" numeric(14, 2),
	"presumed_credit_validated" boolean DEFAULT false NOT NULL,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "acquisitions_store_id_uq" UNIQUE("store_id","id"),
	CONSTRAINT "acquisitions_store_stock_entry_uq" UNIQUE("store_id","stock_entry_id"),
	CONSTRAINT "acquisitions_amount_ck" CHECK ("acquisitions"."amount" > 0),
	CONSTRAINT "acquisitions_invoice_key_ck" CHECK ("acquisitions"."invoice_key" ~ '^[0-9]{44}$'),
	CONSTRAINT "acquisitions_invoice_number_ck" CHECK ("acquisitions"."invoice_number" ~ '^[0-9]{1,9}$'),
	CONSTRAINT "acquisitions_invoice_series_ck" CHECK ("acquisitions"."invoice_series" ~ '^[0-9]{1,3}$'),
	CONSTRAINT "acquisitions_presumed_credit_ck" CHECK ("acquisitions"."presumed_credit_amount" is null or "acquisitions"."presumed_credit_amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "status_events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"store_id" uuid NOT NULL,
	"stock_entry_id" uuid NOT NULL,
	"from_status" "stock_status",
	"to_status" "stock_status" NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_entries" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"store_id" uuid NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"status" "stock_status" DEFAULT 'available' NOT NULL,
	"entry_date" date NOT NULL,
	"entry_km" integer NOT NULL,
	"asking_price" numeric(14, 2),
	"reserved_party_id" uuid,
	"reserved_until" date,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_entries_store_id_uq" UNIQUE("store_id","id"),
	CONSTRAINT "stock_entries_entry_km_ck" CHECK ("stock_entries"."entry_km" >= 0),
	CONSTRAINT "stock_entries_asking_price_ck" CHECK ("stock_entries"."asking_price" > 0),
	CONSTRAINT "stock_entries_reservation_ck" CHECK (("stock_entries"."status" = 'reserved') = ("stock_entries"."reserved_party_id" is not null)
        and ("stock_entries"."reserved_until" is null or "stock_entries"."status" = 'reserved'))
);
--> statement-breakpoint
ALTER TABLE "acquisitions" ADD CONSTRAINT "acquisitions_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acquisitions" ADD CONSTRAINT "acquisitions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acquisitions" ADD CONSTRAINT "acquisitions_stock_entry_fk" FOREIGN KEY ("store_id","stock_entry_id") REFERENCES "public"."stock_entries"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acquisitions" ADD CONSTRAINT "acquisitions_seller_fk" FOREIGN KEY ("store_id","seller_party_id") REFERENCES "public"."parties"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "status_events" ADD CONSTRAINT "status_events_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "status_events" ADD CONSTRAINT "status_events_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "status_events" ADD CONSTRAINT "status_events_stock_entry_fk" FOREIGN KEY ("store_id","stock_entry_id") REFERENCES "public"."stock_entries"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_entries" ADD CONSTRAINT "stock_entries_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_entries" ADD CONSTRAINT "stock_entries_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_entries" ADD CONSTRAINT "stock_entries_vehicle_fk" FOREIGN KEY ("store_id","vehicle_id") REFERENCES "public"."vehicles"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_entries" ADD CONSTRAINT "stock_entries_reserved_party_fk" FOREIGN KEY ("store_id","reserved_party_id") REFERENCES "public"."parties"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "acquisitions_store_seller_idx" ON "acquisitions" USING btree ("store_id","seller_party_id");--> statement-breakpoint
CREATE INDEX "status_events_entry_idx" ON "status_events" USING btree ("store_id","stock_entry_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_entries_open_vehicle_uq" ON "stock_entries" USING btree ("store_id","vehicle_id") WHERE "stock_entries"."status" <> 'sold';--> statement-breakpoint
CREATE INDEX "stock_entries_store_status_idx" ON "stock_entries" USING btree ("store_id","status","entry_date");--> statement-breakpoint
-- Separação por loja (RLS), na mesma migração das tabelas: ver CLAUDE.md.
ALTER TABLE "stock_entries" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "stock_entries_tenant" ON "stock_entries"
  USING ("store_id" = app_current_store_id())
  WITH CHECK ("store_id" = app_current_store_id());
--> statement-breakpoint
ALTER TABLE "acquisitions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "acquisitions_tenant" ON "acquisitions"
  USING ("store_id" = app_current_store_id())
  WITH CHECK ("store_id" = app_current_store_id());
--> statement-breakpoint
ALTER TABLE "status_events" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "status_events_tenant" ON "status_events"
  USING ("store_id" = app_current_store_id())
  WITH CHECK ("store_id" = app_current_store_id());
--> statement-breakpoint
-- Histórico só cresce: a API grava e lê, mas não altera nem apaga.
REVOKE UPDATE, DELETE ON "status_events" FROM notamotors_app;
