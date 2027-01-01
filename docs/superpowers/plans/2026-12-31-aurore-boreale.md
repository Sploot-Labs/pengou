# Aurore boréale Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rendre le thème sombre de Pengou plus joyeux (palette indigo, cartes colorées, aurore qui suit le jeu) avec un fond unique sur le grand écran, nuage de mots compris.

**Architecture:** Lot 1 : palette et composants, en CSS et dans les écrans existants. Lot 2 : un composant `Scenery` dans `motion/scenery/`, placé derrière le contenu, piloté par une ambiance que deux fonctions pures déduisent de la phase de jeu.

**Tech Stack:** React, CSS sans préprocesseur, canvas 2D, Vitest et Testing Library, Biome.

**Spec:** `docs/superpowers/specs/2026-12-31-aurore-boreale-design.md`

## Global Constraints

- Tous les chemins `src/` sont relatifs à `apps/web/`. Lancer les tests depuis la racine du dépôt : `npx vitest run <chemins>`.
- Aucune nouvelle dépendance. `getContext`, framer-motion et Web Audio restent dans `src/motion/` (`architecture.test.ts`).
- Ne pas modifier `--ans-*`, `--gold`, `--silver`, `--bronze`, le logo, la palette claire, ni `ui/wordcloud/layout.ts`.
- Décor visible en sombre seulement, `aria-hidden="true"`, `pointer-events: none`, sans filtre ni `requestAnimationFrame`.
- Contrastes : 4,5:1 pour le texte courant, 3:1 pour le grand texte et les mots du nuage, contre le pire cas de l'aurore.
- Toute chaîne ajoutée passe par `t()` avec ses traductions `en` et `es` dans `src/i18n/catalog/`.
- Typographie des textes, commentaires, commits et PR : pas de tiret cadratin ni demi-cadratin, pas de gras, apostrophe droite, guillemets français, pas de point médian.
- Commits et titres de PR conventionnels, en français. Avant chaque commit : `pnpm check`, `pnpm typecheck` et les tests de la tâche.
- Lot 1 sur `feat/theme-indigo`, lot 2 sur `feat/aurore-boreale`, chacun créé depuis `origin/main` à jour (le lot 2 après la fusion du lot 1).
- Laisser de côté les deux fichiers non suivis `2026-12-26-connexion-google*`.

## Review Focus

1. Salon avec 60 joueurs en 1280 × 720 : la banquise s'abaisse, aucun pseudo n'est posé sur la glace claire (tâche 8).
2. Phases enchaînées en moins d'une seconde : une seule aurore reste après le fondu, celle de la dernière phase (tâche 6).
3. Système en sombre avec « Thème clair » choisi, et l'inverse : le décor suit le choix de l'utilisateur, pas le système (tâche 6).
4. Canvas indisponible ou contexte nul : l'écran s'affiche sur fond uni, sans erreur (tâche 6).
5. Titre de quiz de 200 caractères ou quiz de 0 ou 1 question : le bandeau de la carte reste lisible et accordé (tâche 3).

---

## Lot 1 : palette, cartes et nuage transparent

### Task 1: Palette indigo

**Files:**
- Create: `src/theme/contrast.ts`, `src/theme/palette.test.ts`
- Modify: `src/theme/pengou-primitives.css` (deux blocs sombres), `src/theme/themes.css` (`[data-scheme="dark"]` et `[data-theme="scene"]`), `src/prototype.css`, `apps/web/index.html`

**Interfaces:**
- Produces: `type Rgb = [number, number, number]` ; `parseHex(hex: string): Rgb` ; `composite(top: Rgb, bottom: Rgb, alpha: number): Rgb` ; `contrast(a: Rgb, b: Rgb): number` (formule WCAG 2).

- [ ] **Step 1: Créer la branche** depuis `origin/main` et y committer la conception et ce plan (`docs(theme): conception et plan de l'aurore boréale`).
- [ ] **Step 2: Écrire les tests.** Lire les CSS comme le fait `themes.test.ts`.
  - `contrast(parseHex('#ffffff'), parseHex('#000000'))` vaut 21 ; `composite([255,255,255], [0,0,0], 0.5)` vaut 127,5 sur chaque canal.
  - Les trois blocs sombres des primitives déclarent les mêmes valeurs, dont `--pengou-bg: #121a48`, `--pengou-surface: #232e6d`, `--pengou-surface-2: #1b2559`, `--pengou-line: #4555a6`, `--pengou-text: #ffffff`, `--pengou-muted: #c5cff7`, `--pengou-ink: #ffffff`.
  - Le bloc `scene` déclare `--stage: #121a48`, `--stage-2: #0c1236`, `--surface: #232e6d`, `--surface-2: #1b2559`, `--line: #4555a6`, `--ink-dim: #c5cff7`, `--brand: #35cbec`, `--brand-2: #9a8bff`, `--accent: #ff8a52`, et son fond est `var(--stage)`.
  - Texte secondaire, `--brand` et `--ghost-ink` : au moins 4,5 sur fond et sur surface. `--ghost-line` : au moins 3 sur les deux. `--danger` : au moins 4,5 sur surface. `--stage` sur `--brand` : au moins 4,5.
  - `prototype.css` ne contient plus `background: #0b2545`, `background: #12305a` ni `background: #0e2a4f`.
- [ ] **Step 3: Vérifier l'échec.** `npx vitest run apps/web/src/theme` : échec sur les valeurs.
- [ ] **Step 4: Appliquer la palette.**
  - Ajouter la primitive `--pengou-deep` (`#0c1236` en sombre, `#f0f7fc` en clair, soit la valeur actuelle de `--stage-2`) et y brancher `--stage-2` dans le thème `app`.
  - Passer `--ghost-line` à `#4fa3bd` et `--danger` à `#ff7d70` en sombre et en scène : les valeurs actuelles tombent à 2,7 et 4,46 sur la nouvelle surface.
  - Dans `prototype.css`, remplacer les fonds bleu nuit par `--stage`, `--surface`, `--surface-2` ou `--stage-2` selon leur rôle, et `#1f4778` par `--line`. Garder ces teintes quand elles servent d'encre sur un aplat clair. Laisser le nuage à la tâche 2.
  - `theme-color` : `#121A48`. Vérifier que rien ne pose du texte blanc sur `--brand` (1,9:1) : ces encres passent à `var(--stage)`.
- [ ] **Step 5: Vérifier.** `npx vitest run apps/web/src/theme` : succès.
- [ ] **Step 6: Commit** `feat(theme): palette sombre indigo`.

### Task 2: Nuage de mots sans cadre

**Files:**
- Modify: `src/prototype.css` (`.bigcloud*`), `src/ui/wordcloud/BigWordCloud.test.tsx`

**Interfaces:**
- Consumes: `parseHex`, `composite`, `contrast` (tâche 1).

- [ ] **Step 1: Écrire les tests** sur le contenu de `prototype.css` : les règles `.bigcloud` et `.bigcloud__stage` n'ont ni `background` ni `border-radius` ; `.bigcloud__stage::before` et `bigcloud-twinkle` n'existent plus ; la règle `[data-small="true"]` a `opacity: 0.85` ; chacune des sept `--wc-text`, composée à 0,85 sur `#121a48`, y garde au moins 3:1.
- [ ] **Step 2: Vérifier l'échec.** `npx vitest run apps/web/src/ui/wordcloud`.
- [ ] **Step 3: Retirer** fonds, étoiles, arrondi et animation. Passer `.bigcloud__empty` à `var(--ink-dim)`. Ne pas toucher aux dimensions ni à `overflow`.
- [ ] **Step 4: Vérifier.** `npx vitest run apps/web/src/ui/wordcloud apps/web/src/screens/BigScreen.wordcloud.test.tsx` : succès.
- [ ] **Step 5: Commit** `fix(nuage): même fond que les questions`.

### Task 3: Cartes de l'accueil et bouton de lancement

**Files:**
- Modify: `src/ui.tsx`, `src/prototype.css`, `src/screens/{Home,HostEditor,HostLive,Library,LibraryPreview,Demo}.tsx`, `src/i18n/catalog/host.ts`
- Test: `src/screens/Home.test.tsx`, `src/theme/palette.test.ts`, tests existants des autres écrans

**Interfaces:**
- Produces: `ButtonVariant` gagne `'play'`, classe `ab-button--play` ; rôle CSS `--play-ink: #0b2545` dans `app` et `scene`.

- [ ] **Step 1: Écrire les tests.**
  - `Home` : chaque carte a un `.home-card__band` qui contient le nombre de questions (« 0 questions », « 1 question », « 12 questions », selon `formatQuestionCount`) ; `.home-card__meta` contient « Modifié le » sans le mot « question ».
  - « Lancer » (accueil), « Lancer la partie » (éditeur et pilotage), « Relancer une partie », « Jouer maintenant » (liste et aperçu) et « Lancer la démonstration » portent `ab-button--play`. Aucun autre bouton de ces écrans ne la porte.
  - La mascotte (`.ab-mascot`) est dans `.home-hero`, et dans l'état vide de « Mes quiz ».
  - `--play-ink` sur `--accent` : au moins 4,5 dans les palettes claire, sombre et scène.
- [ ] **Step 2: Vérifier l'échec.** `npx vitest run apps/web/src/screens/Home.test.tsx apps/web/src/theme`.
- [ ] **Step 3: Écrire la variante `play`** : aplat `--accent`, encre `--play-ink`. Sa règle garde une seule classe pour que l'état `aria-disabled` l'emporte (voir le commentaire de `.ab-button--primary`).
- [ ] **Step 4: Refaire la carte.** Bandeau de 76 px, fond `--ans-<forme>`, encre `--ans-<forme>-ink`, `AnswerShape` de 92 px débordant en haut à droite, nombre de questions en bas à gauche. Il remplace `.home-card__glyph`. Nouvelle chaîne `Modifié le {date}` : `Edited on {date}` et `Modificado el {date}` ; supprimer l'ancienne si plus rien ne l'utilise. Le titre garde sa limite à deux lignes. Mascotte de 110 px près de « Bonjour », 150 px dans l'état vide, où elle remplace `.home-empty-motif`.
- [ ] **Step 5: Vérifier.** `npx vitest run apps/web/src/screens apps/web/src/i18n` : succès.
- [ ] **Step 6: Commit** `feat(accueil): cartes colorées et bouton de lancement corail`.

### Task 4: Écrans d'entrée en carte

**Files:**
- Modify: `src/prototype.css` (`.join-card`, `.join-field > label`), `src/screens/Login.tsx`, `src/screens/Signup.tsx`
- Test: `src/screens/Login.test.tsx`, `src/screens/Signup.test.tsx`

- [ ] **Step 1: Écrire les tests** : la connexion et l'inscription affichent une seule `.ab-mascot`, hors du formulaire ; la règle `.join-field > label` ne contient plus `text-transform` ni `letter-spacing`.
- [ ] **Step 2: Vérifier l'échec** sur ces deux fichiers.
- [ ] **Step 3: Styler `.join-card`** : fond `--surface`, bordure `--line`, rayon `--radius-lg`, marge intérieure 28 px (20 px sous 400 px). `.join-screen:has(.join-card)` passe à 430 px de large. Champs sur `--stage-2`, libellés en `--font-body` 700. Tous les écrans d'entrée utilisent déjà `.join-card` ; `AcceptInvitation`, bâti sur `.ab-shell`, place son contenu dans une `.join-card` centrée. Les états de chargement et d'erreur, sans `.join-card`, ne changent pas.
- [ ] **Step 4: Poser la mascotte** (180 px) au-dessus de la carte, chevauchement de 30 px, sans recouvrir de texte.
- [ ] **Step 5: Vérifier.** `npx vitest run apps/web/src/screens` : succès.
- [ ] **Step 6: Commit** `feat(connexion): formulaires en carte et mascotte`.

### Task 5: Contrôle visuel et PR du lot 1

- [ ] **Step 1: Capturer** avec Chrome sans interface, dans le dossier temporaire de la session : accueil, connexion, éditeur, bibliothèque, rapport, réglages en clair et en sombre ; question, nuage en direct et révélé en 1280 × 720 et 1920 × 1080 ; verdicts du joueur à 390 px. Regarder chaque image et corriger.
- [ ] **Step 2: Lancer** `pnpm check`, `pnpm typecheck`, `pnpm build` et `npx vitest run apps/web` : tout passe.
- [ ] **Step 3: Montrer les captures à l'utilisateur**, puis, avec son accord, publier la branche et ouvrir la PR `feat(theme): palette indigo et nuage de mots sans cadre`.

---

## Lot 2 : aurore et banquise

### Task 6: Composant Scenery

**Files:**
- Create: `src/motion/scenery/ambiances.ts`, `paintAurora.ts`, `Scenery.tsx`, `scenery.css`, et leurs tests `ambiances.test.ts`, `paintAurora.test.ts`, `Scenery.test.tsx`
- Modify: `src/motion/index.ts`, `src/tokens.css`, `src/theme/themes.css`

**Interfaces:**
- Consumes: `Rgb`, `parseHex`, `composite`, `contrast`.
- Produces:
  - `type Ambiance = 'home' | 'work' | 'entry' | 'lobby' | 'question' | 'reveal' | 'podium'`
  - `AMBIANCES: Record<Ambiance, { colors: [string, string]; strength: number }>`
  - `auroraPixels(ambiance: Ambiance, width: number, height: number): Uint8ClampedArray` (RGBA, pure)
  - `<Scenery ambiance={Ambiance} ice={'none' | 'dark' | 'light'} iceLevel?={'low' | 'high'} penguins?={boolean} />`

- [ ] **Step 1: Écrire les tests.**
  - `AMBIANCES` reprend les teintes et forces du tableau de la conception : `home` et `work` 0,30 ; `entry` 0,50 ; `lobby` 0,46 ; `question` 0,38 ; `reveal` et `podium` 0,42.
  - Pour chaque ambiance, l'alpha maximal de `auroraPixels(a, 360, 180)` ne dépasse pas `strength * 255` arrondi au supérieur.
  - Contre chacune des deux teintes composées à pleine force sur `#121a48` : blanc au moins 4,5 partout ; `#c5cff7` au moins 4,5 pour `home`, `work` et `question` ; les sept couleurs du nuage à 0,85 au moins 3 pour `question`.
  - Le décor a `aria-hidden="true"` et aucun texte. Contexte canvas nul : rendu sans erreur.
  - Trois changements d'ambiance en 300 ms (horloge simulée) : après 1 000 ms, un seul `canvas`, avec `data-ambiance` égal à la dernière. En mouvement réduit : un seul `canvas` tout de suite.
  - `scenery.css` masque le décor sous `[data-theme="app"]`, le montre avec `html[data-scheme="dark"]`, et avec le système sombre seulement si `html` n'a pas `data-scheme="light"`.
- [ ] **Step 2: Vérifier l'échec.** `npx vitest run apps/web/src/motion/scenery`.
- [ ] **Step 3: Écrire `auroraPixels`.** Deux voiles à bord inférieur ondulé, fondus vers le haut, comme `aurora()` dans la maquette. Point décisif : ne pas additionner les voiles. Pour chaque pixel, avec les alphas `a1` et `a2`, l'alpha final est `max(a1, a2)` et la couleur la moyenne des teintes pondérée par `a1` et `a2`. C'est ce plafond qui garantit les contrastes à ces forces.
- [ ] **Step 4: Écrire `Scenery`.** Calque `position: fixed; inset: 0; z-index: -1` ; `isolation: isolate` sur `.prototype-root` et `[data-theme="scene"]`. Étoiles en dégradés CSS. Canvas de 360 × 180 peint une fois par ambiance avec `putImageData`, étiré sur 72 % de la hauteur, dérive de 16 s par `transform`. Fondu d'une seconde entre l'ancien canvas et le nouveau. Pour `work`, calque `absolute` en haut de page, 260 px de haut, masqué en fondu vers le bas. Banquise à deux plans par `clip-path` : sombre `#1d2966` et `#28377d`, claire `#9fd3e6` et `#ddf3fa` ; hauteur 12 % (`high`) ou 7 % (`low`). Manchots repris de `WaddlePenguin`, extrait dans `src/motion/scenery/WaddlePenguin.tsx` et réutilisé par `PlayerLive`.
- [ ] **Step 5: Vérifier.** `npx vitest run apps/web/src/motion` : succès, garde d'architecture comprise.
- [ ] **Step 6: Commit** `feat(decor): aurore, étoiles et banquise`.

### Task 7: Décor de l'administration

**Files:**
- Create: `src/theme/AdminScenery.tsx`, `src/theme/AdminScenery.test.tsx`
- Modify: `src/AppShell.tsx`, `src/prototype.css` (`.ab-shell__header`)

**Interfaces:**
- Consumes: `Scenery`, `Ambiance`.
- Produces: `adminAmbiance(pathname: string): 'home' | 'work' | 'entry' | null` ; `<AdminScenery />`, monté une fois dans `AppShell`.

- [ ] **Step 1: Écrire les tests** de `adminAmbiance` : `/` donne `home` ; `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/demo`, `/oauth/consent`, `/invitations/x`, `/avis/x`, `/desinscription/x` donnent `entry` ; `/quizzes/x`, `/library`, `/sessions/x`, `/workspace`, `/account`, `/access`, `/credits`, `/docs/api` donnent `work` ; `/host/x`, `/join`, `/play`, `/screen/x` et une adresse inconnue donnent `null`. Avec `null`, aucun décor n'est rendu.
- [ ] **Step 2: Vérifier l'échec.** `npx vitest run apps/web/src/theme/AdminScenery.test.tsx`.
- [ ] **Step 3: Écrire le composant** avec `useLocation`. Banquise sombre pour `home` et `entry`, aucune pour `work`. L'écran des nouvelles conditions s'affiche à l'adresse demandée : il garde l'ambiance de cette adresse. En sombre, l'en-tête passe à `--stage-2` à 80 % ; réserver 120 px en bas de l'accueil et des écrans d'entrée. Sur `entry`, tout texte secondaire hors de la carte passe en `--ink-strong`.
- [ ] **Step 4: Vérifier.** `npx vitest run apps/web/src/theme apps/web/src/screens` : succès.
- [ ] **Step 5: Commit** `feat(admin): aurore discrète sur toutes les pages`.

### Task 8: Décor du grand écran

**Files:**
- Create: `src/screens/gameAmbiance.ts`, `src/screens/gameAmbiance.test.ts`, `src/screens/BigScreen.scenery.test.tsx`, `src/ui/lobbyIce.ts`, `src/ui/lobbyIce.test.tsx`
- Modify: `src/screens/BigScreen.tsx`, `src/prototype.css`, `src/motion/primitives/Confetti.tsx`

**Interfaces:**
- Consumes: `Scenery`, `Ambiance`, `isScoredType` de `@splootlabs/quiz`.
- Produces: `bigScreenAmbiance(phase, questionType: string | null): Ambiance` ; `useLobbyIce(key: unknown): { ref: (el: HTMLElement | null) => void; level: 'low' | 'high' }`.

- [ ] **Step 1: Écrire les tests.**
  - `bigScreenAmbiance` : `lobby` donne `lobby` ; `reading`, `question` et `scoreboard` donnent `question` ; `podium` donne `podium` ; `reveal` donne `reveal` pour `mcq`, et `question` pour `wordcloud`, `poll`, `qna` et `null`.
  - `BigScreen` : le nœud `.scenery` est le même objet DOM du salon à la révélation, et il est hors de `.big-phase-layer`. Un nuage garde `data-ambiance="question"` à la révélation.
  - `useLobbyIce` : `high` par défaut ; `low` quand `scrollHeight` dépasse la hauteur de fenêtre au niveau haut ; retour à `high` quand la liste raccourcit. Avec 60 joueurs, aucun manchot n'est rendu.
- [ ] **Step 2: Vérifier l'échec** sur ces trois fichiers.
- [ ] **Step 3: Brancher le décor** dans `BigScreen`, frère de `PhaseTransition`. Banquise claire, `high` au salon et au podium, `low` ailleurs, manchots au salon et au podium. `useLobbyIce` mesure toujours au niveau haut avant de choisir, sur le modèle de `fitToScreen`, pour ne pas osciller. La hauteur de glace est réservée en marge basse de `.big-screen`, donc prise en compte par `useFitToScreen`.
- [ ] **Step 4: Poser panneaux et pastilles.** `.big-live__prompt` sur `--stage-2`, rayon `--radius-lg`, sans le halo `::before`. L'en-tête du nuage garde ses 112 px. `.big-live__answered`, `.big-auto-countdown`, `.big-join-reminder`, `.big-lobby__tagline`, `.big-lobby__proof`, `.big-lobby__empty` en pastille `--stage-2`. Classement complet et crédits du podium dans un panneau `--stage-2`. Confettis : `#ff8a52`, `#ffd15e`, `#35cbec`, `#ff9ec4`.
- [ ] **Step 5: Vérifier.** `npx vitest run apps/web/src/screens apps/web/src/ui` : succès.
- [ ] **Step 6: Commit** `feat(grand-ecran): le ciel suit la partie`.

### Task 9: Décor du joueur et du pilotage

**Files:**
- Modify: `src/screens/gameAmbiance.ts`, `src/screens/{PlayerLive,Join,HostLive}.tsx`, `src/prototype.css`
- Test: `src/screens/gameAmbiance.test.ts`, `src/screens/PlayerLive.arcade.test.tsx`, `src/screens/Join.test.tsx`

**Interfaces:**
- Produces: `playerScenery(phase): { ambiance: Ambiance; ice: 'none' | 'light' }`.

- [ ] **Step 1: Écrire les tests** : `waiting` donne `lobby` sans banquise ; `reading`, `question`, `answered` et `result` donnent `question` avec banquise ; `podium` donne `podium` avec banquise. Aucune phase ne donne `reveal`. « Rejoindre » a l'ambiance `lobby` et une banquise sombre ; le pilotage a `question`, banquise basse, sans manchots. Les règles `.player-verdict--rate` et `--timeout` n'ont plus de `background` ; `--juste` garde `#ddf3fa`.
- [ ] **Step 2: Vérifier l'échec** sur ces fichiers.
- [ ] **Step 3: Brancher les trois écrans.** Réserver la hauteur de glace en bas de `.player-screen` et de `.hostlive-shell`. Énoncé du joueur sur un panneau `--stage-2`. Textes secondaires de « Rejoindre » et de l'attente en `--ink-strong`. Le verdict « juste », en plein cadre, couvre aussi la réserve de glace.
- [ ] **Step 4: Vérifier.** `npx vitest run apps/web/src/screens` : succès.
- [ ] **Step 5: Commit** `feat(joueur): aurore sur le téléphone et le pilotage`.

### Task 10: Contrôle visuel et PR du lot 2

- [ ] **Step 1: Capturer** les écrans de la tâche 5 et chaque phase du grand écran dans les deux formats, plus : salon à 0, 8 et 60 joueurs, énoncé de 300 caractères avec quatre réponses et image en 1280 × 720, podium avec classement complet, joueur à 360 et 390 px, chaque page d'administration en sombre, et le mouvement réduit. Critères : aucun défilement nouveau sur le grand écran, aucun texte sur la glace claire, nuage sans bord visible.
- [ ] **Step 2: Mesurer** dans Chrome, processeur ralenti six fois, l'écran joueur pendant 10 s : aucun redessin du canvas après le montage et aucune tâche de plus de 50 ms due au décor.
- [ ] **Step 3: Documenter** dans `src/motion/README.md` comment ajouter une ambiance.
- [ ] **Step 4: Lancer** `pnpm check`, `pnpm typecheck`, `pnpm build` et `npx vitest run apps/web` : tout passe.
- [ ] **Step 5: Montrer les captures à l'utilisateur**, puis, avec son accord, publier et ouvrir la PR `feat(theme): aurore boréale`. L'essai sur vidéoprojecteur et téléphone modeste, par l'utilisateur, précède la mise en production.
