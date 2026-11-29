-- Type de question « questions de la salle » et son résultat final (classement des propositions,
-- sans aucun lien joueur ni horodatage).
ALTER TYPE "public"."question_type" ADD VALUE 'qna';--> statement-breakpoint
CREATE TABLE "qna_result" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"received" integer NOT NULL,
	"voters" integer NOT NULL,
	"anonymous" boolean NOT NULL,
	"items" jsonb NOT NULL
);--> statement-breakpoint
ALTER TABLE "qna_result" ADD CONSTRAINT "qna_result_session_id_game_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."game_session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qna_result" ADD CONSTRAINT "qna_result_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qna_result" ADD CONSTRAINT "qna_result_question_id_question_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."question"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qna_result" ADD CONSTRAINT "qna_result_session_tenant_fk" FOREIGN KEY ("session_id","tenant_id") REFERENCES "public"."game_session"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "qna_result_session_question_uidx" ON "qna_result" USING btree ("session_id","question_id");--> statement-breakpoint
CREATE INDEX "qna_result_tenant_idx" ON "qna_result" USING btree ("tenant_id");--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "qna_result" TO app_role;--> statement-breakpoint
ALTER TABLE "qna_result" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "qna_result_tenant_isolation" ON "qna_result" USING (tenant_id = current_setting('app.tenant_id')::uuid) WITH CHECK (tenant_id = current_setting('app.tenant_id')::uuid);
