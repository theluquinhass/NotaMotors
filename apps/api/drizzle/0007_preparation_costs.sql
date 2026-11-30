CREATE TYPE "public"."preparation_cost_category" AS ENUM('mechanical', 'bodywork', 'cleaning', 'parts', 'documentation', 'other');--> statement-breakpoint
CREATE TABLE "preparation_costs" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"store_id" uuid NOT NULL,
	"stock_entry_id" uuid NOT NULL,
	"category" "preparation_cost_category" NOT NULL,
	"description" text NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"incurred_on" date NOT NULL,
	"supplier_party_id" uuid,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "preparation_costs_amount_ck" CHECK ("preparation_costs"."amount" > 0)
);
--> statement-breakpoint
ALTER TABLE "preparation_costs" ADD CONSTRAINT "preparation_costs_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preparation_costs" ADD CONSTRAINT "preparation_costs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preparation_costs" ADD CONSTRAINT "preparation_costs_stock_entry_fk" FOREIGN KEY ("store_id","stock_entry_id") REFERENCES "public"."stock_entries"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preparation_costs" ADD CONSTRAINT "preparation_costs_supplier_fk" FOREIGN KEY ("store_id","supplier_party_id") REFERENCES "public"."parties"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "preparation_costs_entry_idx" ON "preparation_costs" USING btree ("store_id","stock_entry_id","incurred_on");--> statement-breakpoint
-- Separação por loja (RLS), na mesma migração da tabela: ver CLAUDE.md.
ALTER TABLE "preparation_costs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "preparation_costs_tenant" ON "preparation_costs"
  USING ("store_id" = app_current_store_id())
  WITH CHECK ("store_id" = app_current_store_id());
