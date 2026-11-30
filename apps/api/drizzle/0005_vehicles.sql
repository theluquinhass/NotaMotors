CREATE TYPE "public"."vehicle_category" AS ENUM('car', 'motorcycle');--> statement-breakpoint
CREATE TYPE "public"."vehicle_fuel" AS ENUM('flex', 'gasoline', 'ethanol', 'diesel', 'electric', 'hybrid', 'other');--> statement-breakpoint
CREATE TABLE "vehicles" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"store_id" uuid NOT NULL,
	"category" "vehicle_category" NOT NULL,
	"chassis" char(17) NOT NULL,
	"renavam" char(11),
	"plate" char(7),
	"brand" text NOT NULL,
	"model" text NOT NULL,
	"version" text,
	"manufacture_year" smallint NOT NULL,
	"model_year" smallint NOT NULL,
	"color" text,
	"fuel" "vehicle_fuel",
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vehicles_store_id_uq" UNIQUE("store_id","id"),
	CONSTRAINT "vehicles_store_chassis_uq" UNIQUE("store_id","chassis"),
	CONSTRAINT "vehicles_store_renavam_uq" UNIQUE("store_id","renavam"),
	CONSTRAINT "vehicles_chassis_ck" CHECK ("vehicles"."chassis" ~ '^[A-HJ-NPR-Z0-9]{17}$'),
	CONSTRAINT "vehicles_renavam_ck" CHECK ("vehicles"."renavam" ~ '^[0-9]{11}$'),
	CONSTRAINT "vehicles_plate_ck" CHECK ("vehicles"."plate" ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'),
	CONSTRAINT "vehicles_manufacture_year_ck" CHECK ("vehicles"."manufacture_year" between 1900 and 2100),
	CONSTRAINT "vehicles_model_year_ck" CHECK ("vehicles"."model_year" in ("vehicles"."manufacture_year", "vehicles"."manufacture_year" + 1))
);
--> statement-breakpoint
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vehicles_store_plate_idx" ON "vehicles" USING btree ("store_id","plate");--> statement-breakpoint
CREATE INDEX "vehicles_store_brand_model_idx" ON "vehicles" USING btree ("store_id","brand","model");--> statement-breakpoint
-- Separação por loja (RLS), na mesma migração da tabela: ver CLAUDE.md.
ALTER TABLE "vehicles" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "vehicles_tenant" ON "vehicles"
  USING ("store_id" = app_current_store_id())
  WITH CHECK ("store_id" = app_current_store_id());
