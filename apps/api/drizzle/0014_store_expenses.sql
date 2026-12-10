CREATE TYPE "public"."expense_category" AS ENUM('rent', 'payroll', 'utilities', 'marketing', 'services', 'bank_fees', 'other');--> statement-breakpoint
CREATE TABLE "store_expenses" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"store_id" uuid NOT NULL,
	"category" "expense_category" NOT NULL,
	"description" text NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"reference_month" date NOT NULL,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_expenses_store_id_uq" UNIQUE("store_id","id"),
	CONSTRAINT "store_expenses_amount_ck" CHECK ("store_expenses"."amount" > 0),
	CONSTRAINT "store_expenses_reference_month_ck" CHECK ("store_expenses"."reference_month" = date_trunc('month', "store_expenses"."reference_month")::date),
	CONSTRAINT "store_expenses_description_ck" CHECK (length("store_expenses"."description") between 1 and 160)
);
--> statement-breakpoint
ALTER TABLE "store_expenses" ADD CONSTRAINT "store_expenses_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_expenses" ADD CONSTRAINT "store_expenses_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_expenses_store_month_idx" ON "store_expenses" USING btree ("store_id","reference_month");--> statement-breakpoint
-- Separação por loja (RLS), na mesma migração da tabela: ver CLAUDE.md.
ALTER TABLE "store_expenses" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "store_expenses_tenant" ON "store_expenses"
  USING ("store_id" = app_current_store_id())
  WITH CHECK ("store_id" = app_current_store_id());
