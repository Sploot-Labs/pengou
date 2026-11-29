# Questions de la salle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ajouter au quiz une étape où la salle écrit ses propositions, où l'animateur les trie, où tout le monde vote, puis où l'animateur traite le classement dans l'ordre.

**Architecture:** Nouveau type de question `qna`, non noté. Toute l'étape reste dans la phase moteur `question` et se déroule dans un sous-état `session.qna` (`collect`, `prepare`, `vote`, `ranking`), distinct de `session.answers` pour ne jamais créer d'`answer_record`. La passerelle dédiée `apps/server/src/qna-gateway.ts` sépare trois projections : animateur, grand écran, téléphone. Le résultat final est écrit dans une table sans référence à un joueur.

**Tech Stack:** TypeScript, zod, Fastify, Socket.IO, Drizzle et PostgreSQL (RLS), React, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-10-questions-de-la-salle-design.md`

## Global Constraints

- Partir d'une branche créée depuis `main` (`feat/questions-de-la-salle`), jamais de la branche courante de réinitialisation du mot de passe. Le premier commit ajoute la spec et ce plan.
- Plafonds : `QNA_MAX_TEXT_LENGTH = 200`, `QNA_MAX_PER_PLAYER = 3`, `QNA_MAX_TOTAL = 500`, `QNA_MAX_VOTE_ITEMS = 40`, `QNA_MAX_VOTES_PER_PLAYER = 3`.
- Défauts à la création : `moderation: 'validated'`, `anonymous: true`.
- Aucun texte de proposition et aucun compteur ne part vers les téléphones, sauf la liste du temps de vote, envoyée une fois à l'ouverture et individuellement à un arrivant.
- Les diffusions vers animateur et grand écran sont cadencées à 500 ms au plus, seulement après un changement.
- En mode validé, le texte d'une proposition n'atteint jamais le grand écran, même dans les données réseau, avant l'ouverture du vote.
- Aucun `answer_record` n'est créé pour ce type, votes compris.
- Un vote ne conserve jamais quelle personne a choisi quelle proposition. Seuls un compteur par proposition et l'ensemble des votants existent, et cet ensemble disparaît à la clôture.
- Aucun journal serveur ne contient le texte d'une proposition, ni un lien entre un joueur et une proposition ou un vote.
- Textes visibles : ni tiret cadratin ni demi-cadratin, guillemets « », apostrophe droite, tutoiement sur le téléphone. Termes neutres : « proposition », jamais « question » dans ce que voit la salle.
- Vérification avant chaque commit : `pnpm check`, `pnpm typecheck`, et les tests du paquet touché. Ne jamais lancer `pnpm format` sur tout le dépôt.
- Titres de commit et de PR au format `type(portée): description`.

## Review Focus

- Un grand écran qui se connecte ou se reconnecte en mode validé avant l'ouverture du vote ne reçoit aucun texte (test en tâche 4).
- Le même joueur qui vote depuis deux onglets avec le même `joinToken` ou après une reconnexion ne compte qu'une fois (test en tâche 2).
- Un redémarrage du serveur pendant la saisie, le tri, le vote ou le classement ne perd ni décisions ni votes, et relance le bon chrono (test en tâche 4).
- Un texte contenant du HTML, des emojis ou 200 caractères sans espace reste affiché tel quel et ne déborde pas des cartes du grand écran (tests en tâches 7 et 8).
- Une étape sans aucune proposition retenue, ou placée en dernière position d'un quiz sans question notée, se termine sur la suite normale et sur « Merci » (test en tâche 4).

---

### Task 1: Type `qna` et table de résultat

**Files:**
- Create: `packages/quiz/src/qna.ts`, `packages/quiz/src/qna.test.ts`, `packages/db/drizzle/0024_qna.sql`, `packages/db/src/repos/qna.ts`, `packages/db/src/repos/qna.test.ts`
- Modify: `packages/quiz/src/types.ts:1`, `packages/quiz/src/registry.ts:9`, `packages/quiz/src/registry.test.ts`, `packages/quiz/src/index.ts`, `packages/db/src/schema.ts:22`, `packages/db/drizzle/meta/_journal.json`, `packages/db/src/repos/question.ts:9`, `packages/db/src/index.ts`, `packages/library/src/schema.ts:19`, `apps/web/src/api/quizzes.ts:21`

**Interfaces:**
- Produces, depuis `@splootlabs/quiz` :
  - les cinq constantes de plafond, et `QNA_MIN_VOTE_SECONDS = 10`, `QNA_MAX_VOTE_SECONDS = 600`, `QNA_DEFAULT_VOTE_SECONDS = 60`
  - `type QnaPayload = { moderation: 'direct' | 'validated'; anonymous: boolean; voteTimeLimit: number }`
  - `parseQnaText(raw: unknown): string` : nettoie (trim, espaces réduits) et lève si vide ou trop long
  - `parseQnaVote(raw: unknown): string[]` : tableau de 1 à `QNA_MAX_VOTES_PER_PLAYER` chaînes distinctes, lève sinon
  - `qnaTextKey(text: string): string` : `normalizeText` sans casse ni accents
- Produces, depuis `@splootlabs/db` :
  - `type QnaResultItem = { rank: number; text: string; votes: number; nickname: string | null }`
  - `saveQnaResult(db: Db, input: { sessionId: string; tenantId: string; questionId: string; received: number; voters: number; anonymous: boolean; items: QnaResultItem[] }): Promise<void>`, idempotent par `ON CONFLICT DO NOTHING`
  - `listQnaResults(db: Db, sessionId: string): Promise<(typeof schema.qnaResult.$inferSelect)[]>`

- [ ] **Step 1: Créer la branche et commiter la spec et le plan**

```bash
git switch -c feat/questions-de-la-salle origin/main
git add docs/superpowers/specs/2026-11-10-questions-de-la-salle-design.md docs/superpowers/plans/2026-11-10-questions-de-la-salle.md
git commit -m "docs(qna): conception et plan des questions de la salle"
```

- [ ] **Step 2: Écrire les tests qui échouent dans `packages/quiz/src/qna.test.ts`**

```ts
it('payload par défaut : validé et anonyme', () => {
  expect(qna.validatePayload({})).toEqual({ moderation: 'validated', anonymous: true, voteTimeLimit: 60 })
})
it('refuse une durée de vote hors bornes', () => {
  expect(() => qna.validatePayload({ voteTimeLimit: 9 })).toThrow()
  expect(() => qna.validatePayload({ voteTimeLimit: 601 })).toThrow()
})
it('parseQnaText réduit les espaces et borne à 200 caractères', () => {
  expect(parseQnaText('  Une   question  ')).toBe('Une question')
  expect(() => parseQnaText('   ')).toThrow()
  expect(parseQnaText('x'.repeat(200))).toHaveLength(200)
  expect(() => parseQnaText('x'.repeat(201))).toThrow()
})
it('parseQnaVote refuse les doublons et plus de 3 choix', () => {
  expect(parseQnaVote(['a', 'b', 'c'])).toEqual(['a', 'b', 'c'])
  expect(() => parseQnaVote(['a', 'a'])).toThrow()
  expect(() => parseQnaVote(['a', 'b', 'c', 'd'])).toThrow()
  expect(() => parseQnaVote([])).toThrow()
})
it('qnaTextKey replie casse et accents', () => {
  expect(qnaTextKey('Équipe  Lyon')).toBe(qnaTextKey('equipe lyon'))
})
```

Ajouter à `registry.test.ts` : `expect(isScoredType('qna')).toBe(false)`.

- [ ] **Step 3: Vérifier l'échec**

Run: `pnpm vitest run packages/quiz/src/qna.test.ts`
Expected: FAIL, module `./qna.js` introuvable.

- [ ] **Step 4: Implémenter `packages/quiz/src/qna.ts` et l'enregistrer**

Le `QuestionTypeDef` a `scored: false`, `playerView: (p) => ({ anonymous: p.anonymous })` (le mode de modération ne part pas), `isCorrect: () => false`, `score: () => 0`, `validateAnswer` qui lève toujours (l'étape n'utilise pas `player:answer`). Ajouter `'qna'` à l'union de `types.ts` et au registre, l'exclure du catalogue dans `packages/library/src/schema.ts:19` (`Exclude<QuestionType, 'poll' | 'qna'>`), l'ajouter aux unions de `question.ts:9` et `apps/web/src/api/quizzes.ts:21`.

- [ ] **Step 5: Vérifier le succès**

Run: `pnpm vitest run packages/quiz`
Expected: PASS

- [ ] **Step 6: Écrire le test qui échoue dans `packages/db/src/repos/qna.test.ts`, sur le modèle de `session.test.ts`**

```ts
it('saveQnaResult est idempotent et garde les items dans l\'ordre du classement', async () => {
  await saveQnaResult(ctx.db, base)
  await saveQnaResult(ctx.db, { ...base, voters: 99 })
  const rows = await listQnaResults(ctx.db, base.sessionId)
  expect(rows).toHaveLength(1)
  expect(rows[0].voters).toBe(base.voters)
  expect(rows[0].items.map((i) => i.rank)).toEqual([1, 2])
})
it('la table n\'a aucune colonne liée à un joueur ni horodatage', () => {
  const columns = Object.keys(getTableColumns(schema.qnaResult))
  expect(columns.filter((c) => /player|created|updated|at$/i.test(c))).toEqual([])
})
it('RLS : app_role ne voit pas le résultat d\'un autre tenant', async () => { /* même patron que les tests RLS de session */ })
```

- [ ] **Step 7: Écrire `0024_qna.sql`, l'entrée de journal (`idx: 24`, tag `0024_qna`), la table et le repo**

La migration écrit, avec des `--> statement-breakpoint` : `ALTER TYPE "public"."question_type" ADD VALUE 'qna';`, puis `CREATE TABLE "qna_result"` (`id` uuid clé primaire `gen_random_uuid()`, `session_id` uuid not null FK `game_session` cascade, `tenant_id` uuid not null FK `tenant`, `question_id` uuid not null FK `question`, `received` integer not null, `voters` integer not null, `anonymous` boolean not null, `items` jsonb not null), l'index unique `qna_result_session_question_uidx`, l'index `qna_result_tenant_idx`, la FK composite `qna_result_session_tenant_fk` vers `game_session(id, tenant_id)`, le `GRANT SELECT, INSERT, UPDATE, DELETE ON "qna_result" TO app_role`, `ENABLE ROW LEVEL SECURITY`, et la policy `qna_result_tenant_isolation` copiée de `0015_rls.sql:27`. Déclarer `qnaResult` dans `schema.ts` avec les mêmes éléments.

- [ ] **Step 8: Vérifier le succès**

Run: `pnpm vitest run packages/db/src/repos/qna.test.ts`
Expected: PASS

- [ ] **Step 9: Commit**

```bash
git add packages apps/web/src/api/quizzes.ts
git commit -m "feat(quiz): type de question qna et table de résultat sans lien joueur"
```

### Task 2: Moteur de l'étape

**Files:**
- Create: `packages/game/src/qna.ts`, `packages/game/src/qna.test.ts`
- Modify: `packages/game/src/state.ts`, `packages/game/src/store.ts`, `packages/game/src/engine.ts`, `packages/game/src/index.ts`, `apps/server/src/persistent-store.ts`, `apps/server/src/persistent-store.test.ts`

**Interfaces:**
- Consumes: plafonds, `QnaPayload`, `parseQnaText`, `parseQnaVote`, `qnaTextKey` (tâche 1).
- Produces, dans `state.ts` :

```ts
export type QnaStep = 'collect' | 'prepare' | 'vote' | 'ranking'
export type QnaDecision = 'pending' | 'kept' | 'removed'
export type QnaItem = { id: string; text: string; nickname: string | null; decision: QnaDecision; votes: number }
export type QnaState = {
  questionId: string
  step: QnaStep
  stepStartedAt: number
  received: number
  items: QnaItem[]                     // en 'ranking' : retenues seulement, triées par classement
  authors: Record<string, string[]>    // playerId -> ids de ses propositions ; vidé à la clôture
  voters: Record<string, true>         // vidé à la clôture
  voterCount: number
  voteItemIds: string[]
  cursor: number
}
// sur GameSession : qna?: QnaState
```

- Produces, dans `store.ts` : `mutateQna(id: string, mutate: (qna: QnaState) => void): Promise<void>`, appliqué au cache sans copie, écriture coalescée dans le store persistant. Rejette si la session n'est pas en cache ou n'a pas d'étape.
- Produces, projections exportées par `engine.ts` :

```ts
export type QnaHostView = {
  questionId: string; step: QnaStep; moderation: 'direct' | 'validated'; anonymous: boolean
  received: number; voters: number; total: number; keptCount: number; cursor: number
  items: { id: string; text: string; nickname: string | null; decision: QnaDecision; votes?: number }[]
}
export type QnaScreenView = {
  questionId: string; step: QnaStep; received: number; voters: number; total: number; cursor: number
  items: { id: string; text: string; nickname: string | null; votes?: number }[]
}
export type QnaStepView = { questionId: string; step: QnaStep; items: { id: string; text: string }[]; maxVotes: number }
export type QnaPlayerMe = { questionId: string; mine: string[]; voted: boolean }
export type QnaSubmitResult = { accepted: boolean; reason?: string; mine?: string[] }
export type QnaVoteResult = { accepted: boolean; reason?: string }
```

- Produces, méthodes de `Engine` :
  - `qnaSubmit(sessionId, playerId, raw: unknown): Promise<QnaSubmitResult>`
  - `qnaVote(sessionId, playerId, raw: unknown): Promise<QnaVoteResult>`
  - `qnaDecide(sessionId, itemId: string, decision: 'kept' | 'removed'): Promise<GameSession>`
  - `qnaKeepAll(sessionId): Promise<GameSession>`, `qnaKeepFirst(sessionId): Promise<GameSession>`
  - `qnaCloseCollect(sessionId): Promise<GameSession>`
  - `qnaOpenVote(sessionId): Promise<{ session: GameSession; opened: boolean }>`
  - `qnaCloseVote(sessionId): Promise<GameSession>`, `qnaNext(sessionId): Promise<GameSession>`
  - `qnaHostView(session): QnaHostView | null`, `qnaScreenView(session): QnaScreenView | null`, `qnaStepView(session): QnaStepView | null`, `qnaPlayerMe(session, playerId): QnaPlayerMe | null`
  - `qnaDeadlineSeconds(session): number | null` : `timeLimit` en `collect`, `voteTimeLimit` en `vote`, `null` sinon

- [ ] **Step 1: Écrire les tests qui échouent dans `packages/game/src/qna.test.ts`**

Reprendre le montage de `engine.test.ts` (horloge et `genId` injectés). Une question `qna` avec `readingTime: 0`, trois joueurs A, B, C. Chaque test a ces assertions :

```ts
it('saisie : refuse un doublon du même joueur, accepte le même texte d\'un autre', async () => {
  expect((await e.qnaSubmit(id, a, 'Salaires ?')).mine).toEqual(['Salaires ?'])
  expect((await e.qnaSubmit(id, a, 'salaires ?')).accepted).toBe(false)
  expect((await e.qnaSubmit(id, b, 'Salaires ?')).accepted).toBe(true)
})
it('saisie : 3 propositions au plus par joueur et 500 au total', async () => { /* 4e refusée ; 501e refusée, raison non vide */ })
it('un joueur exclu ne peut plus envoyer ni voter, ses propositions restent', async () => { /* kickPlayer puis accepted false ; items conservés */ })
it('mode validé : le grand écran ne reçoit aucun texte avant le vote', async () => {
  await e.qnaSubmit(id, a, 'Secret')
  await e.qnaDecide(id, itemId, 'kept')
  expect(e.qnaScreenView(await e.getSession(id))!.items).toEqual([])
  await e.qnaCloseCollect(id)
  expect(e.qnaScreenView(await e.getSession(id))!.items).toEqual([])
})
it('mode direct : apparaît aussitôt, disparaît au retrait', async () => { /* items.length 1 puis 0 */ })
it('pseudo : null si anonyme, présent sinon', async () => { /* qnaHostView.items[0].nickname */ })
it('décision modifiable en collect et prepare, refusée dès le vote', async () => { /* qnaDecide rejette après qnaOpenVote */ })
it('validé : une proposition sans décision n\'est pas retenue, Tout garder la retient', async () => { /* keptCount */ })
it('ouverture : refuse plus de 40 retenues, qnaKeepFirst garde les 40 premières', async () => { /* rejects, puis keptCount 40 et voteItemIds de longueur 40 */ })
it('ouverture sans retenue : opened false et étape inchangée', async () => {})
it('vote : un seul vote par joueur, même après reconnexion', async () => {
  expect((await e.qnaVote(id, a, [i1])).accepted).toBe(true)
  await e.setPlayerConnected(id, a, false)
  await e.reconnect(id, tokenA)
  expect((await e.qnaVote(id, a, [i2])).accepted).toBe(false)
  expect(e.qnaHostView(await e.getSession(id))!.voters).toBe(1)
})
it('vote : refuse une proposition hors de la liste', async () => {})
it('clôture : classe par votes puis ordre d\'arrivée et purge tout lien', async () => {
  await e.qnaCloseVote(id)
  const s = await e.getSession(id)
  expect(s.qna!.items.map((i) => i.text)).toEqual(['B', 'A', 'C'])
  expect(s.qna!.authors).toEqual({})
  expect(s.qna!.voters).toEqual({})
  expect(JSON.stringify(s.qna)).not.toContain(a)
})
it('aucun answer_record potentiel : session.answers reste vide', async () => {})
it('qnaNext ne dépasse pas la dernière proposition', async () => {})
it('reveal efface session.qna, y compris pendant la saisie', async () => {})
it('allConnectedAnswered reste faux pendant toute l\'étape', async () => {})
it('reanchorTimer ré-ancre stepStartedAt en collect et en vote', async () => {})
it('startQuestion avec lecture : qna absent en reading, présent après revealAnswers', async () => {})
it('projections : qnaStepView ne porte de texte qu\'en vote ; les votes ne figurent qu\'en ranking', async () => {})
```

Ajouter à `persistent-store.test.ts` : une décision de l'animateur (`save`) déclenche une écriture immédiate, un `mutateQna` est coalescé, et `qna` survit à un rechargement depuis la base.

- [ ] **Step 2: Vérifier l'échec**

Run: `pnpm vitest run packages/game/src/qna.test.ts`
Expected: FAIL, méthodes absentes.

- [ ] **Step 3: Implémenter**

`packages/game/src/qna.ts` porte les fonctions pures de transition et de projection, `engine.ts` les orchestre. Dans `qnaSubmit` et `qnaVote`, passer par `store.peek` puis `store.mutateQna` sans `await` entre les deux, comme `submitAnswer` : c'est le chemin chaud. Les commandes de l'animateur passent par `getSession` et `store.save`.

Une proposition naît `kept` en mode direct, `pending` en mode validé. `qnaCloseCollect` et `qnaCloseVote` sont sans effet si l'étape a déjà changé. `qnaCloseVote` trie, écarte les non retenues, vide `authors` et `voters` et sauvegarde avec `store.save` dans le même geste. `startQuestion` et `revealAnswers` créent `session.qna` quand la question passe en phase `question` avec le type `qna`, et `startQuestion` retire tout `qna` précédent. `reveal` fait `delete session.qna`. `submitAnswer` refuse le type `qna`, `allConnectedAnswered` renvoie faux, `questionResult` renvoie `{ correct: null, distribution: {} }`, `kickPlayer` retire l'entrée d'`authors`.

Dans `PersistentSessionStore.signature`, ajouter `qna: s.qna ? { step: s.qna.step, cursor: s.qna.cursor, decisions: s.qna.items.map((i) => [i.id, i.decision]) } : null`. `mutateQna` appelle `scheduleFlush`.

- [ ] **Step 4: Vérifier le succès**

Run: `pnpm vitest run packages/game apps/server/src/persistent-store.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/game apps/server/src/persistent-store.ts apps/server/src/persistent-store.test.ts
git commit -m "feat(game): déroulé en quatre temps et purge du lien auteur à la clôture"
```

### Task 3: Rapport et export

**Files:**
- Modify: `packages/db/src/repos/reports.ts:39-41,154-230,251`, `packages/db/src/repos/reports.test.ts`, `apps/server/src/routes/sessions.ts:55-85`, `apps/server/src/reports-e2e.test.ts`, `apps/web/src/screens/SessionReport.tsx:181,291,304`, `apps/web/src/screens/SessionReport.test.tsx`, `apps/web/src/api/sessions.ts`

**Interfaces:**
- Consumes: `listQnaResults` (tâche 1).
- Produces: sur chaque question du rapport, `qna: { received: number; voters: number; anonymous: boolean; items: QnaResultItem[] } | null`. Pour une question `qna` sans ligne de résultat (étape passée), `received: 0`, `voters: 0`, `items: []` et `anonymous` lu dans le payload.

- [ ] **Step 1: Écrire les tests qui échouent**

Dans `reports.test.ts` : une étape `qna` avec résultat renvoie `qna` rempli, `correctCount: null`, `avgTimeMs: null`, et n'entre dans aucune statistique joueur. Dans `reports-e2e.test.ts` : le CSV contient `Questions de la salle : <énoncé> (2 votants)`, les colonnes `Rang`, `Proposition`, `Votes`, avec une colonne `Pseudo` uniquement si l'étape n'est pas anonyme. Dans `SessionReport.test.tsx` : la liste classée s'affiche, et une étape sans résultat affiche `Aucune proposition`.

- [ ] **Step 2: Vérifier l'échec**

Run: `pnpm vitest run packages/db/src/repos/reports.test.ts apps/server/src/reports-e2e.test.ts apps/web/src/screens/SessionReport.test.tsx`
Expected: FAIL sur les nouveaux cas.

- [ ] **Step 3: Implémenter**

Étendre le filtre SQL de `reports.ts:251` à `not in ('wordcloud', 'poll', 'qna')`, et le filtre équivalent de la colonne des réponses données s'il existe. La ligne de question dans le CSV affiche `q.qna.voters`, avec les deux colonnes suivantes vides. La question `qna` est exclue de « la plus ratée » via les conditions `q.wordcloud === null && q.poll === null` de `SessionReport.tsx`, à étendre.

- [ ] **Step 4: Vérifier le succès**

Run: la même commande qu'au step 2.
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/db apps/server/src apps/web/src
git commit -m "feat(rapport): classement des questions de la salle dans le rapport et l'export"
```

### Task 4: Passerelle temps réel

**Files:**
- Create: `apps/server/src/qna-gateway.ts`, `apps/server/src/qna-e2e.test.ts`
- Modify: `apps/server/src/game-gateway.ts` (voir step 3), `apps/web/src/realtime/contracts.ts`

**Interfaces:**
- Consumes: méthodes moteur et projections (tâche 2), `saveQnaResult` (tâche 1).
- Produces, événements Socket.IO :

| Sens | Événement | Payload | Destinataires |
|---|---|---|---|
| serveur vers client | `qna:host` | `QnaHostView` | room `hosts:<id>` |
| serveur vers client | `qna:screen` | `QnaScreenView` | room `screens:<id>` |
| serveur vers client | `qna:step` | `QnaStepView` | room de la partie, à chaque changement d'étape |
| serveur vers client | `qna:me` | `QnaPlayerMe` | un seul socket joueur, à l'arrivée ou la reconnexion |
| client vers serveur | `player:qnaSubmit` | `{ text }`, ack `QnaSubmitResult` | |
| client vers serveur | `player:qnaVote` | `{ itemIds }`, ack `QnaVoteResult` | |
| client vers serveur | `host:qnaDecide` | `{ itemId, decision }`, ack `{ ok }` ou `{ error }` | |
| client vers serveur | `host:qnaKeepAll`, `host:qnaKeepFirst`, `host:qnaCloseCollect`, `host:qnaOpenVote`, `host:qnaCloseVote`, `host:qnaNext` | sans payload, ack `{ ok }` ou `{ error }` | |

- Produces, dans `qna-gateway.ts` : `createQnaGateway(deps): QnaGateway` avec `registerSocket(socket)`, `onOpened(sessionId, meta, session)`, `scheduleStepTimeout(sessionId, meta, session)`, `replayToViewer(socket, session)`, `replayToPlayer(socket, session, playerId)`, `rehydrate(sessionId, meta, session)`. Les types du fil sont recopiés dans `contracts.ts`.

- [ ] **Step 1: Écrire les tests e2e qui échouent dans `qna-e2e.test.ts`, avec les utilitaires de `wordcloud-e2e.test.ts`**

```ts
it('saisie : les téléphones ne reçoivent ni qna:host, ni qna:screen, ni texte', async () => {})
it('mode validé : le grand écran, connecté avant ou après une décision, ne reçoit aucun texte', async () => {})
it('rafale de 50 envois : au plus 3 émissions qna:screen par tranche de 1 s', async () => {})
it('ouverture du vote : qna:step part une fois avec la liste, et plus aucune donnée ne suit vers les téléphones', async () => {})
it('joueur arrivant pendant le vote : reçoit la liste à lui seul', async () => {})
it('reconnexion : retrouve mine, voted, et n\'a pas de second vote', async () => {})
it('anonyme : après la clôture, ni engine_state, ni qna_result, ni answer_record ne relient un joueur', async () => {
  const dump = JSON.stringify({ state: await loadEngineState(ctx.db, id), results: await listQnaResults(ctx.db, id) })
  expect(dump).not.toContain(pseudo)
  expect(dump).not.toContain(playerId)
  expect(await countAnswerRecords(id)).toBe(0)
})
it('non anonyme : le pseudo est dans qna:screen et dans qna_result', async () => {})
it('propositions retirées : absentes du vote, du classement et de qna_result', async () => {})
it('chrono : la saisie expire en prepare, le vote expire en ranking, sans avance automatique', async () => {})
it('host:reveal refusé pendant l\'étape ; une commande d\'un non-hôte est refusée', async () => {})
it('sans retenue : host:qnaOpenVote enchaîne sur la suite, et sur podium avec hasScoredQuestions false si dernière', async () => {})
it('redémarrage : chaque étape reprend avec ses décisions, ses votes et son chrono ; ranking réécrit qna_result sans doublon', async () => {})
```

Le test de redémarrage utilise `PersistentSessionStore` et un second `registerGameGateway`, comme les tests de reprise existants de `game-e2e.test.ts`.

- [ ] **Step 2: Vérifier l'échec**

Run: `pnpm vitest run apps/server/src/qna-e2e.test.ts`
Expected: FAIL

- [ ] **Step 3: Implémenter**

`qna-gateway.ts` reçoit par `deps` ce qu'il doit réutiliser : `io`, `engine`, `appDb`, `requireLiveHost`, `doAdvance`, `clearQuestionTimeout`, et les trois noms de room. Cadencer `qna:host` et `qna:screen` comme `scheduleWordcloudBroadcast`, avec deux champs de `SessionMeta` : `qnaBroadcastTimeout`, `lastQnaBroadcastAt`, et un `flushQnaBroadcast` pour chaque geste d'animateur et changement d'étape. Le minuteur d'étape utilise le créneau `meta.questionTimeout`, qui est ainsi couvert par les nettoyages existants.

À la clôture du vote, l'ordre est : `engine.qnaCloseVote`, `saveQnaResult` (avec `withTenantTx`), puis `qna:step` et le flush.

Dans `game-gateway.ts` :
- ajouter `hostsRoomName` et `screensRoomName` près de `viewersRoomName:182` ; les rejoindre aux quatre sites où `viewersRoomName` est rejoint, selon le rôle (`1319` et `1448` hôte, `1904` et `1947` écran) et les quitter dans `revokeHostSocket`
- initialiser les deux champs de meta dans `buildHostedSession:678` et `rehydrateActiveSessions:1210`, annuler le minuteur de diffusion dans `evictSessionMemory:590` et `startQuestionFlow:1017`, à côté de `clearWordcloudBroadcastTimeout`
- en tête de `scheduleQuestionTimeout:558` : pour une question `qna`, déléguer à `scheduleStepTimeout`
- `timerPayload:989` : pour `qna`, `timeLimit = engine.qnaDeadlineSeconds(session)` et `startedAt = session.qna.stepStartedAt`, `null` hors `collect` et `vote`
- appeler `onOpened` après les deux `question:show` de `startQuestionFlow:1032` et `revealAnswersFlow:1051`
- `host:reveal:1507` : refuser pour une question `qna` en phase `question`
- `replayCurrentQuestionTo` : après l'émission, `replayToPlayer` si le socket est un joueur ; `emitReconnectSnapshot:1138` et les deux `screen:join` : `replayToViewer`
- `rehydrateActiveSessions:1259` : appeler `rehydrate` dans la branche `question`

- [ ] **Step 4: Vérifier le succès**

Run: `pnpm vitest run apps/server/src/qna-e2e.test.ts apps/server/src/game-gateway.test.ts apps/server/src/wordcloud-e2e.test.ts apps/server/src/poll-e2e.test.ts apps/server/src/game-e2e.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/server/src apps/web/src/realtime/contracts.ts
git commit -m "feat(partie): passerelle des questions de la salle et diffusion séparée par rôle"
```

### Task 5: Éditeur

**Files:**
- Modify: `apps/web/src/screens/HostEditor.tsx` (aiguillages lignes 48, 107, 166, 219, 269, 295, 328, 371, 1299, 1550), `apps/web/src/screens/HostEditor.test.tsx`, `apps/web/src/screens/LibraryPreview.tsx:14`

**Interfaces:**
- Consumes: `QnaPayload`, bornes de durée (tâche 1).

- [ ] **Step 1: Écrire les tests qui échouent dans `HostEditor.test.tsx`**

Choisir « Questions de la salle » crée une question avec `payload: { moderation: 'validated', anonymous: true, voteTimeLimit: 60 }`. Décocher « Anonyme » et choisir « Affichage direct » envoie le patch correspondant. Le texte d'aide sous la case décochée est `Le pseudo de chaque participant s'affichera à côté de sa proposition.` Un `voteTimeLimit` de 9 affiche la raison « incomplet ».

- [ ] **Step 2: Vérifier l'échec**

Run: `pnpm vitest run apps/web/src/screens/HostEditor.test.tsx`
Expected: FAIL

- [ ] **Step 3: Compléter chaque aiguillage par type, avec le libellé `Questions de la salle`, le champ « Durée de la saisie » pour `timeLimit` et « Durée du vote » pour `voteTimeLimit`**

- [ ] **Step 4: Vérifier le succès**

Run: `pnpm vitest run apps/web/src/screens/HostEditor.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/screens/HostEditor.tsx apps/web/src/screens/HostEditor.test.tsx apps/web/src/screens/LibraryPreview.tsx
git commit -m "feat(éditeur): création d'une étape de questions de la salle"
```

### Task 6: Écran de l'animateur

**Files:**
- Create: `apps/web/src/ui/qna/HostQna.tsx`, `apps/web/src/screens/HostLive.qna.test.tsx`
- Modify: `apps/web/src/screens/HostLive.tsx:185,294,706,1056-1071`, `apps/web/src/prototype.css`

**Interfaces:**
- Consumes: `qna:host`, commandes `host:qna*` (tâche 4), `runHostAction` existant de `HostLive`.
- Produces: `HostQna({ view, run }: { view: QnaHostView | null; run: (event: string, payload?: unknown) => void })`.

- [ ] **Step 1: Écrire les tests qui échouent dans `HostLive.qna.test.tsx`, sur le modèle de `HostLive.wordcloud.test.tsx`**

Assertions par étape. `collect` : boutons « Garder », « Retirer » sur chaque ligne, « Clore la saisie », en-tête « 14 propositions reçues » et « 1 proposition reçue » au singulier. `prepare` : « 12 retenues sur 14 », « Tout garder », « Ouvrir le vote ». Quand `keptCount` dépasse 40 : « Ouvrir le vote » désactivé, « Ne garder que les 40 premières » visible. `vote` : « 87 votants sur 120 », « Clore le vote », aucune décision modifiable, aucun vote affiché. `ranking` : « Proposition 2 sur 12 », « Suivante », « Passer à la suite du quiz » qui émet `host:next`. Pendant toute l'étape, les boutons génériques « Révéler la réponse » et le classement ne sont pas rendus.

- [ ] **Step 2: Vérifier l'échec**

Run: `pnpm vitest run apps/web/src/screens/HostLive.qna.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implémenter `HostQna` et le brancher dans la phase `question` de `HostLive`, à la place de la zone des réponses quand `question.type === 'qna'`**

- [ ] **Step 4: Vérifier le succès**

Run: `pnpm vitest run apps/web/src/screens/HostLive`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/web/src
git commit -m "feat(animateur): tri, ouverture du vote et traitement du classement"
```

### Task 7: Téléphone du participant

**Files:**
- Create: `apps/web/src/screens/PlayerQna.tsx`, `apps/web/src/screens/PlayerLive.qna.test.tsx`
- Modify: `apps/web/src/screens/PlayerLive.tsx:27,279,636,669,762,816,980,1118`, `apps/web/src/prototype.css`

**Interfaces:**
- Consumes: `qna:step`, `qna:me`, `player:qnaSubmit`, `player:qnaVote` (tâche 4).
- Produces: `PlayerQna({ anonymous, stepView, me, submit, vote }: ...)`, où `submit` renvoie `QnaSubmitResult` et `vote` renvoie `QnaVoteResult`.

- [ ] **Step 1: Écrire les tests qui échouent dans `PlayerLive.qna.test.tsx`**

```ts
it('annonce l\'anonymat dès l\'ouverture', () => { /* « Ta proposition est anonyme » */ })
it('annonce l\'affichage du pseudo', () => { /* « Ton pseudo sera affiché avec ta proposition » */ })
it('envoie, vide le champ et montre « Tes propositions envoyées »', () => {})
it('affiche la raison d\'un refus dans un role="alert"', () => {})
it('un texte contenant du HTML reste du texte', () => {
  expect(screen.getByText('<b>Salaires</b> ?')).toBeInTheDocument()
  expect(container.querySelector('b')).toBeNull()
})
it('bloque le quatrième choix et valide jusqu\'à 3 choix', () => {})
it('après validation : « Vote enregistré », et rien à revoter à la reconnexion (voted: true)', () => {})
it('prepare : « Merci ! » et « Le vote va commencer, garde ton téléphone en main. »', () => {})
it('ranking : « Regarde l\'écran pour la suite. », sans liste ni vote', () => {})
it('le compte à rebours n\'est rendu qu\'en collect et en vote', () => {})
```

- [ ] **Step 2: Vérifier l'échec**

Run: `pnpm vitest run apps/web/src/screens/PlayerLive.qna.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implémenter `PlayerQna` sur le modèle de `PlayerWordcloud`, avec une `textarea` de 200 caractères, et compléter les aiguillages de `PlayerLive`**

Le libellé du champ est « Ta proposition », le bouton « Envoyer », le titre du vote « Choisis jusqu'à 3 propositions » et le bouton de vote « Valider ». Toucher une ligne coche ou décoche, à la façon du sondage multiple.

- [ ] **Step 4: Vérifier le succès**

Run: `pnpm vitest run apps/web/src/screens/PlayerLive`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/web/src
git commit -m "feat(joueur): saisie et vote sur le téléphone"
```

### Task 8: Grand écran

**Files:**
- Create: `apps/web/src/ui/qna/BigQna.tsx`, `apps/web/src/ui/qna/pagination.ts`, `apps/web/src/ui/qna/pagination.test.ts`, `apps/web/src/screens/BigScreen.qna.test.tsx`
- Modify: `apps/web/src/screens/BigScreen.tsx:143,271,480,507,557,767`, `apps/web/src/prototype.css`

**Interfaces:**
- Consumes: `qna:screen` (tâche 4).
- Produces: `BigQna({ prompt, view, pin }: { prompt: string; view: QnaScreenView | null; pin: string })`, et `pageForCursor(cursor: number, pageSize: number): number`, `QNA_PAGE_SIZE = 8`, `QNA_PAGE_ROTATION_MS = 8000`.

- [ ] **Step 1: Écrire les tests qui échouent dans `BigScreen.qna.test.tsx` et `pagination.test.ts`**

`collect` direct : les textes, le pseudo si présent, le compteur. `collect` validé : seulement le grand nombre et « propositions reçues ». `prepare` : « La saisie est terminée », « Le vote va bientôt commencer », sans liste. `vote` : liste numérotée, « Page 1 sur 3 », « 87 votants sur 120 », aucun nombre de votes, et passage à la page 2 après 8 s avec des minuteurs simulés. `ranking` : ordre reçu, « 51 votes » et « 1 vote », la ligne en cours marquée `aria-current="true"`, les lignes précédentes portant la classe `is-done`, et page calculée par `pageForCursor(9, 8) === 1` sans rotation automatique. Un texte de 200 caractères sans espace reçoit `overflow-wrap: anywhere` via la classe `.big-qna__text`, dont la règle CSS est vérifiée dans `prototype.css`.

- [ ] **Step 2: Vérifier l'échec**

Run: `pnpm vitest run apps/web/src/screens/BigScreen.qna.test.tsx apps/web/src/ui/qna/pagination.test.ts`
Expected: FAIL

- [ ] **Step 3: Implémenter `BigQna` et le brancher à côté de `renderWordcloud`, en masquant le chrono en `prepare` et `ranking`**

Respecter les thèmes de `apps/web/src/theme/` et les primitives de `apps/web/src/motion/`. Les lignes de `BigQna` utilisent les jetons de thème, jamais de couleur en dur.

- [ ] **Step 4: Vérifier le succès**

Run: `pnpm vitest run apps/web/src/screens/BigScreen apps/web/src/ui/qna`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/web/src
git commit -m "feat(grand-écran): affichage de la saisie, du vote et du classement"
```

### Task 9: Campagne de charge et vérification finale

**Files:**
- Modify: `apps/server/charge/charge.mjs`, `apps/server/charge/joueurs.mjs`, `apps/server/charge/scenarios.mjs`, `apps/server/charge/campagne.mjs`, `docs/charge/README.md`
- Create: `docs/charge/2026-11-XX-questions-de-la-salle.md` (date du passage)

**Interfaces:**
- Consumes: événements de la tâche 4.
- Produces: option `--qna` de `charge.mjs`, scénario `qna: [{ libelle: 'qna640', joueurs: 640, parties: 1, cadence: 25, essais: 2, qna: true }]`.

- [ ] **Step 1: Ajouter le mode `--qna` au générateur**

Le quiz contient une seule question `qna` (`readingTime: 0`, `timeLimit: 30`, mode direct, `voteTimeLimit: 30`). Chaque joueur envoie une proposition unique de 200 caractères dans la plage `PLAGE_REPONSE_MS`, puis vote pour 3 propositions à la réception de `qna:step` en étape `vote`. L'hôte enchaîne `host:qnaCloseCollect`, `host:qnaKeepFirst`, `host:qnaOpenVote`, `host:qnaCloseVote`, `host:next`. `receptions` enregistre la réception de la liste, avec `index: 0`, de sorte que `diffusionMs` mesure l'envoi unique. `reponseMs` couvre les envois et les votes. `erreurs.reponseRefusee` compte les refus. Les critères de `stats.mjs` sont inchangés, sauf `toutesReponses`, adapté pour attendre `rejoints * 2` acquittements acceptés. `campagne.mjs` transmet `--qna` et une seule question quand le passage porte `qna: true` (au lieu de la constante `QUESTIONS`).

- [ ] **Step 2: Vérifier le générateur à petite échelle**

Run: `pnpm --filter @splootlabs/server charge -- --qna --joueurs 20 --questions 1 --libelle essai` sur une pile locale de `docker-compose.charge.yml`.
Expected: verdict `reussi`, zéro erreur, 40 acquittements.

- [ ] **Step 3: Lancer la campagne**

Run: `pnpm --filter @splootlabs/server charge:campagne -- --scenario qna`
Expected: `qna640` réussi deux fois sur deux. Le lag serveur p99 reste sous 200 ms et la réponse p95 sous 300 ms.

Si un passage échoue, ne pas ajuster les seuils. Réduire `QNA_MAX_VOTE_ITEMS`, puis `QNA_MAX_TEXT_LENGTH`, rejouer, et consigner chaque essai. Si 20 propositions échouent encore, s'arrêter et signaler à l'utilisateur que le repli prévu par la spec, le vote par numéro, est nécessaire.

- [ ] **Step 4: Écrire les résultats dans `docs/charge/`**

- [ ] **Step 5: Vérifier l'ensemble**

Run: `pnpm check && pnpm typecheck && pnpm build && pnpm test`
Expected: tout passe, aucune erreur de formatage.

- [ ] **Step 6: Jouer le parcours dans un navigateur**

Lancer l'application avec le skill `run`. Jouer un trimestriel en mode validé et anonyme avec un écran, un animateur et deux téléphones, puis une formation en mode direct non anonyme. Vérifier les quatre temps, une reconnexion du grand écran pendant la saisie, le rapport et l'export. Consigner toute anomalie sans la masquer.

- [ ] **Step 7: Commit**

```bash
git add apps/server/charge docs/charge
git commit -m "test(charge): scénario des questions de la salle à 640 joueurs"
```
