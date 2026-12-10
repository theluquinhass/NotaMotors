ALTER TABLE "invoice_issuances" DROP CONSTRAINT "invoice_issuances_authorized_ck";--> statement-breakpoint
ALTER TABLE "invoice_issuances" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invoice_issuances" ADD COLUMN "cancel_reason" text;--> statement-breakpoint
ALTER TABLE "invoice_issuances" ADD COLUMN "cancel_sefaz_code" text;--> statement-breakpoint
ALTER TABLE "invoice_issuances" ADD COLUMN "cancel_sefaz_message" text;--> statement-breakpoint
ALTER TABLE "invoice_issuances" ADD CONSTRAINT "invoice_issuances_cancelled_ck" CHECK (("invoice_issuances"."status" = 'cancelled') = ("invoice_issuances"."cancelled_at" is not null and "invoice_issuances"."cancel_reason" is not null));--> statement-breakpoint
ALTER TABLE "invoice_issuances" ADD CONSTRAINT "invoice_issuances_authorized_ck" CHECK (("invoice_issuances"."status" in ('authorized', 'cancelled')) = ("invoice_issuances"."access_key" is not null and "invoice_issuances"."authorized_at" is not null));