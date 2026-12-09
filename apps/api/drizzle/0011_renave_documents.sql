CREATE TYPE "public"."entry_check_kind" AS ENUM('prior_identification', 'inspection');--> statement-breakpoint
CREATE TYPE "public"."seller_signature_kind" AS ENUM('electronic', 'notarized');--> statement-breakpoint
ALTER TABLE "acquisitions" ADD COLUMN "crv_number" text;--> statement-breakpoint
ALTER TABLE "acquisitions" ADD COLUMN "crv_security_code" text;--> statement-breakpoint
ALTER TABLE "acquisitions" ADD COLUMN "seller_signature_kind" "seller_signature_kind";--> statement-breakpoint
ALTER TABLE "acquisitions" ADD COLUMN "seller_signed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "acquisitions" ADD COLUMN "entry_check_kind" "entry_check_kind";--> statement-breakpoint
ALTER TABLE "acquisitions" ADD COLUMN "entry_check_reference" text;--> statement-breakpoint
ALTER TABLE "acquisitions" ADD COLUMN "entry_check_on" date;--> statement-breakpoint
ALTER TABLE "acquisitions" ADD CONSTRAINT "acquisitions_crv_number_ck" CHECK ("acquisitions"."crv_number" ~ '^[0-9]{1,20}$');--> statement-breakpoint
ALTER TABLE "acquisitions" ADD CONSTRAINT "acquisitions_crv_security_code_ck" CHECK ("acquisitions"."crv_security_code" ~ '^[0-9]{1,20}$');--> statement-breakpoint
ALTER TABLE "acquisitions" ADD CONSTRAINT "acquisitions_seller_signature_ck" CHECK (("acquisitions"."seller_signature_kind" is null) = ("acquisitions"."seller_signed_at" is null));--> statement-breakpoint
ALTER TABLE "acquisitions" ADD CONSTRAINT "acquisitions_entry_check_ck" CHECK ("acquisitions"."entry_check_kind" is not null
        or ("acquisitions"."entry_check_reference" is null and "acquisitions"."entry_check_on" is null));--> statement-breakpoint
ALTER TABLE "acquisitions" ADD CONSTRAINT "acquisitions_entry_check_reference_ck" CHECK (length("acquisitions"."entry_check_reference") <= 60);