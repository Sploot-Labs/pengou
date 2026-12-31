# Mon compte Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Donner à l'hôte un menu de compte unique et une page « Mon compte » où il exporte ses données et supprime son compte.

**Architecture:** Le menu vit dans `AppHeader` et lit la session, les espaces et les fonctions actives. Côté serveur, deux dépôts de `@splootlabs/db` portent les règles (suppression, collecte de l'export) et `routes/account.ts` expose trois routes réservées à la session. Le ZIP est produit en flux avec `yazl` ; les dossiers d'images sont effacés après la validation de la transaction.

**Tech Stack:** TypeScript, Fastify, Better Auth 1.7.31, Drizzle et PostgreSQL, React, Vitest, Testing Library, yazl 3.3.1 (MIT) ; Astro pour pengou-site.

**Spec:** `docs/superpowers/specs/2026-12-27-mon-compte-design.md`

## Global Constraints

- Branche `feat/mon-compte` (Pengou, tâches 1 à 6), même nom dans `D:\Source\pengou-site` (tâche 7). Ne rien publier, pousser ni déployer sans l'accord de Julien. Ne pas commiter les deux fichiers non suivis `2026-12-26-connexion-google*`.
- Aucune migration de base. Dépendances ajoutées : `yazl` et `@types/yazl` ; `yauzl` et `@types/yauzl` en développement pour relire les archives en test.
- Routes de compte : session seule, sans `config.scopes`, déclarées `null` dans `apps/server/src/testing/route-inventory.fixture.ts`. Ni OpenAPI ni MCP.
- Limites : 5 essais de mot de passe par 10 minutes et par compte ; 5 exports par heure et par compte.
- Aucun journal ne contient d'adresse e-mail, de mot de passe ni de jeton. L'export ne contient ni mot de passe, ni secret, ni jeton, ni empreinte.
- Textes en français dans le code. Traductions `en` et `es` : `apps/web/src/i18n/catalog/account.ts` pour le web, `apps/server/src/i18n/catalog.ts` pour le serveur. « Espace » et non « workspace » dans les textes ajoutés.
- Textes visibles : ni tiret cadratin ni demi-cadratin, guillemets « », apostrophe droite, casse de phrase.
- Tests lancés depuis la racine : `npx vitest run <chemins>`, jamais la suite complète en arrière-plan. Avant chaque commit : `pnpm check`, `pnpm typecheck`. Ne pas lancer `pnpm format` sur tout le dépôt.
- Commits `type(compte): description` en français, terminés par `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

- Un hôte ferme l'onglet ou perd le réseau pendant le téléchargement : le serveur libère les fichiers ouverts et continue de répondre (test en tâche 4).
- Une image disparaît entre le début de l'export et sa lecture : le téléchargement échoue franchement, jamais une archive tronquée présentée comme complète (test en tâche 4).
- Deux quiz homonymes joués le même jour, ou un titre fait seulement d'émojis : chaque partie a son fichier, sous un nom valide (test en tâche 4).
- L'hôte double-clique sur « Supprimer définitivement », ou supprime depuis deux onglets : une seule suppression, le second appel reçoit 401 ou 409 et jamais 500 (test en tâche 3).
- Un ancien membre a laissé des quiz dans l'espace d'un autre puis supprime son compte : rien ne bloque et rien n'est perdu pour l'équipe (test en tâche 2).

---

### Task 1: Menu de compte et page « Mon compte »

**Files:**
- Create: `apps/web/src/ui/AccountMenu.tsx`, `apps/web/src/ui/AccountMenu.test.tsx`, `apps/web/src/screens/Account.tsx`, `apps/web/src/screens/Account.test.tsx`
- Modify: `apps/web/src/ui/AppHeader.tsx` et son test, `apps/web/src/ui/WorkspaceSwitcher.tsx`, `apps/web/src/routes.tsx`, `apps/web/src/prototype.css`, `apps/web/src/i18n/catalog/account.ts`, les écrans `Home`, `HostEditor`, `SessionReport`, `ApiAccess`, `WorkspaceSettings`, `TermsRevalidation` et leurs tests

**Interfaces:**
- Consumes: `useSessionOptional`, `signOut` (`api/auth`), `useWorkspacesOptional`, `useAuthFeatures`, `LanguageSelect`, `SchemeSelect`.
- Produces: `AccountMenu({ beforeLeave }: { beforeLeave?: () => Promise<void> })` ; `AppHeader({ brandline, actions, beforeLeave })` ; écran `Account()` sur `/account`, avec une section d'identité que les tâches 5 et 6 complètent.

- [ ] **Step 1: Write the failing tests** dans `AccountMenu.test.tsx` (mocks de `api/auth`, `api/features`, `api/workspace-context`)

```ts
const open = () => fireEvent.click(screen.getByRole('button', { name: 'Menu du compte' }))

it('ouvre un panneau avec le nom, l\'adresse et les entrées', () => {
  renderMenu({ tenancyMode: 'multi', apiKeysEnabled: true })
  expect(screen.queryByRole('link', { name: 'Mon compte' })).not.toBeInTheDocument()
  open()
  expect(screen.getByRole('button', { name: 'Menu du compte' })).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByText('julien@example.org')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Mon compte' })).toHaveAttribute('href', '/account')
  expect(screen.getByRole('link', { name: 'Gérer les espaces' })).toHaveAttribute('href', '/workspace')
  expect(screen.getByRole('link', { name: 'Accès API et IA' })).toHaveAttribute('href', '/access')
  expect(screen.getByRole('combobox', { name: "Langue de l'interface" })).toBeInTheDocument()
  expect(screen.getByRole('combobox', { name: "Thème de l'interface" })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Se déconnecter' })).toBeInTheDocument()
})
it('masque les entrées sans objet', () => {
  renderMenu({ tenancyMode: 'single', apiKeysEnabled: false, mcpEnabled: false })
  open()
  expect(screen.queryByRole('link', { name: 'Gérer les espaces' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Accès API et IA' })).not.toBeInTheDocument()
})
it('Échap ferme et rend le focus au bouton, un clic dehors ferme', () => {
  renderMenu({})
  open()
  fireEvent.keyDown(screen.getByRole('link', { name: 'Mon compte' }), { key: 'Escape' })
  expect(screen.queryByRole('link', { name: 'Mon compte' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Menu du compte' })).toHaveFocus()
  open()
  fireEvent.pointerDown(document.body)
  expect(screen.queryByRole('link', { name: 'Mon compte' })).not.toBeInTheDocument()
})
it('attend beforeLeave avant de déconnecter, même s\'il échoue', async () => {
  const beforeLeave = vi.fn(() => Promise.reject(new Error('réseau')))
  renderMenu({ beforeLeave })
  open()
  fireEvent.click(screen.getByRole('button', { name: 'Se déconnecter' }))
  await waitFor(() => expect(signOut).toHaveBeenCalledOnce())
  expect(beforeLeave.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(signOut).mock.invocationCallOrder[0])
})
```

Ajouter : dans `AppHeader.test.tsx`, avec une session le bouton « Menu du compte » est présent et les deux listes sont absentes de l'en-tête, sans session (test existant) l'inverse ; dans `HostEditor.test.tsx`, une modification non encore envoyée est enregistrée quand on clique « Mon compte », puis de même avec « Se déconnecter » avant l'appel à `signOut` ; pour `WorkspaceSwitcher`, rien n'est rendu avec un seul espace, la liste sans lien « Gérer » avec deux, « Créer un workspace » avec zéro ; dans `TermsRevalidation.test.tsx`, un lien « Exporter mes données ou supprimer mon compte » vers `/account` ; dans `Account.test.tsx`, un `h1` « Mon compte », le nom et l'adresse.

- [ ] **Step 2: Run them to verify they fail.** `npx vitest run apps/web/src/ui apps/web/src/screens/Account.test.tsx apps/web/src/screens/HostEditor.test.tsx apps/web/src/screens/TermsRevalidation.test.tsx`. Expected: FAIL, module `AccountMenu` introuvable.

- [ ] **Step 3: Implement `AccountMenu`.** Un bouton rond avec les initiales (deux premiers mots du nom, sinon première lettre de l'adresse), `aria-expanded` et `aria-controls`, qui rend un panneau seulement quand il est ouvert. Pas de `role="menu"`. Un lien appelle `beforeLeave` sans l'attendre et ferme le panneau ; la déconnexion l'attend, ignore son échec, puis reprend la logique de `Home.handleSignOut` (`signOut`, `refresh`, `/login`). Le panneau est aligné à droite, large d'au plus `calc(100vw - 2rem)`, avec les couleurs `--surface-2`, `--line` et `--ink-strong`.

- [ ] **Step 4: Brancher l'en-tête.** `AppHeader` rend `actions` puis `AccountMenu` s'il y a un utilisateur non anonyme, sinon les deux listes actuelles. Retirer les boutons « Se déconnecter » et « Accès API et IA » de `Home` et `HostEditor` avec leur code devenu mort. `HostEditor` passe `beforeLeave={flushPendingSave}` et garde « Lancer la partie ». `SessionReport` remplace son en-tête par `AppHeader`, en gardant le retour à l'accueil (`brandline`) et « Exporter en CSV » (`actions`). `HostLive` ne change pas.

- [ ] **Step 5: Ajouter l'écran et la route.** `/account` sous `<RequireAuth allowPendingTerms>`, hors `HostRealtimeLayout`. Ajouter les traductions.

- [ ] **Step 6: Run the tests.** `npx vitest run apps/web`. Expected: PASS, après mise à jour des mocks de `api/auth` qui n'exposent pas `useSessionOptional`.

- [ ] **Step 7: Vérifier à l'écran** l'accueil, l'éditeur et le rapport à 360 px et 1280 px, en clair et en sombre : rien ne déborde, le panneau passe au-dessus du contenu.

- [ ] **Step 8: Commit** `feat(compte): menu de compte et page « Mon compte »`

---

### Task 2: Règles de suppression en base

**Files:**
- Create: `packages/db/src/repos/account.ts`, `packages/db/src/repos/account.test.ts`
- Modify: `packages/db/src/repos/demo.ts` (réutilise `wipeTenantContent`), `packages/db/src/index.ts`

**Interfaces:**
- Produces:

```ts
export type AccountMode = { tenancyMode: 'single' | 'multi'; signupClosed: boolean }
/** delete : espace supprimé ; empty : espace unique vidé ; transfer : rattaché à un propriétaire ; choose : successeur à désigner. */
export type SpaceOutcome = 'delete' | 'empty' | 'transfer' | 'choose'
export type AccountSpace = {
  tenantId: string; name: string; outcome: SpaceOutcome
  quizCount: number; sessionCount: number
  /** Autres membres, seulement pour `choose`. */
  candidates: { userId: string; name: string; email: string }[]
}
export type DeletionBlocker = 'live-session' | 'successor-required' | 'signup-closed' | 'plan-changed'
export type DeletionPlan = {
  spaces: AccountSpace[]
  liveSessions: { id: string; quizTitle: string; reachable: boolean }[]
  signupClosed: boolean
}
export function getDeletionPlan(db: Db, userId: string, mode: AccountMode): Promise<DeletionPlan>
export function deleteAccount(db: Db, userId: string, mode: AccountMode, choice: { successors: Record<string, string>; confirmedWipes: string[] }):
  Promise<{ ok: true; wipedTenantIds: string[] } | { ok: false; blockers: DeletionBlocker[] } | { ok: false; notFound: true }>
export function wipeTenantContent(tx: Tx, tenantId: string): Promise<void>
```

- [ ] **Step 1: Write the failing tests** dans `account.test.ts`, sur `startTestDb`, avec les fabriques de `demo.test.ts` recopiées (`account`, `quizOf`, `sessionOf`) et un `addMember(tenantId, userId, role, createdAt)`. Un test par ligne, chacun relisant la base :

```ts
const multi = { tenancyMode: 'multi', signupClosed: false } as const
const single = { tenancyMode: 'single', signupClosed: false } as const

it('seul membre, multi : espace, quiz et parties supprimés, y compris ceux d\'un ancien membre', …)
  // res = { ok: true, wipedTenantIds: [tenantId] } ; tenant, quiz, game_session, user absents
it('seul membre, single : espace gardé, contenu et invitations supprimés', …)
  // le tenant existe, 0 quiz, 0 partie, 0 invitation ; firstMembershipRole(db, tenantId) === 'owner'
it('single, inscriptions fermées : refus', …)
  // { ok: false, blockers: ['signup-closed'] } et le compte existe toujours
it('espace partagé : rattaché au propriétaire le plus ancien', …)
  // deux autres propriétaires ; quiz.ownerId et gameSession.hostId === le plus ancien ; wipedTenantIds sans cet espace
it('unique propriétaire : refus sans successeur, transmission avec', …)
  // sans : blockers ['successor-required'] ; avec : rôle 'owner', quiz et parties à son nom
it('successeur qui n\'est pas membre, ou soi-même : refus', …)
  // blockers ['successor-required'], rien n'a changé
it('contenu laissé dans un espace quitté : rattaché à un propriétaire de cet espace', …)
it('partie en salon ou en cours : refus, animée ici ou dans un espace qui disparaît', …)
  // blockers ['live-session'] ; une partie vivante d'un collègue dans un espace partagé ne bloque pas
it('plus rien au nom de la personne', …)
  // invitations envoyées, invitations 'pending' à son adresse (casse différente comprise), session, account,
  // apikey, feedback, lignes verification dont value contient son identifiant ou identifier son adresse : 0 ligne
it('compte inconnu : notFound', …)
it('un membre arrivé pendant la suppression n\'est jamais emporté', …)
  // une transaction tient le tenant verrouillé (FOR UPDATE), deleteAccount attend ; elle ajoute un membre et valide ;
  // résultat blockers ['successor-required'], l'espace existe
```

Et pour `getDeletionPlan` : `quizCount` et `sessionCount` comptent tout l'espace pour `delete` et `empty`, seulement le contenu de la personne pour `transfer` et `choose` ; `candidates` est vide hors `choose`.

- [ ] **Step 2: Run them to verify they fail.** `npx vitest run packages/db/src/repos/account.test.ts`. Expected: FAIL, module `./account.js` introuvable.

- [ ] **Step 3: Implement.** Dans une transaction de `deleteAccount` : verrouiller la ligne `user` (`FOR UPDATE`, absente : `notFound`), puis les `tenant` où la personne est membre, propriétaire de quiz, hôte de parties, dans l'ordre des identifiants ; ce verrou bloque les insertions qui référencent ces lignes. Calculer ensuite le plan avec le même code que `getDeletionPlan`, renvoyer les blocages, sinon agir :
  1. `choose` : passer le successeur en `owner`, puis traiter comme `transfer`.
  2. `transfer` et espaces quittés : `quiz.owner_id` et `game_session.host_id` vers l'héritier. `quiz.updated_at` ne change pas.
  3. `delete` : `wipeTenantContent` puis suppression du tenant. `empty` : `wipeTenantContent` et invitations. Un espace quitté sans propriétaire est rattaché à son plus ancien membre ; sans aucun membre, ce qui est au nom de la personne est supprimé.
  4. Invitations et lignes `verification` de la personne, puis `user`, dont les cascades emportent le reste.

  Un espace est `choose` dès qu'il a d'autres membres et aucun autre propriétaire. `wipeTenantContent` supprime les parties puis les quiz, comme `deleteGuest`, qui l'utilise désormais.

- [ ] **Step 4: Run the tests.** `npx vitest run packages/db/src/repos/account.test.ts packages/db/src/repos/demo.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(compte): règles de suppression d'un compte et de ses espaces`

---

### Task 3: Routes de suppression

**Files:**
- Create: `apps/server/src/routes/account.ts`, `apps/server/src/tenant-media.ts`, `apps/server/src/account-e2e.test.ts`, `packages/auth/src/password.ts`, `packages/mail/src/templates/account-deleted.ts`
- Modify: `apps/server/src/app.ts` (`FastifyContextConfig`), `apps/server/src/require-user.ts`, `apps/server/src/editor.ts`, `apps/server/src/i18n/catalog.ts`, `route-inventory.fixture.ts`, `packages/auth/src/index.ts`, `packages/mail` (`MailKind`, exports, `templates.test.ts`)

**Interfaces:**
- Consumes: `getDeletionPlan`, `deleteAccount` (tâche 2).
- Produces:
  - `config.pendingTermsAllowed?: boolean` : `requireUser` (chemin session) saute alors le contrôle des CGU, et lui seul.
  - `checkUserPassword(auth: Auth, db: Db, userId: string, password: string): Promise<'ok' | 'wrong' | 'none'>` et `hasPassword(db: Db, userId: string): Promise<boolean>`, sur la ligne `account` de `providerId` `credential` et `auth.$context.password.verify`.
  - `accountDeletedMail(d: { baseUrl: string; lang?: Lang }): RenderedMail`, sans bouton, `kind: 'account-deleted'`.
  - `removeTenantMedia(mediaDir: string, tenantId: string): Promise<void>` : refuse un identifiant qui n'est pas un UUID, dossier absent accepté.
  - `registerAccountRoutes(app, deps: { systemDb: Db; auth: Auth; config: AppConfig; mailer?: Mailer; mailLogger: MailLogger })`.
  - `GET /api/account/deletion` : 200 `DeletionPlan & { hasPassword: boolean }`.
  - `POST /api/account/delete`, corps `{ password: string; confirmedWipes: string[]; successors?: Record<string, string> }`, où `confirmedWipes` liste les espaces annoncés à l'écran comme supprimés ou vidés : 204 ; 400 `PASSWORD_NOT_SET` ; 403 `WRONG_PASSWORD` ; 409 `ACCOUNT_DELETION_BLOCKED` avec `blockers` ; 429 `RATE_LIMITED` avec `retry-after`.

- [ ] **Step 1: Write the failing tests** dans `account-e2e.test.ts` (`buildTestApp`, `MEDIA_DIR` temporaire, `MemoryMailer`)

```ts
const remove = (cookie: string, confirmedWipes: string[], payload: object = { password: TEST_PASSWORD, confirmedWipes }) =>
  t.app.inject({ method: 'POST', url: '/api/account/delete', headers: { cookie, ...json }, payload })

it('supprime le compte, son espace et son dossier d\'images, puis ferme la session', async () => {
  const u = await t.signUp('a@example.org')
  await mkdir(join(mediaDir, u.tenantId)); await writeFile(join(mediaDir, u.tenantId, 'x.png'), 'x')
  expect((await remove(u.cookie, [u.tenantId])).statusCode).toBe(204)
  expect(existsSync(join(mediaDir, u.tenantId))).toBe(false)
  expect((await t.app.inject({ url: '/api/me', headers: { cookie: u.cookie } })).statusCode).toBe(401)
})
it('mot de passe faux : 403, rien n\'est supprimé ; sixième essai : 429', …)
  // essais 1 à 5 : 403 code WRONG_PASSWORD ; essai 6, avec le bon mot de passe : 429, en-tête retry-after ; compte présent
it('compte sans mot de passe : 400 PASSWORD_NOT_SET, et hasPassword false au récapitulatif', …)
it('partie en salon : 409 avec blockers [live-session]', …)
it('espace partagé : le dossier d\'images reste', …)
it('deux suppressions simultanées : une seule aboutit', async () => {
  const codes = (await Promise.all([remove(u.cookie, [u.tenantId]), remove(u.cookie, [u.tenantId])])).map((r) => r.statusCode).sort()
  expect(codes[0]).toBe(204)
  expect([401, 409]).toContain(codes[1])
})
it('CGU en attente : routes de compte ouvertes, /api/quizzes toujours 403', …)
it('clé API : 403 INSUFFICIENT_SCOPE ; invité : 403 GUEST_NOT_ALLOWED', …)
it('envoie un dernier e-mail, et répond 204 même si l\'envoi échoue', …)
it('dossier d\'images impossible à effacer : 204, journal avec tenantId et sans adresse', …)
it('mot de passe ou confirmedWipes absent, successors mal formé : 400', …)
it('espace effacé mais non annoncé : 409 avec blockers [plan-changed], rien n\'est supprimé', …)
```

- [ ] **Step 2: Run them to verify they fail.** `npx vitest run apps/server/src/account-e2e.test.ts`. Expected: FAIL, 404 sur les routes.

- [ ] **Step 3: Implement.** Limite par `app.createRateLimit` (`max: 5`, `timeWindow: '10 minutes'`, clé `account-delete:<userId>`), consommée avant de vérifier le mot de passe, active aussi en test. `notFound` répond 409. L'adresse et la langue sont lues avant la suppression ; l'e-mail part ensuite par `sendAndLog`, sans être attendu. Les dossiers de `wipedTenantIds` sont effacés après la transaction, chacun dans son `try`. Journaliser `account.deleted` avec le nombre d'espaces effacés, sans identité.

  Texte de l'e-mail : objet « Votre compte Pengou a été supprimé », corps « Votre compte Pengou et les données qui n'appartenaient qu'à vous ont été supprimés, comme demandé depuis la page « Mon compte ». Les quiz et rapports créés dans un espace partagé restent à la disposition de l'équipe. » puis « Si vous n'êtes pas à l'origine de cette demande, contactez l'administrateur de cette instance de Pengou. » (formule valable aussi en auto-hébergement).

- [ ] **Step 4: Run the tests.** `npx vitest run apps/server/src/account-e2e.test.ts apps/server/src/route-inventory.test.ts apps/server/src/require-user.test.ts apps/server/src/legal-e2e.test.ts apps/server/src/i18n packages/mail packages/auth`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(compte): suppression du compte confirmée par le mot de passe`

---

### Task 4: Export ZIP

**Files:**
- Create: `packages/db/src/repos/account-export.ts` et son test, `apps/server/src/account-export.ts`, `apps/server/src/report-csv.ts`, `apps/server/src/account-export-e2e.test.ts`
- Modify: `apps/server/src/routes/sessions.ts` (importe `buildReportCsv`, déplacée telle quelle dans `report-csv.ts`), `routes/account.ts`, `packages/db/src/index.ts`, `apps/server/package.json`, `pnpm-lock.yaml`, `route-inventory.fixture.ts`, `apps/server/src/i18n/catalog.ts`

**Interfaces:**
- Consumes: `getSessionReport(scope, id)`, `listGrants`, `apiKeyTenantId`, `slugify`, le motif de limite de la tâche 3.
- Produces:

```ts
export type ExportSpace = { tenantId: string; name: string; role: Role; scope: 'all' | 'own' }  // all : seul membre
export type AccountExportData = {
  profile: { name; email; emailVerified; createdAt; termsVersion; termsAcceptedAt; lang; timeZone; signupSource; emailsOptOutAt }
  loginSessions: { createdAt; expiresAt; ipAddress; userAgent }[]
  spaces: ExportSpace[]
  quizzes: (Quiz & { questions: Question[] })[]
  sessions: { id: string; tenantId: string; quizTitle: string; startedAt: Date | null }[]  // sans limite de nombre
  feedback: { rating; comment; lang; source; createdAt }[]
  apiKeys: { name; tenantId; permissions; createdAt; expiresAt; lastRequest }[]
  connectedApps: { clientName; tenantId; scopes; createdAt }[]
}
export function collectAccountExport(db: Db, userId: string): Promise<AccountExportData>
// serveur
export function createAccountArchive(o: { db: Db; userId: string; data: AccountExportData; mediaDir: string; lang: Lang; now: Date }): Promise<Readable>
```
  - `GET /api/account/export` : 200 `application/zip`, `content-disposition: attachment; filename="pengou-export-AAAA-MM-JJ.zip"`, `cache-control: no-store`.

- [ ] **Step 1: Ajouter les dépendances.** `pnpm --filter @splootlabs/server add yazl@^3.3.1` puis `add -D @types/yazl yauzl@^3.4.0 @types/yauzl`.

- [ ] **Step 2: Write the failing tests.** Dans `account-export.test.ts` : espace où la personne est seule en `all`, avec le quiz d'un ancien membre ; espace partagé en `own`, sans le quiz d'un collègue, même si la personne est propriétaire ; rien d'un espace quitté ; 60 parties rendues sur 60. Dans `account-export-e2e.test.ts`, avec un lecteur `readZip(buffer): Promise<Map<string, Buffer>>` :

```ts
it('contient le JSON, un CSV par partie, les images et la notice', async () => {
  const files = await readZip(res.rawPayload)
  const data = JSON.parse(files.get('donnees.json')!.toString())
  expect(data.format).toBe(1)
  expect(Object.keys(data).sort()).toEqual(
    ['applicationsConnectees', 'avis', 'clesApi', 'connexions', 'espaces', 'exporteLe', 'format', 'parties', 'profil', 'quiz'])
  expect(files.has('LISEZMOI.txt')).toBe(true)
  expect([...files.keys()]).toContain(`parties/2026-12-20-culture-generale-${sessionId.slice(0, 8)}.csv`)
  expect(files.get(`images/${tenantId}/${image}`)).toEqual(imageBytes)
})
it('le CSV est identique à celui du rapport', …)  // même octets que /api/sessions/:id/export.csv?lang=fr
it('aucun secret', …)
  // le JSON ne contient ni l'empreinte du mot de passe, ni un jeton de session, ni la clé hachée, ni un jeton OAuth, lus en base
it('aucun vote ni mot rattaché à un joueur, mots retirés absents, questions anonymes sans pseudo', …)
it('espace partagé : seulement les images de ses quiz', …)
it('image absente au départ : export complet, nom cité dans LISEZMOI.txt', …)
it('media externe ou hors du dossier : jamais lu', …)  // 'https://…' et '/uploads/<espace>/../autre/x.png'
it('titres homonymes ou sans lettre : noms distincts et valides', …)  // '🎉' donne 'partie' ; sans date, 'non-demarree'
it('image disparue pendant l\'export : le flux est coupé en erreur', …)
it('client parti en cours de route : aucun fichier laissé ouvert, le serveur répond encore', …)
it('sixième export dans l\'heure : 429 ; CGU en attente : 200 ; clé API : 403', …)
```

- [ ] **Step 3: Run them to verify they fail.** `npx vitest run packages/db/src/repos/account-export.test.ts apps/server/src/account-export-e2e.test.ts`. Expected: FAIL.

- [ ] **Step 4: Implement.** `donnees.json` est un générateur asynchrone qui écrit les parties une à une avec `getSessionReport` (portée `ownerId` absente pour `all`, égale à la personne pour `own`). CSV et images passent par `addReadStreamLazy`, donc une seule entrée est ouverte à la fois. Les images manquantes sont repérées par `stat` avant de commencer. Une image de quiz n'est retenue que si son chemin vaut exactement `/uploads/<espace du quiz>/<nom simple>`. Toute erreur d'une entrée détruit le flux de sortie ; la fermeture de la réponse détruit l'entrée ouverte. `LISEZMOI.txt` décrit les fichiers dans la langue demandée (`?lang=`).

- [ ] **Step 5: Run the tests.** Mêmes chemins, plus `apps/server/src/routes-sessions.test.ts apps/server/src/reports-e2e.test.ts apps/server/src/route-inventory.test.ts`. Expected: PASS.

- [ ] **Step 6: Vérifier l'image Docker.** `docker build -t pengou-export-essai .` aboutit et `yazl` s'y charge. Supprimer ensuite cette image.

- [ ] **Step 7: Commit** `feat(compte): export des données en ZIP`

---

### Task 5: Export dans l'interface

**Files:**
- Create: `apps/web/src/api/account.ts`
- Modify: `apps/web/src/screens/Account.tsx` et son test, `apps/web/src/i18n/catalog/account.ts`

**Interfaces:**
- Produces: `accountExportUrl(lang: Lang): string`, qui rend `/api/account/export?lang=<lang>`.

- [ ] **Step 1: Write the failing test**

```ts
it('propose le téléchargement des données dans la langue de l\'interface', () => {
  renderAccount()
  expect(screen.getByRole('heading', { name: 'Vos données' })).toBeInTheDocument()
  const link = screen.getByRole('link', { name: 'Télécharger mes données' })
  expect(link).toHaveAttribute('href', '/api/account/export?lang=fr')
  expect(link).toHaveAttribute('download')
})
```

- [ ] **Step 2: Run it to verify it fails**, puis implémenter. Texte : « Un fichier ZIP avec vos quiz, vos rapports de partie et vos images. Dans un espace partagé, il ne contient que ce que vous avez créé. »
- [ ] **Step 3: Run** `npx vitest run apps/web/src/screens/Account.test.tsx apps/web/src/i18n`. Expected: PASS.
- [ ] **Step 4: Commit** `feat(compte): téléchargement des données depuis « Mon compte »`

---

### Task 6: Suppression dans l'interface

**Files:**
- Create: `apps/web/src/screens/DeleteAccountSection.tsx`, `apps/web/src/screens/DeleteAccountSection.test.tsx`
- Modify: `apps/web/src/api/account.ts`, `apps/web/src/screens/Account.tsx`, `apps/web/src/screens/Login.tsx` et son test, `apps/web/src/i18n/catalog/account.ts`

**Interfaces:**
- Consumes: les routes de la tâche 3, `ConfirmDialog`, `useAuthFeatures().mailEnabled`.
- Produces: `fetchDeletionPlan(): Promise<DeletionPlan & { hasPassword: boolean }>` et `deleteAccount(input: { password: string; confirmedWipes: string[]; successors: Record<string, string> }): Promise<void>`, où `confirmedWipes` vient du récapitulatif affiché (résultats `delete` et `empty`). Types redéclarés côté web, comme dans `api/workspaces.ts`.

- [ ] **Step 1: Write the failing tests** (un par ligne, `api/account` simulée)

```ts
it('dit ce qui est supprimé et ce qui reste à l\'équipe', …)
  // « Julien » (12 quiz, 30 parties) sous « Supprimés » ; « Équipe Marketing » (4 quiz, 9 parties) sous « Conservés par l'équipe »
it('unique propriétaire : la liste « Nouveau propriétaire de Club photo » est requise', …)
  // sans choix, message lié au champ et aucun appel ; avec choix, successors = { [tenantId]: userId }
it('demande confirmation avant d\'appeler le serveur, Annuler n\'appelle rien', …)
it('mot de passe faux : message sous le champ, focus dessus, dialogue fermé', …)
it('partie en cours : bouton absent, lien vers /host/:id si l\'hôte est la personne, sinon le titre seul', …)
it('409 : le récapitulatif est relu et le blocage affiché', …)
it('plan-changed : le nouveau récapitulatif s\'affiche avec « Vos espaces ont changé. Relisez le récapitulatif avant de confirmer. », les successeurs devenus sans objet sont oubliés, rien n\'est renvoyé tout seul', …)
it('sans mot de passe : lien « Mot de passe oublié », ou consigne de contacter l\'administrateur si l\'envoi est éteint', …)
it('inscriptions fermées : explique comment débloquer', …)
it('espace unique vidé : prévient que le prochain inscrit en devient propriétaire', …)
it('réussite : window.location.assign("/login?compte-supprime=1")', …)
// Login.test.tsx
it('affiche « Votre compte a été supprimé. » en role="status" avec ?compte-supprime=1', …)
```

- [ ] **Step 2: Run them to verify they fail.** `npx vitest run apps/web/src/screens/DeleteAccountSection.test.tsx apps/web/src/screens/Login.test.tsx`. Expected: FAIL.

- [ ] **Step 3: Implement.** Section `h2` « Supprimer mon compte », champ `type="password"` avec `autoComplete="current-password"`, bouton `danger` « Supprimer définitivement ». Dialogue : titre « Supprimer votre compte ? », description « Cette action est immédiate et ne peut pas être annulée. Téléchargez vos données avant si vous voulez les garder. », action « Supprimer définitivement ». Le rechargement complet vers `/login` repart sans session, espace ni socket.

- [ ] **Step 4: Run** `npx vitest run apps/web`. Expected: PASS.

- [ ] **Step 5: Essai réel.** Application lancée en mode multi sur une base jetable : créer deux comptes et un espace partagé, exporter, ouvrir le ZIP et un CSV, supprimer, vérifier le message, la base et `MEDIA_DIR`. Refaire la suppression en mode single.

- [ ] **Step 6: Commit** `feat(compte): suppression du compte depuis « Mon compte »`

---

### Task 7: Textes de pengou.fr

**Files (dépôt `D:\Source\pengou-site`) :**
- Modify: `cgu.md` et `politique-de-confidentialite.md` dans `src/content/pages/`, `src/content/pages/en/` et `src/content/pages/es/`

- [ ] **Step 1: CGU, « Suspension et suppression du compte ».** Remplacer les deux premières phrases du second paragraphe par : « Vous pouvez à tout moment télécharger vos données et supprimer votre compte depuis la page « Mon compte » de l'application, ou en écrivant à [contact@pengou.fr](mailto:contact@pengou.fr). La suppression est immédiate et définitive. Les quiz et les rapports de partie créés dans un espace de travail partagé restent à la disposition de ses autres membres. »

- [ ] **Step 2: Confidentialité, durées.** Images : « gardées tant que l'espace de travail existe, même si elles sont retirées d'une question ou si le quiz est supprimé. Elles sont effacées avec l'espace, donc avec votre compte si vous en êtes le seul membre. » Rapports : « gardés tant que le compte de l'hôte existe, et supprimés avec lui, sauf dans un espace de travail partagé, où ils restent à la disposition de l'équipe. » Compte et quiz : même exception. Droits : l'accès, la portabilité et l'effacement s'exercent aussi depuis « Mon compte ».

- [ ] **Step 3: Traduire** en anglais et en espagnol, en gardant l'espace insécable devant `: ; ? !` en français. Laisser la date des CGU inchangée : Julien la fixe à la mise en ligne, avec `LEGAL_TERMS_VERSION`, si possible en même temps que la connexion Google.

- [ ] **Step 4: Run** avec Node 24 (`export PATH="/c/Users/julie/AppData/Roaming/nvm/v24.22.2:$PATH"`) : `pnpm build` puis `pnpm test`. Expected: PASS.

- [ ] **Step 5: Commit** `docs(juridique): export et suppression du compte en libre-service`. Ne pas publier avant la mise en production de l'application.
