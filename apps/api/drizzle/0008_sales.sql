CREATE TYPE "public"."payment_method" AS ENUM('pix', 'cash', 'financing', 'card', 'transfer', 'trade_in');--> statement-breakpoint
CREATE TYPE "public"."sale_status" AS ENUM('draft', 'confirmed', 'cancelled');--> statement-breakpoint
CREATE TABLE "sale_payments" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"store_id" uuid NOT NULL,
	"sale_id" uuid NOT NULL,
	"method" "payment_method" NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"trade_in_vehicle_id" uuid,
	"trade_in_km" integer,
	"trade_in_acquisition_id" uuid,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sale_payments_amount_ck" CHECK ("sale_payments"."amount" > 0),
	CONSTRAINT "sale_payments_trade_in_ck" CHECK (("sale_payments"."method" = 'trade_in') = ("sale_payments"."trade_in_vehicle_id" is not null)
        and ("sale_payments"."method" = 'trade_in') = ("sale_payments"."trade_in_km" is not null)
        and ("sale_payments"."trade_in_acquisition_id" is null or "sale_payments"."method" = 'trade_in')),
	CONSTRAINT "sale_payments_trade_in_km_ck" CHECK ("sale_payments"."trade_in_km" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sales" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"store_id" uuid NOT NULL,
	"stock_entry_id" uuid NOT NULL,
	"buyer_party_id" uuid NOT NULL,
	"salesperson_user_id" uuid NOT NULL,
	"status" "sale_status" DEFAULT 'draft' NOT NULL,
	"sold_on" date NOT NULL,
	"price" numeric(14, 2) NOT NULL,
	"external_invoice_key" char(44),
	"confirmed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_store_id_uq" UNIQUE("store_id","id"),
	CONSTRAINT "sales_price_ck" CHECK ("sales"."price" > 0),
	CONSTRAINT "sales_invoice_key_ck" CHECK ("sales"."external_invoice_key" ~ '^[0-9]{44}$'),
	CONSTRAINT "sales_confirmed_at_ck" CHECK ("sales"."status" = 'draft' or "sales"."confirmed_at" is not null or "sales"."status" = 'cancelled'),
	CONSTRAINT "sales_cancelled_ck" CHECK (("sales"."status" = 'cancelled') = ("sales"."cancelled_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_sale_fk" FOREIGN KEY ("store_id","sale_id") REFERENCES "public"."sales"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_trade_in_vehicle_fk" FOREIGN KEY ("store_id","trade_in_vehicle_id") REFERENCES "public"."vehicles"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_trade_in_acquisition_fk" FOREIGN KEY ("store_id","trade_in_acquisition_id") REFERENCES "public"."acquisitions"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_stock_entry_fk" FOREIGN KEY ("store_id","stock_entry_id") REFERENCES "public"."stock_entries"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_buyer_fk" FOREIGN KEY ("store_id","buyer_party_id") REFERENCES "public"."parties"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_salesperson_fk" FOREIGN KEY ("store_id","salesperson_user_id") REFERENCES "public"."memberships"("store_id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sale_payments_sale_idx" ON "sale_payments" USING btree ("store_id","sale_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_open_stock_entry_uq" ON "sales" USING btree ("store_id","stock_entry_id") WHERE "sales"."status" <> 'cancelled';--> statement-breakpoint
CREATE INDEX "sales_store_status_idx" ON "sales" USING btree ("store_id","status","sold_on");--> statement-breakpoint
CREATE INDEX "sales_store_buyer_idx" ON "sales" USING btree ("store_id","buyer_party_id");--> statement-breakpoint
-- Separação por loja (RLS), na mesma migração das tabelas: ver CLAUDE.md.
ALTER TABLE "sales" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "sales_tenant" ON "sales"
  USING ("store_id" = app_current_store_id())
  WITH CHECK ("store_id" = app_current_store_id());
--> statement-breakpoint
ALTER TABLE "sale_payments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "sale_payments_tenant" ON "sale_payments"
  USING ("store_id" = app_current_store_id())
  WITH CHECK ("store_id" = app_current_store_id());
