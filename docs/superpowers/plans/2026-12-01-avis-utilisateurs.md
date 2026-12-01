# Avis des utilisateurs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Recueillir une note de 1 à 5 et un commentaire facultatif des hôtes, depuis l'accueil après deux vraies parties, par un lien permanent et par un e-mail unique le lendemain matin, puis notifier l'exploitant et permettre l'export CSV.

**Architecture:** Trois tables hors RLS (`feedback`, `feedback_prompt`, `feedback_email_token`) et trois colonnes sur `user` (`lang`, `time_zone`, `emails_opt_out_at`), lues et écrites par la connexion privilégiée dans `packages/db/src/repos/feedback.ts`. Le serveur expose des routes réservées à la session, des routes publiques à jeton pour l'e-mail et la désinscription RFC 8058, et ajoute à la tâche horaire l'envoi du matin. Le web ajoute l'encart et le lien de l'accueil, deux pages publiques et la synchronisation de la langue et du fuseau.

**Tech Stack:** TypeScript, Fastify, Better Auth, Drizzle et PostgreSQL, nodemailer et Brevo, React, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-30-avis-utilisateurs-design.md`

## Global Constraints

- Branche `feat/avis-utilisateurs`, déjà créée depuis `origin/main` et portant la spec. Le premier commit ajoute ce plan et passe le statut de la spec à « approuvée ».
- Valeurs fixées : deux parties qui comptent ; encart masqué tant que la dernière partie terminée date de moins d'une heure ; masquage de 14 jours par refus ; plus d'encart automatique dès 2 refus ou dès un avis ; 5 avis au plus par utilisateur et par 24 heures, toutes voies confondues ; commentaire de 2 000 caractères au plus (comptés en points de code, comme `char_length` en base) ; jeton d'e-mail de 32 octets aléatoires, haché en SHA-256, valable 30 jours, à usage unique ; envoi du matin entre 9 h et 12 h (heure locale, borne haute exclue) le lendemain de la deuxième partie ; repli `fr` et `Europe/Paris`.
- Une partie compte si `game_session.host_id` est l'utilisateur, `status = 'ended'` et au moins une ligne `session_player`, tous espaces confondus.
- Toutes les nouvelles routes sont déclarées à `null` dans `apps/server/src/testing/route-inventory.fixture.ts`, sans `config.scopes`, hors OpenAPI. `API_VERSION` et `apps/server/src/openapi/contract.json` ne changent pas.
- Les comptes anonymes (`user.is_anonymous`) ne voient rien, ne reçoivent rien, et le serveur refuse leurs envois (déjà fait par `requireUser` sans `guestAllowed`).
- Les messages d'erreur du serveur sont écrits en français dans le code et traduits dans `apps/server/src/i18n/catalog.ts` (`en` et `es`) ; `catalog.test.ts` doit rester vert.
- Aucun journal ne contient une adresse e-mail complète, un commentaire, un jeton ni un nom : passer par `sendAndLog`.
- Textes visibles (web, e-mails) : ni tiret cadratin ni demi-cadratin, guillemets « », apostrophe droite, espace insécable devant `?` `!` `:` dans les textes du web comme le reste du catalogue.
- Vérification avant chaque commit : `pnpm check`, `pnpm typecheck`, puis les tests touchés depuis la racine avec `npx vitest run <chemins>`. Ne jamais lancer `pnpm format` sur tout le dépôt ni la suite complète sans vérifier la mémoire libre.
- Titres de commit `type(portée): description`, portée `avis` sauf mention contraire.

## Review Focus

- Le POST « un clic » d'une messagerie (corps `application/x-www-form-urlencoded` `List-Unsubscribe=One-Click`, sans `Origin` ou avec une origine étrangère) doit désinscrire et répondre 204, pas 415 ni 403 (test en tâche 7).
- Un robot d'analyse de liens qui ouvre `/avis/:jeton?note=1` ou appelle `GET /api/feedback/email/:jeton` n'enregistre aucun avis (tests en tâches 7 et 12).
- Deux soumissions simultanées du même jeton, ou deux passages simultanés de la tâche du matin, produisent un seul avis et un seul e-mail (tests en tâches 7 et 8).
- Un hôte à Tokyo, à Los Angeles, un jour de changement d'heure, ou avec un fuseau enregistré devenu invalide reçoit l'e-mail le bon matin, ou à défaut à l'heure de Paris, jamais la nuit (test en tâche 8).
- Un commentaire de 2 000 émojis, contenant du HTML ou commençant par `=` est accepté ou refusé de façon cohérente avec la base, échappé dans la notification et neutralisé dans le CSV (tests en tâches 5, 6 et 9).

---

### Task 1: Fuseau valide et variable `FEEDBACK_EMAIL`

**Files:**
- Create: `packages/shared/src/time-zone.ts`, `packages/shared/src/time-zone.test.ts`
- Modify: `packages/shared/src/index.ts`, `packages/shared/src/config.ts`, `packages/shared/src/config.test.ts`, `docker-compose.prod.yml`, `.env.example`, `docs/superpowers/specs/2026-11-30-avis-utilisateurs-design.md` (ligne de statut)

**Interfaces:**
- Produces: `isTimeZone(value: unknown): value is string` exporté par `@splootlabs/shared` ; `AppConfig.feedbackEmail: string | null`.

- [ ] **Step 1: Commit du plan.** Passer la ligne de statut de la spec à « Statut : approuvée le 1er décembre 2026. Plan d'implémentation : `docs/superpowers/plans/2026-12-01-avis-utilisateurs.md`. », puis `git add` de la spec et du plan, commit `docs(avis): plan d'implémentation des avis des utilisateurs`.

- [ ] **Step 2: Write the failing tests**

```ts
// time-zone.test.ts
it('accepte un identifiant IANA', () => {
  expect(isTimeZone('Europe/Paris')).toBe(true)
  expect(isTimeZone('America/Los_Angeles')).toBe(true)
  expect(isTimeZone('UTC')).toBe(true)
})
it('refuse le reste', () => {
  for (const v of ['', 'Mars/Olympus', 'x'.repeat(65), 42, null, undefined]) expect(isTimeZone(v)).toBe(false)
})
// config.test.ts
it('FEEDBACK_EMAIL : absente ou vide donne null', () => {
  expect(loadConfig(base).feedbackEmail).toBeNull()
  expect(loadConfig({ ...base, FEEDBACK_EMAIL: '' }).feedbackEmail).toBeNull()
})
it('FEEDBACK_EMAIL : adresse valide conservée, invalide refusée au démarrage en nommant la variable', () => {
  expect(loadConfig({ ...base, FEEDBACK_EMAIL: 'avis@pengou.fr' }).feedbackEmail).toBe('avis@pengou.fr')
  expect(() => loadConfig({ ...base, FEEDBACK_EMAIL: 'pas-une-adresse' })).toThrow(/FEEDBACK_EMAIL/)
})
```

(`base` : reprendre l'objet d'environnement minimal déjà utilisé dans `config.test.ts`.)

- [ ] **Step 3: Run to verify failure.** `npx vitest run packages/shared/src/time-zone.test.ts packages/shared/src/config.test.ts`, attendu : échec (module absent, propriété absente).

- [ ] **Step 4: Implement.** `isTimeZone` : chaîne de 1 à 64 caractères que `new Intl.DateTimeFormat('en', { timeZone })` accepte sans lever. `FEEDBACK_EMAIL` dans `EnvSchema` avec `emptyAsUndefined` et une validation d'adresse e-mail de zod dont le message nomme la variable ; `feedbackEmail: parsed.FEEDBACK_EMAIL ?? null`. Ajouter `FEEDBACK_EMAIL: ${FEEDBACK_EMAIL:-}` au service de l'application dans `docker-compose.prod.yml` (à côté de `MAIL_REPLY_TO`) et une ligne commentée `# FEEDBACK_EMAIL=avis@pengou.fr` avec une phrase d'explication dans `.env.example`, section e-mail.

- [ ] **Step 5: Run to verify pass.** Même commande, attendu : PASS.

- [ ] **Step 6: Commit** `feat(avis): fuseau valide et adresse FEEDBACK_EMAIL`.

---

### Task 2: Tables des avis et requêtes de l'accueil

**Files:**
- Create: `packages/db/drizzle/0031_feedback.sql`, `packages/db/src/repos/feedback.ts`, `packages/db/src/repos/feedback.test.ts`
- Modify: `packages/db/drizzle/meta/_journal.json`, `packages/db/src/auth-schema.ts`, `packages/db/src/schema.ts`, `packages/db/src/index.ts`

**Interfaces:**
- Produces (exportés par `@splootlabs/db`) :
  - `FEEDBACK_SOURCES = ['prompt', 'link', 'email'] as const`, `type FeedbackSource`
  - `FEEDBACK_COMMENT_MAX = 2000`, `FEEDBACK_MAX_PER_DAY = 5`
  - `type FeedbackWithAuthor = { id: string; rating: number; comment: string | null; lang: Lang; source: FeedbackSource; createdAt: Date; authorName: string; authorEmail: string }`
  - `type FeedbackReportRow = Omit<FeedbackWithAuthor, 'id'>`
  - `feedbackPromptDue(db: Db, userId: string, now: Date): Promise<boolean>`
  - `dismissFeedbackPrompt(db: Db, userId: string, now: Date): Promise<void>`
  - `insertFeedback(db: Db | FeedbackTx, input: { userId: string; rating: number; comment: string | null; lang: Lang; source: FeedbackSource; createdAt?: Date }): Promise<FeedbackWithAuthor>` (`FeedbackTx` : le type de transaction de Drizzle, `Parameters<Parameters<Db['transaction']>[0]>[0]`)
  - `countFeedbackSince(db: Db, userId: string, since: Date): Promise<number>`
  - `listFeedbackReport(db: Db): Promise<FeedbackReportRow[]>` (du plus récent au plus ancien)
  - `setUserPreferences(db: Db, userId: string, prefs: { lang?: Lang; timeZone?: string }): Promise<void>`
  - schéma : `schema.feedback`, `schema.feedbackPrompt`, `schema.feedbackEmailToken` ; `user.lang`, `user.timeZone`, `user.emailsOptOutAt`

- [ ] **Step 1: Write the migration.** `0031_feedback.sql`, écrite à la main comme `0027_demo_daily.sql`, avec un commentaire d'en-tête en français :
  - `user` : `lang text` avec `CHECK (lang IN ('fr','en','es'))`, `time_zone text` avec `CHECK (char_length(time_zone) <= 64)`, `emails_opt_out_at timestamptz`.
  - `feedback` : `id uuid PK default gen_random_uuid()`, `user_id text NOT NULL` FK `user(id) ON DELETE CASCADE`, `rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5)`, `comment text CHECK (char_length(comment) <= 2000)`, `lang text NOT NULL CHECK (lang IN ('fr','en','es'))`, `source text NOT NULL CHECK (source IN ('prompt','link','email'))`, `created_at timestamptz NOT NULL default now()`, index `(user_id, created_at)`.
  - `feedback_prompt` : `user_id text PK` FK cascade, `dismiss_count integer NOT NULL default 0`, `hidden_until timestamptz`, `last_dismissed_at timestamptz`, `email_sent_at timestamptz`.
  - `feedback_email_token` : `token_hash text PK`, `user_id text NOT NULL` FK cascade, `expires_at timestamptz NOT NULL`, `used_at timestamptz`, index `(user_id)`.
  - Pas de rattrapage (spec, « E-mail du lendemain matin ») : la migration insère dans `feedback_prompt` une ligne `email_sent_at = now()` pour chaque compte qui a déjà deux parties qui comptent, avec un commentaire qui l'explique. Ces comptes voient l'encart (il ne lit pas `email_sent_at`) mais ne reçoivent jamais l'e-mail, même si leur deuxième partie date de la veille du déploiement.
  - Aucun `GRANT` ni RLS (connexion privilégiée seulement). Entrée 31 dans `_journal.json`, tag `0031_feedback`, `when` supérieur à celui de `0030_qna`. Déclarer les tables dans `schema.ts` (commentaire « Hors RLS et sans droit pour app_role » comme `demoDaily`) et les colonnes dans `auth-schema.ts` (`lang`, `timeZone`, `emailsOptOutAt`).

- [ ] **Step 2: Write the failing tests** dans `feedback.test.ts`, sur le modèle de `demo.test.ts` (aides `account`, `quizOf`, et une aide `game(owner, quizId, { status, endedAt, players })` qui insère la partie et `players` lignes `session_player`) :

```ts
describe('feedbackPromptDue', () => {
  it('faux sans partie, avec une seule partie, ou avec deux dont une sans joueur')
  it('vrai avec deux parties terminées avec joueurs, la dernière il y a plus d'une heure', async () => {
    // fin à now - 3 h et now - 2 h → true
  })
  it('faux si la dernière partie terminée date de moins d'une heure (retour du podium)', async () => {
    // deux parties qui comptent, puis une troisième « ended » à now - 30 min, même sans joueur → false
  })
  it('les parties abandoned ne comptent pas')
  it('compte les parties de tous les espaces de l'utilisateur')
  it('faux pour un compte anonyme')
  it('faux dès qu'un avis existe, quelle que soit son origine')
})
describe('dismissFeedbackPrompt', () => {
  it('masque 14 jours puis l'encart revient', async () => {
    // dismiss à t ; due(t + 13 j) false ; due(t + 14 j + 1 s) true
  })
  it('au deuxième refus, plus jamais', async () => {
    // deux dismiss ; due(t + 60 j) false
  })
})
describe('insertFeedback', () => {
  it('rend l'avis avec le nom et l'adresse de l'auteur')
  it('la base refuse une note hors 1..5 et un commentaire de 2 001 caractères')
  it('accepte 2 000 émojis (char_length compte les points de code)')
  it('suppression du compte : avis, état et jetons partent en cascade')
})
it('countFeedbackSince ne compte que la fenêtre demandée et cet utilisateur')
it('listFeedbackReport : du plus récent au plus ancien, avec auteur')
it('setUserPreferences : écrit lang et time_zone, ignore les champs absents')
```

- [ ] **Step 3: Run to verify failure.** `npx vitest run packages/db/src/repos/feedback.test.ts`, attendu : échec à l'import.

- [ ] **Step 4: Implement `packages/db/src/repos/feedback.ts`.** Constantes internes `PROMPT_DELAY_MS = 3_600_000`, `DISMISS_HIDE_MS = 14 * 86_400_000`, `MAX_DISMISSALS = 2`. `feedbackPromptDue` : utilisateur non anonyme ; au moins deux parties qui comptent ; `max(ended_at)` des parties `ended` de l'hôte antérieur ou égal à `now - 1 h` ; aucune ligne `feedback` ; `feedback_prompt` absent ou `dismiss_count < 2` et `hidden_until` nul ou passé. `dismissFeedbackPrompt` : `INSERT … ON CONFLICT (user_id) DO UPDATE` qui incrémente `dismiss_count` et pose `hidden_until = now + 14 j` et `last_dismissed_at = now`. `insertFeedback` insère puis lit l'auteur dans la même requête ou une jointure. Exporter le tout depuis `index.ts`.

- [ ] **Step 5: Run to verify pass.** Même commande, puis `npx vitest run packages/db/src/migrate.test.ts`, attendu : PASS.

- [ ] **Step 6: Commit** `feat(avis): tables des avis et éligibilité de l'encart`.

---

### Task 3: Requêtes de l'e-mail du lendemain et désinscription

**Files:**
- Modify: `packages/db/src/repos/feedback.ts`, `packages/db/src/repos/feedback.test.ts`, `packages/db/src/index.ts`

**Interfaces:**
- Consumes: tables et `insertFeedback` de la tâche 2.
- Produces :
  - `type MorningCandidate = { userId: string; email: string; name: string; lang: Lang | null; timeZone: string | null; secondEndedAt: Date }`
  - `listMorningCandidates(db: Db, now: Date): Promise<MorningCandidate[]>`
  - `reserveFeedbackEmail(db: Db, userId: string, now: Date): Promise<boolean>`
  - `createFeedbackEmailToken(db: Db, input: { tokenHash: string; userId: string; expiresAt: Date }): Promise<void>`
  - `type FeedbackTokenState = 'valid' | 'used' | 'expired'`
  - `getFeedbackEmailTokenState(db: Db, tokenHash: string, now: Date): Promise<FeedbackTokenState | null>` (`null` : inconnu)
  - `redeemFeedbackEmailToken(db: Db, tokenHash: string, now: Date, input: { rating: number; comment: string | null }): Promise<{ ok: true; feedback: FeedbackWithAuthor } | { ok: false; reason: 'unknown' | 'used' | 'expired' }>`
  - `optOutEmails(db: Db, userId: string, now: Date): Promise<void>`

- [ ] **Step 1: Write the failing tests**

```ts
describe('listMorningCandidates', () => {
  it('rend le compte dont la deuxième partie qui compte s'est terminée dans les 48 dernières heures, avec secondEndedAt')
  it('secondEndedAt est la fin de la deuxième partie, pas de la troisième')
  it('exclut : adresse non vérifiée, compte anonyme, désinscrit, avis déjà donné, refus déjà enregistré, e-mail déjà envoyé')
  it('exclut une deuxième partie terminée il y a plus de 48 heures')
})
describe('reserveFeedbackEmail', () => {
  it('vrai une fois, faux ensuite')
  it('deux réservations simultanées : une seule réussit', async () => {
    const results = await Promise.all([reserveFeedbackEmail(db, id, now), reserveFeedbackEmail(db, id, now)])
    expect(results.filter(Boolean)).toHaveLength(1)
  })
  it('faux si un refus a été enregistré entre-temps')
})
describe('jetons d'e-mail', () => {
  it('état valid, puis used après rachat, expired après expires_at, null si inconnu')
  it('le rachat enregistre l'avis en origine email, dans la langue du compte, fr si elle est nulle')
  it('deux rachats simultanés : un seul ok, l'autre reason used', async () => {
    const [a, b] = await Promise.all([redeem(), redeem()])
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1)
  })
  it('jeton expiré : reason expired et aucun avis')
})
it('optOutEmails pose emails_opt_out_at une fois et ne le change plus')
```

- [ ] **Step 2: Run to verify failure.** `npx vitest run packages/db/src/repos/feedback.test.ts`, attendu : échec sur les nouvelles fonctions.

- [ ] **Step 3: Implement.** `listMorningCandidates` repose sur cette requête (la fenêtre de 48 heures couvre « la veille » dans tout fuseau ; le filtre fin est fait côté serveur, tâche 8) :

```sql
WITH counted AS (
  SELECT gs.host_id, gs.ended_at,
         row_number() OVER (PARTITION BY gs.host_id ORDER BY gs.ended_at, gs.id) AS rn
  FROM game_session gs
  WHERE gs.status = 'ended' AND gs.ended_at IS NOT NULL
    AND EXISTS (SELECT 1 FROM session_player sp WHERE sp.session_id = gs.id)
)
SELECT u.id, u.email, u.name, u.lang, u.time_zone, c.ended_at AS second_ended_at
FROM counted c
JOIN "user" u ON u.id = c.host_id
LEFT JOIN feedback_prompt fp ON fp.user_id = u.id
WHERE c.rn = 2 AND c.ended_at > $now - interval '48 hours'
  AND u.is_anonymous = false AND u.email_verified = true AND u.emails_opt_out_at IS NULL
  AND (fp.user_id IS NULL OR (fp.dismiss_count = 0 AND fp.email_sent_at IS NULL))
  AND NOT EXISTS (SELECT 1 FROM feedback f WHERE f.user_id = u.id)
```

  `reserveFeedbackEmail` : `INSERT INTO feedback_prompt (user_id, email_sent_at) VALUES (…) ON CONFLICT (user_id) DO UPDATE SET email_sent_at = excluded.email_sent_at WHERE feedback_prompt.email_sent_at IS NULL AND feedback_prompt.dismiss_count = 0 RETURNING user_id`, vrai si une ligne revient. `redeemFeedbackEmailToken` : transaction ; `UPDATE feedback_email_token SET used_at = now WHERE token_hash = … AND used_at IS NULL AND expires_at > now RETURNING user_id` ; sans ligne, relire l'état pour la raison ; sinon lire `user.lang` et appeler `insertFeedback(tx, …, source: 'email')`. `optOutEmails` : `SET emails_opt_out_at = coalesce(emails_opt_out_at, now)`.

- [ ] **Step 4: Run to verify pass.** Même commande, attendu : PASS.

- [ ] **Step 5: Commit** `feat(avis): candidats de l'e-mail du lendemain, jetons et désinscription en base`.

---

### Task 4: Langue et fuseau de l'utilisateur côté serveur

**Files:**
- Create: `packages/auth/src/user-preferences.ts`, `packages/auth/src/user-preferences.test.ts`, `apps/server/src/routes/preferences.ts`, `apps/server/src/user-preferences-e2e.test.ts`
- Modify: `packages/auth/src/auth.ts`, `packages/auth/src/index.ts`, `apps/server/src/editor.ts`, `apps/server/src/testing/route-inventory.fixture.ts`

**Interfaces:**
- Consumes: `isTimeZone` (tâche 1), `setUserPreferences` (tâche 2).
- Produces :
  - corps de `POST /api/auth/sign-up/email` : champs facultatifs `interfaceLang` et `browserTimeZone` (les noms `lang` et `timeZone` sont réservés aux champs `input: false`, que Better Auth refuse dans le corps)
  - `applyUserPreferences<U extends Record<string, unknown>>(user: U, ctx: HookContext): U & { lang: Lang | null; timeZone: string | null }`
  - `session.user.lang: Lang | null` et `session.user.timeZone: string | null`, donc renvoyés par `GET /api/me`
  - `PATCH /api/me/preferences`, corps `{ lang?: unknown; timeZone?: unknown }`, réponse 204
  - `registerPreferencesRoutes(app: FastifyInstance, deps: { systemDb: Db }): void`

- [ ] **Step 1: Write the failing tests**

```ts
// user-preferences.test.ts
it('lit interfaceLang et browserTimeZone sur /sign-up/email', () => {
  const out = applyUserPreferences({ email: 'a@b.c' }, { path: '/sign-up/email', body: { interfaceLang: 'es', browserTimeZone: 'America/Bogota' } })
  expect(out).toMatchObject({ lang: 'es', timeZone: 'America/Bogota' })
})
it('ignore sans erreur une langue ou un fuseau invalides, et tout autre chemin', () => {
  expect(applyUserPreferences({}, { path: '/sign-up/email', body: { interfaceLang: 'de', browserTimeZone: 'Nulle/Part' } })).toMatchObject({ lang: null, timeZone: null })
  expect(applyUserPreferences({}, { path: '/sign-in/social', body: { interfaceLang: 'en' } })).toMatchObject({ lang: null })
})
// user-preferences-e2e.test.ts (buildTestApp)
it('inscription avec interfaceLang et browserTimeZone : GET /api/me les renvoie')
it('inscription sans ces champs : lang et timeZone null, inscription réussie')
it('PATCH /api/me/preferences met à jour, ignore une valeur invalide sans erreur (204)')
it('PATCH /api/me/preferences : 401 sans session, 403 pour un compte anonyme')
it('emails_opt_out_at ne figure pas dans GET /api/me')
```

- [ ] **Step 2: Run to verify failure.** `npx vitest run packages/auth/src/user-preferences.test.ts apps/server/src/user-preferences-e2e.test.ts`, attendu : échec.

- [ ] **Step 3: Implement.** Dans `auth.ts`, `additionalFields` gagne `lang: { type: 'string', required: false, input: false }`, `timeZone: { type: 'string', required: false, input: false }`, `emailsOptOutAt: { type: 'date', required: false, input: false, returned: false }` ; le hook `before` enchaîne `applyUserPreferences(applySignupSource(data, context), context)`. Route `PATCH /api/me/preferences` avec `preHandler: requireUser`, sans `config.scopes` : garde `isLang` et `isTimeZone`, appelle `setUserPreferences` avec les seuls champs valides, répond 204 dans tous les cas. Enregistrer dans `registerEditor` et ajouter `'PATCH /api/me/preferences': null` à l'inventaire.

- [ ] **Step 4: Run to verify pass.** Même commande plus `npx vitest run apps/server/src/route-inventory.test.ts apps/server/src/signup-source-e2e.test.ts`, attendu : PASS.

- [ ] **Step 5: Commit** `feat(avis): langue et fuseau de l'utilisateur enregistrés en base`.

---

### Task 5: En-têtes d'e-mail et gabarits des avis

**Files:**
- Create: `packages/mail/src/templates/feedback-request.ts`, `packages/mail/src/templates/feedback-notification.ts`
- Modify: `packages/mail/src/mailer.ts`, `packages/mail/src/smtp.ts`, `packages/mail/src/brevo.ts`, `packages/mail/src/templates/layout.ts`, `packages/mail/src/index.ts`, `packages/mail/src/smtp.test.ts`, `packages/mail/src/brevo.test.ts`, `packages/mail/src/templates/templates.test.ts`

**Interfaces:**
- Produces :
  - `MailKind` gagne `'feedback-request' | 'feedback'` ; `OutgoingMail.headers?: Record<string, string>`
  - `LayoutInput.buttonLabel?` et `url?` (les deux ou aucun ; sans eux, ni bouton ni lien de secours), `LayoutInput.unsubscribe?: { label: string; url: string }` rendu dans le pied ; `renderText` accepte `url?` et `unsubscribe?`
  - `feedbackRequestMail(d: { baseUrl: string; name: string; starUrls: readonly [string, string, string, string, string]; unsubscribeUrl: string; lang?: Lang }): RenderedMail`
  - `feedbackNotificationMail(d: { baseUrl: string; rating: number; comment: string | null; lang: Lang; source: 'prompt' | 'link' | 'email'; createdAt: Date; authorName: string; authorEmail: string }): RenderedMail`

- [ ] **Step 1: Write the failing tests**

```ts
// smtp.test.ts
it('transmet les en-têtes', async () => { /* sendMail reçoit headers: { 'List-Unsubscribe': '<https://…>' } */ })
// brevo.test.ts
it('transmet les en-têtes dans le corps', async () => { /* JSON.parse(body).headers égal aux en-têtes */ })
it('sans en-têtes, le corps reste identique à aujourd'hui (pas de clé headers)')
// templates.test.ts
describe('feedbackRequestMail', () => {
  it('cinq liens d'étoiles en HTML et cinq adresses dans le texte, dans l'ordre 1 à 5')
  it('lien de désinscription dans le pied, en HTML et en texte')
  it('objet en fr, en et es ; fr : « Deux parties sur Pengou, qu'en avez-vous pensé ? »')
  it('échappe le nom (« <b>Camille</b> » n'apparaît pas brut)')
  it('refuse une adresse d'étoile hors de baseUrl (assertUrlUnderBase)')
  it('les gabarits existants gardent leur bouton (non-régression de renderLayout)')
})
describe('feedbackNotificationMail', () => {
  it('objet « Nouvel avis Pengou : 4/5 »')
  it('corps : note, commentaire échappé, langue, origine, date, nom et adresse')
  it('commentaire absent : mention « Aucun commentaire »')
})
```

- [ ] **Step 2: Run to verify failure.** `npx vitest run packages/mail/src`, attendu : échec sur les nouveaux tests.

- [ ] **Step 3: Implement.** SMTP : `headers` passé à `sendMail` s'il est présent. Brevo : clé `headers` ajoutée au corps seulement si présente. Gabarit de demande : textes fr, en, es repris de la spec (salutation par le nom, deux phrases, « Quelle note lui donnez-vous ? », cinq étoiles `★1` à `★5` en cellules de tableau cliquables, libellé de pied « Ne plus recevoir ces messages » et ses traductions). Notification : français seul, sans bouton, sur la mise en page commune. Exporter les deux fonctions depuis `index.ts`.

- [ ] **Step 4: Run to verify pass.** Même commande, attendu : PASS.

- [ ] **Step 5: Commit** `feat(avis): en-têtes d'e-mail et gabarits de demande et de notification`.

---

### Task 6: Routes connectées des avis et notification de l'exploitant

**Files:**
- Create: `apps/server/src/feedback-input.ts`, `apps/server/src/feedback-input.test.ts`, `apps/server/src/feedback-notify.ts`, `apps/server/src/routes/feedback.ts`, `apps/server/src/feedback-e2e.test.ts`
- Modify: `apps/server/src/editor.ts`, `apps/server/src/i18n/catalog.ts`, `apps/server/src/testing/route-inventory.fixture.ts`

**Interfaces:**
- Consumes: `feedbackPromptDue`, `dismissFeedbackPrompt`, `insertFeedback`, `countFeedbackSince`, `FEEDBACK_MAX_PER_DAY`, `FEEDBACK_COMMENT_MAX` (tâche 2) ; `feedbackNotificationMail`, `sendAndLog` (tâche 5) ; `config.feedbackEmail` (tâche 1).
- Produces :
  - `parseFeedbackInput(body: unknown, opts: { withLangAndSource: boolean }): { ok: true; value: { rating: number; comment: string | null; lang?: Lang; source?: 'prompt' | 'link' } } | { ok: false; error: string }`
  - `type FeedbackNotifyDeps = { mailer?: Mailer; mailLogger: MailLogger; transport: string; to: string | null; baseUrl: string }`
  - `notifyOperator(deps: FeedbackNotifyDeps, feedback: FeedbackWithAuthor): Promise<void>` (ne lève jamais)
  - `registerFeedbackRoutes(app, deps: { systemDb: Db; config: AppConfig; mailer?: Mailer; mailLogger: MailLogger; now?: () => number }): void`
  - `GET /api/feedback/status` → `{ prompt: boolean }` ; `POST /api/feedback/dismiss` → 204 ; `POST /api/feedback` → 201 `{ ok: true }`

- [ ] **Step 1: Write the failing tests**

```ts
// feedback-input.test.ts
it.each([0, 6, 2.5, '4', null, undefined])('note %s refusée', (rating) => {
  expect(parseFeedbackInput({ rating, lang: 'fr', source: 'prompt' }, { withLangAndSource: true })).toEqual({ ok: false, error: 'Choisissez une note de 1 à 5.' })
})
it('commentaire : bords retirés, vide ou blanc devient null')
it('2 000 émojis acceptés, 2 001 caractères refusés (« Le commentaire dépasse 2 000 caractères. »)')
it('langue hors LANGS ou origine email refusées avec « La demande est invalide. »')
// feedback-e2e.test.ts (buildTestApp avec env FEEDBACK_EMAIL et MemoryMailer, horloge injectée)
it('status : faux pour un nouveau compte, vrai après deux parties qui comptent terminées depuis plus d'une heure')
it('dismiss : status faux, puis vrai 14 jours plus tard ; deux refus, faux pour toujours')
it('POST /api/feedback enregistre (origine prompt ou link), répond 201, puis status faux')
it('notification envoyée à FEEDBACK_EMAIL, kind feedback, objet « Nouvel avis Pengou : 4/5 »')
it('envoi de la notification en échec : 201 quand même et avis en base')
it('sans FEEDBACK_EMAIL : avis enregistré, aucun e-mail')
it('sixième avis en 24 heures : 429, message traduit avec Accept-Language: en')
it('compte anonyme : 403 GUEST_NOT_ALLOWED sur les trois routes')
it('clé d'API : refusée sur les trois routes')
```

- [ ] **Step 2: Run to verify failure.** `npx vitest run apps/server/src/feedback-input.test.ts apps/server/src/feedback-e2e.test.ts`, attendu : échec.

- [ ] **Step 3: Implement.** Les trois routes avec `preHandler: requireUser`, sans `config.scopes`. `POST /api/feedback` : valider, refuser en 429 (« Vous avez déjà envoyé plusieurs avis aujourd'hui. Réessayez demain. ») si `countFeedbackSince(now - 24 h) >= 5`, insérer, `reply.code(201).send({ ok: true })`, puis `void notifyOperator(…)`. `notifyOperator` sort sans rien faire si `to` est nul ou si le mailer est absent ou inactif. Ajouter les trois nouveaux messages au catalogue `en` et `es`, et les trois routes à `null` dans l'inventaire. Enregistrer dans `registerEditor` avec `mailer`, `mailLogger` et `now`.

- [ ] **Step 4: Run to verify pass.** Même commande plus `npx vitest run apps/server/src/i18n apps/server/src/route-inventory.test.ts`, attendu : PASS.

- [ ] **Step 5: Commit** `feat(avis): routes de l'encart et notification de l'exploitant`.

---

### Task 7: Routes publiques de l'e-mail et désinscription

**Files:**
- Create: `apps/server/src/email-tokens.ts`, `apps/server/src/email-tokens.test.ts`, `apps/server/src/routes/feedback-email.ts`, `apps/server/src/feedback-email-e2e.test.ts`
- Modify: `apps/server/src/editor.ts`, `apps/server/src/origin-guard.ts`, `apps/server/src/i18n/catalog.ts`, `apps/server/src/testing/route-inventory.fixture.ts`

**Interfaces:**
- Consumes: `getFeedbackEmailTokenState`, `redeemFeedbackEmailToken`, `optOutEmails` (tâche 3) ; `parseFeedbackInput`, `notifyOperator` (tâche 6).
- Produces :
  - `newFeedbackToken(): { token: string; tokenHash: string }` (32 octets en base64url, empreinte SHA-256 en hexadécimal)
  - `hashFeedbackToken(token: string): string`
  - `unsubscribeToken(secret: string, userId: string): string` au format `<userId en base64url>.<HMAC en base64url>`, clé HMAC = `HMAC-SHA256(secret, 'pengou/emails-unsubscribe/v1')`
  - `verifyUnsubscribeToken(secret: string, token: string): string | null` (comparaison en temps constant)
  - `registerFeedbackEmailRoutes(app, deps: { systemDb: Db; config: AppConfig; mailer?: Mailer; mailLogger: MailLogger; now?: () => number }): void`
  - `GET /api/feedback/email/:token` → 200 `{ state: 'valid' | 'used' | 'expired' }` ou 404 ; `POST /api/feedback/email/:token` → 201, 404, 409 ou 410 ; `POST /api/emails/unsubscribe?token=` → 204 ou 400
  - le secret est `config.authSecret ?? config.sessionSecret`, comme la preuve d'invitation

- [ ] **Step 1: Write the failing tests**

```ts
// email-tokens.test.ts
it('aller-retour du jeton de désinscription ; signature ou identifiant modifiés : null')
it('un autre secret ne vérifie pas le jeton')
it('newFeedbackToken : 43 caractères base64url, empreinte = hashFeedbackToken(token)')
// feedback-email-e2e.test.ts
it('GET ne modifie rien : trois GET, état toujours valid, aucun avis')
it('POST valide : 201, avis origine email dans la langue du compte, notification envoyée')
it('POST deux fois : 409 « Votre avis a déjà été enregistré avec ce lien. »')
it('jeton expiré : GET expired, POST 410 « Ce lien a expiré. »')
it('jeton inconnu : 404 « Ce lien est introuvable. »')
it('deux POST simultanés : un 201 et un 409')
it('aucune réponse ne contient le nom ni l'adresse du compte')
it('désinscription un clic : corps form-urlencoded List-Unsubscribe=One-Click, Origin étrangère, 204 et emails_opt_out_at posé', async () => {
  const res = await app.inject({
    method: 'POST',
    url: `/api/emails/unsubscribe?token=${token}`,
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://mail.example' },
    payload: 'List-Unsubscribe=One-Click',
  })
  expect(res.statusCode).toBe(204)
})
it('désinscription répétée : 204, date inchangée ; jeton invalide : 400 « Lien de désinscription invalide. »')
it('POST depuis la page (sans corps, même origine) : 204')
it('limite par IP : la 21e requête dans la minute répond 429')
```

- [ ] **Step 2: Run to verify failure.** `npx vitest run apps/server/src/email-tokens.test.ts apps/server/src/feedback-email-e2e.test.ts`, attendu : échec.

- [ ] **Step 3: Implement.** Routes sans `requireUser`, chacune avec `config: { rateLimit: { max: 20, timeWindow: '1 minute' } }` (surcharge par route de `@fastify/rate-limit`). Statuts et codes : 404 `FEEDBACK_LINK_UNKNOWN`, 409 `FEEDBACK_LINK_USED`, 410 `FEEDBACK_LINK_EXPIRED`. La désinscription est enregistrée dans un plugin encapsulé (`app.register`) qui ajoute un analyseur `application/x-www-form-urlencoded` ignorant le corps, pour ne pas changer le reste de l'API. Dans `origin-guard.ts`, exempter le seul chemin exact `/api/emails/unsubscribe` (capacité portée par le jeton, sans cookie, idempotent), avec un commentaire qui cite le RFC 8058. Nouveaux messages au catalogue `en` et `es`, routes à `null` dans l'inventaire.

- [ ] **Step 4: Run to verify pass.** Même commande plus `npx vitest run apps/server/src/i18n apps/server/src/route-inventory.test.ts apps/server/src/app.test.ts`, attendu : PASS.

- [ ] **Step 5: Commit** `feat(avis): avis depuis l'e-mail et désinscription en un clic`.

---

### Task 8: Envoi du matin

**Files:**
- Create: `apps/server/src/feedback-morning.ts`, `apps/server/src/feedback-morning.test.ts`, `apps/server/src/feedback-morning-e2e.test.ts`
- Modify: `apps/server/src/index.ts`, `docs/devops.md`

**Interfaces:**
- Consumes: `listMorningCandidates`, `reserveFeedbackEmail`, `createFeedbackEmailToken` (tâche 3) ; `newFeedbackToken`, `unsubscribeToken` (tâche 7) ; `feedbackRequestMail`, `sendAndLog` (tâche 5).
- Produces :
  - `FEEDBACK_DEFAULT_TIME_ZONE = 'Europe/Paris'`, `FEEDBACK_TOKEN_TTL_MS = 30 * 86_400_000`
  - `isMorningAfter(secondEndedAt: Date, now: Date, timeZone: string): boolean`
  - `runMorningFeedback(deps: { systemDb: Db; mailer: Mailer; mailLogger: MailLogger; transport: string; baseUrl: string; secret: string }, now: Date): Promise<number>` (nombre d'e-mails partis)
  - adresses : étoile `${base}/avis/${token}?note=${n}&lang=${lang}` ; page de désinscription `${base}/desinscription/${unsub}?lang=${lang}` ; en-têtes `List-Unsubscribe: <${base}/api/emails/unsubscribe?token=${unsub}>` et `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (`base` = `trimBase(config.authUrl)`)

- [ ] **Step 1: Write the failing tests**

```ts
// feedback-morning.test.ts
const at = (iso: string) => new Date(iso)
it('Paris : fin la veille à 22 h, maintenant 9 h 30 → vrai', () => {
  expect(isMorningAfter(at('2026-12-01T21:00:00Z'), at('2026-12-02T08:30:00Z'), 'Europe/Paris')).toBe(true)
})
it('8 h 59 et 12 h 00 locales → faux')
it('fin le jour même ou l'avant-veille → faux')
it('Tokyo et Los Angeles : la veille et le matin sont ceux du fuseau, pas de Paris')
it('jour de changement d'heure (America/New_York, 2026-11-01) : fenêtre de 9 h à 12 h locale respectée')
it('fuseau invalide : calcul à l'heure de Paris')
// feedback-morning-e2e.test.ts
it('compte éligible : un e-mail feedback-request, en anglais si lang = en, avec les deux en-têtes de désinscription')
it('les liens des étoiles mènent à un jeton valide (GET /api/feedback/email/:token → valid)')
it('deux passages, en série ou simultanés : un seul e-mail')
it('hors fenêtre : rien ; le lendemain après midi : rien, jamais de rattrapage')
it('non vérifié, anonyme, désinscrit, refus ou avis existant : rien')
it('mailer inactif : rien envoyé et rien réservé')
it('envoi en échec : réservation conservée, pas de nouvel essai au passage suivant')
it('sans lang ni time_zone : français, à l'heure de Paris')
```

- [ ] **Step 2: Run to verify failure.** `npx vitest run apps/server/src/feedback-morning.test.ts apps/server/src/feedback-morning-e2e.test.ts`, attendu : échec.

- [ ] **Step 3: Implement.** `isMorningAfter` : fuseau remplacé par `Europe/Paris` s'il n'est pas valide (`isTimeZone`) ; date et heure locales par `Intl.DateTimeFormat('en-CA', { timeZone, year, month, day, hour: 'numeric', hourCycle: 'h23' }).formatToParts` ; vrai si l'heure de `now` est dans `[9, 12)` et si la date locale de `now` est le lendemain calendaire de celle de `secondEndedAt`. `runMorningFeedback` : sortie immédiate si `!mailer.enabled` ; pour chaque candidat retenu par `isMorningAfter`, réserver, créer le jeton (expiration `now + 30 j`), envoyer par `sendAndLog` ; une erreur sur un candidat est journalisée sans arrêter les suivants. Dans `index.ts`, `hourlyPurge` lance aussi `runMorningFeedback(…, new Date())` avec journalisation du nombre envoyé ou de l'erreur, jamais propagée. Dans `docs/devops.md`, section e-mail : `FEEDBACK_EMAIL`, l'e-mail du lendemain, ses conditions et la désinscription.

- [ ] **Step 4: Run to verify pass.** Même commande, attendu : PASS.

- [ ] **Step 5: Commit** `feat(avis): e-mail de demande d'avis le lendemain matin`.

---

### Task 9: Extraction CSV

**Files:**
- Create: `apps/server/src/feedback-csv.ts`, `apps/server/src/feedback-csv.test.ts`, `apps/server/src/feedback-report.ts`
- Modify: `apps/server/package.json`, `docs/devops.md`

**Interfaces:**
- Consumes: `listFeedbackReport`, `FeedbackReportRow` (tâche 2) ; `toCsv` de `csv.ts`.
- Produces : `feedbackCsv(rows: FeedbackReportRow[]): string` ; script `avis:rapport` (`node dist/feedback-report.js`).

- [ ] **Step 1: Write the failing test**

```ts
it('en-tête date,note,commentaire,langue,origine,nom,email puis une ligne par avis', () => {
  const csv = feedbackCsv([{ createdAt: new Date('2026-12-02T08:00:00Z'), rating: 4, comment: 'Super', lang: 'fr', source: 'email', authorName: 'Camille', authorEmail: 'c@ex.org' }])
  expect(csv).toContain('2026-12-02T08:00:00.000Z')
})
it('un commentaire qui commence par = est neutralisé ; la note reste un nombre')
it('commentaire nul : cellule vide')
```

- [ ] **Step 2: Run to verify failure.** `npx vitest run apps/server/src/feedback-csv.test.ts`, attendu : échec.

- [ ] **Step 3: Implement** `feedbackCsv` avec `toCsv`, et `feedback-report.ts` calqué sur `demo-report.ts` (lecture seule, sortie standard, commentaire d'usage avec les deux commandes `pnpm` et `docker compose exec`). Ajouter le script au `package.json` et la commande à `docs/devops.md`.

- [ ] **Step 4: Run to verify pass.** Même commande plus `pnpm --filter @splootlabs/server build`, attendu : PASS et `dist/feedback-report.js` présent.

- [ ] **Step 5: Commit** `feat(avis): extraction CSV des avis (avis:rapport)`.

---

### Task 10: Langue et fuseau transmis par le web

**Files:**
- Create: `apps/web/src/api/preferences.ts`, `apps/web/src/api/preferences.test.tsx`
- Modify: `apps/web/src/api/auth.tsx`, `apps/web/src/api/auth.test.ts`

**Interfaces:**
- Consumes: `PATCH /api/me/preferences` et `user.lang`, `user.timeZone` de `GET /api/me` (tâche 4).
- Produces :
  - `browserTimeZone(): string | null` (`Intl.DateTimeFormat().resolvedOptions().timeZone`, `null` si indisponible)
  - `updatePreferences(prefs: { lang?: Lang; timeZone?: string }): Promise<void>`
  - `usePreferencesSync(user: User | null, termsAcceptanceRequired: boolean): void`, appelé dans `SessionProvider`
  - `User` gagne `lang?: string | null` et `timeZone?: string | null`

- [ ] **Step 1: Write the failing tests**

```ts
it('signUp envoie interfaceLang = getLang() et browserTimeZone')
it('connecté avec des valeurs identiques : aucun appel')
it('langue ou fuseau différents : un PATCH avec les deux valeurs')
it('compte anonyme, ou CGU à revalider : aucun appel')
it('setLang pendant la session : PATCH { lang }')
it('échec du PATCH : avalé, aucune erreur rendue')
```

- [ ] **Step 2: Run to verify failure.** `npx vitest run apps/web/src/api/preferences.test.tsx apps/web/src/api/auth.test.ts`, attendu : échec.

- [ ] **Step 3: Implement.** `signUp` ajoute les deux champs au corps. `usePreferencesSync` compare après chaque sonde de session et s'abonne à `subscribeLang` tant qu'un utilisateur non anonyme est connecté ; les erreurs sont ignorées (best-effort).

- [ ] **Step 4: Run to verify pass.** Même commande, attendu : PASS.

- [ ] **Step 5: Commit** `feat(avis): le web transmet langue et fuseau au serveur`.

---

### Task 11: Formulaire d'avis, encart et lien de l'accueil

**Files:**
- Create: `apps/web/src/api/feedback.ts`, `apps/web/src/ui/feedback/StarRating.tsx`, `apps/web/src/ui/feedback/FeedbackForm.tsx`, `apps/web/src/ui/feedback/FeedbackForm.test.tsx`, `apps/web/src/ui/feedback/FeedbackPrompt.tsx`, `apps/web/src/ui/feedback/FeedbackDialog.tsx`, `apps/web/src/i18n/catalog/feedback.ts`, `apps/web/src/screens/Home.feedback.test.tsx`
- Modify: `apps/web/src/i18n/catalog/index.ts`, `apps/web/src/screens/Home.tsx`, `apps/web/src/screens/Home.test.tsx`, `apps/web/src/screens/Home.i18n.test.tsx`, `apps/web/src/prototype.css` (styles de l'encart et des étoiles)

**Interfaces:**
- Consumes: routes de la tâche 6.
- Produces :
  - `fetchFeedbackStatus(): Promise<{ prompt: boolean }>`, `dismissFeedbackPrompt(): Promise<void>`, `sendFeedback(input: { rating: number; comment: string; source: 'prompt' | 'link' }): Promise<void>` (ajoute `lang: getLang()`)
  - `fetchEmailFeedbackState(token: string): Promise<'valid' | 'used' | 'expired' | 'unknown'>` (404 → `'unknown'`), `sendEmailFeedback(token: string, input: { rating: number; comment: string }): Promise<void>`, `unsubscribeEmails(token: string): Promise<void>` (utilisées en tâche 12)
  - `StarRating({ name, legend, value, onChange }: { name: string; legend: string; value: number | null; onChange: (rating: number) => void })`
  - `FeedbackForm({ idPrefix, initialRating, onSubmit, secondaryAction }: { idPrefix: string; initialRating?: number | null; onSubmit: (input: { rating: number; comment: string }) => Promise<void>; secondaryAction?: ReactNode })`
  - `FeedbackPrompt({ onClose }: { onClose: () => void })`, `FeedbackDialog({ onClose }: { onClose: () => void })`

- [ ] **Step 1: Write the failing tests**

```ts
// FeedbackForm.test.tsx
it('étoiles en groupe de boutons radio, libellés « 1 sur 5 » à « 5 sur 5 », flèches du clavier')
it('« Envoyer » désactivé sans note')
it('envoie la note et le commentaire, puis un remerciement remplace le formulaire (role status)')
it('erreur du serveur (429) affichée, formulaire conservé')
it('initialRating = 4 : quatrième étoile cochée')
// Home.feedback.test.tsx
it('status prompt vrai : l'encart apparaît au-dessus de « Mes quiz », après la liste')
it('status faux ou en erreur : aucun encart, aucune erreur affichée')
it('« Plus tard » et la croix appellent dismissFeedbackPrompt et retirent l'encart')
it('envoi depuis l'encart : source prompt')
it('lien « Donner mon avis » toujours présent, ouvre la boîte de dialogue, source link, Échap ferme')
```

- [ ] **Step 2: Run to verify failure.** `npx vitest run apps/web/src/ui/feedback apps/web/src/screens/Home.feedback.test.tsx`, attendu : échec.

- [ ] **Step 3: Implement.** L'accueil appelle `fetchFeedbackStatus` une fois la liste des quiz chargée, rend `FeedbackPrompt` entre le bandeau et la section « Mes quiz » avec l'apparition douce de `Reveal`, et place le lien « Donner mon avis » en bas du `<main>` en bouton discret. `FeedbackDialog` reprend le motif accessible de `ConfirmDialog` (focus, Tab piégé, Échap, retour du focus). Nouvelle zone `feedback` du catalogue, ajoutée à `zones` et aux deux fusions. Ajouter `vi.mock('../api/feedback', …)` (status `{ prompt: false }`) à `Home.test.tsx` et `Home.i18n.test.tsx`.

- [ ] **Step 4: Run to verify pass.** Même commande plus `npx vitest run apps/web/src/screens/Home.test.tsx apps/web/src/screens/Home.i18n.test.tsx apps/web/src/i18n`, attendu : PASS.

- [ ] **Step 5: Commit** `feat(avis): encart et lien d'avis sur l'accueil`.

---

### Task 12: Pages publiques de l'avis par e-mail et de la désinscription

**Files:**
- Create: `apps/web/src/screens/FeedbackFromEmail.tsx`, `apps/web/src/screens/FeedbackFromEmail.test.tsx`, `apps/web/src/screens/Unsubscribe.tsx`, `apps/web/src/screens/Unsubscribe.test.tsx`
- Modify: `apps/web/src/routes.tsx`, `packages/shared/src/spa-routes.ts`, `apps/web/src/i18n/catalog/feedback.ts`

**Interfaces:**
- Consumes: `fetchEmailFeedbackState`, `sendEmailFeedback`, `unsubscribeEmails`, `FeedbackForm` (tâche 11).
- Produces : routes publiques `/avis/:token` et `/desinscription/:token`, hors `RequireAuth`, sans `AppHeader` connecté.

- [ ] **Step 1: Write the failing tests**

```ts
// FeedbackFromEmail.test.tsx
it('?note=4 : formulaire avec la quatrième étoile cochée ; aucun envoi au chargement', async () => {
  // sendEmailFeedback non appelé après le rendu
})
it('?note=9 ou absent : aucune étoile cochée')
it('« Envoyer » : sendEmailFeedback(token, …) puis remerciement')
it('état used : message « Votre avis a déjà été enregistré. »')
it('état expired : message et lien vers l'accueil pour donner son avis connecté')
it('état unknown : message de lien introuvable')
// Unsubscribe.test.tsx
it('rien n'est appelé au chargement ; le bouton appelle unsubscribeEmails puis confirme')
it('jeton invalide (400) : message d'erreur')
```

- [ ] **Step 2: Run to verify failure.** `npx vitest run apps/web/src/screens/FeedbackFromEmail.test.tsx apps/web/src/screens/Unsubscribe.test.tsx`, attendu : échec.

- [ ] **Step 3: Implement.** Deux écrans simples avec le logo et `<main id="contenu-principal">`, langue venue de `?lang=` déjà consommé par `detect()`. Ajouter les deux chemins à `SPA_ROUTES` et à `routes.tsx`.

- [ ] **Step 4: Run to verify pass.** Même commande plus `npx vitest run apps/web/src/routes.spa-list.test.tsx packages/shared/src/spa-routes.test.ts apps/web/src/i18n`, attendu : PASS.

- [ ] **Step 5: Vérification finale.** `pnpm check`, `pnpm typecheck`, puis, mémoire libre vérifiée, `npx vitest run packages/db packages/mail packages/auth packages/shared apps/server/src/openapi apps/server/src/feedback* apps/server/src/email-tokens.test.ts apps/server/src/user-preferences-e2e.test.ts apps/server/src/route-inventory.test.ts apps/server/src/i18n apps/web`. Attendu : tout vert, `contract.test.ts` inchangé.

- [ ] **Step 6: Commit** `feat(avis): pages publiques d'avis par e-mail et de désinscription`.
