-- Avis des utilisateurs : note de 1 à 5 avec commentaire facultatif, état de l'encart de l'accueil
-- (refus, masquage, e-mail du lendemain) et jetons à usage unique des liens de l'e-mail. Le compte
-- gagne sa langue, son fuseau horaire (pour envoyer l'e-mail le matin, heure locale) et la date de
-- son opposition aux e-mails que Pengou envoie de lui-même (demandes d'avis aujourd'hui, tout message
-- non transactionnel demain ; les messages liés au compte ne la lisent pas). Aucun droit pour
-- app_role : ces tables ne sont lues et écrites que par la connexion privilégiée.
ALTER TABLE "user" ADD COLUMN "lang" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "time_zone" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "emails_opt_out_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_lang_check" CHECK ("lang" IN ('fr','en','es'));--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_time_zone_check" CHECK (char_length("time_zone") <= 64);--> statement-breakpoint
CREATE TABLE "feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"rating" integer NOT NULL,
	"comment" text,
	"lang" text NOT NULL,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "feedback_rating_check" CHECK ("rating" BETWEEN 1 AND 5),
	CONSTRAINT "feedback_comment_check" CHECK (char_length("comment") <= 2000),
	CONSTRAINT "feedback_lang_check" CHECK ("lang" IN ('fr','en','es')),
	CONSTRAINT "feedback_source_check" CHECK ("source" IN ('prompt','link','email'))
);--> statement-breakpoint
CREATE TABLE "feedback_prompt" (
	"user_id" text PRIMARY KEY NOT NULL,
	"dismiss_count" integer DEFAULT 0 NOT NULL,
	"hidden_until" timestamp with time zone,
	"last_dismissed_at" timestamp with time zone,
	"email_sent_at" timestamp with time zone
);--> statement-breakpoint
CREATE TABLE "feedback_email_token" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone
);--> statement-breakpoint
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback_prompt" ADD CONSTRAINT "feedback_prompt_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback_email_token" ADD CONSTRAINT "feedback_email_token_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "feedback_user_created_idx" ON "feedback" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "feedback_email_token_user_idx" ON "feedback_email_token" USING btree ("user_id");--> statement-breakpoint
-- Parties d'un hôte par statut et date de fin, tous espaces confondus : l'éligibilité de l'encart
-- (à chaque chargement de l'accueil) et les candidats de l'e-mail du lendemain (chaque heure)
-- parcourent game_session par host_id, qui n'avait pas d'index.
CREATE INDEX "game_session_host_status_ended_idx" ON "game_session" USING btree ("host_id","status","ended_at");--> statement-breakpoint
-- Pas de rattrapage : un compte qui a déjà deux parties qui comptent (terminée, avec au moins un
-- joueur) au moment du déploiement ne doit pas recevoir l'e-mail du lendemain matin, même si sa
-- deuxième partie date de la veille. On le marque comme déjà servi ; il voit quand même l'encart de
-- l'accueil, qui ne lit pas email_sent_at.
INSERT INTO "feedback_prompt" ("user_id", "email_sent_at")
SELECT g."host_id", now()
FROM "game_session" g
WHERE g."status" = 'ended'
  AND EXISTS (SELECT 1 FROM "session_player" p WHERE p."session_id" = g."id")
GROUP BY g."host_id"
HAVING count(*) >= 2;
