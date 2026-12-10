-- Código de segurança do CRV passa a ser guardado criptografado (SecretBox, AES-256-GCM).
-- Aprovado em 09/12/2026: sem produção ainda, os códigos em texto (só dados fictícios do
-- banco local) são descartados em vez de migrados; quem tinha preenchido digita de novo.
ALTER TABLE "acquisitions" DROP CONSTRAINT "acquisitions_crv_security_code_ck";--> statement-breakpoint
ALTER TABLE "acquisitions" DROP COLUMN "crv_security_code";--> statement-breakpoint
ALTER TABLE "acquisitions" ADD COLUMN "crv_security_code_encrypted" bytea;
