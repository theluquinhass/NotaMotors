CREATE TABLE "store_invites" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"store_id" uuid NOT NULL,
	"email" text NOT NULL,
	"role" "membership_role" NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"accepted_user_id" uuid,
	"revoked_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_invites_token_hash_uq" UNIQUE("token_hash"),
	CONSTRAINT "store_invites_email_lower_ck" CHECK ("store_invites"."email" = lower("store_invites"."email")),
	CONSTRAINT "store_invites_accepted_ck" CHECK (("store_invites"."accepted_at" is null) = ("store_invites"."accepted_user_id" is null))
);
--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "deactivated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "store_invites" ADD CONSTRAINT "store_invites_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_invites" ADD CONSTRAINT "store_invites_accepted_user_id_users_id_fk" FOREIGN KEY ("accepted_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_invites" ADD CONSTRAINT "store_invites_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "store_invites_pending_email_uq" ON "store_invites" USING btree ("store_id","email") WHERE "store_invites"."accepted_at" is null and "store_invites"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "store_invites_store_idx" ON "store_invites" USING btree ("store_id","created_at");--> statement-breakpoint
-- Separação por loja (RLS), na mesma migração da tabela: ver CLAUDE.md.
ALTER TABLE "store_invites" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "store_invites_tenant" ON "store_invites"
  USING ("store_id" = app_current_store_id())
  WITH CHECK ("store_id" = app_current_store_id());
--> statement-breakpoint
-- Quem abre o link do convite ainda não tem loja no contexto, então o RLS esconderia o
-- convite. Esta função (dona: notamotors, que não passa pelo RLS) devolve um convite só a
-- partir do hash exato do token: ter o link é a permissão. Sem o token, nada aparece.
CREATE FUNCTION app_invite_by_token(p_token_hash text)
  RETURNS TABLE (
    id uuid,
    store_id uuid,
    store_name text,
    email text,
    role membership_role,
    expired boolean,
    accepted_at timestamptz,
    revoked_at timestamptz
  )
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT i.id, i.store_id, s.name, i.email, i.role, i.expires_at <= now(),
           i.accepted_at, i.revoked_at
    FROM store_invites i
    JOIN stores s ON s.id = i.store_id
    WHERE i.token_hash = p_token_hash
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_invite_by_token(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_invite_by_token(text) TO notamotors_app;
