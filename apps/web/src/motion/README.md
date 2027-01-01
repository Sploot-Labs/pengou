# Couche motion — comment ajouter une animation / un son / une vidéo

## Ajouter un effet à un moment EXISTANT

Éditer `registry.ts` : une entrée `cue → { animation?, sound?, media?, reducedMotion? }`.
Aucun écran à toucher.

## Ajouter un NOUVEAU moment

1. Ajouter le nom au type `Cue` (`cues.ts`) — optionnel (l'union est ouverte).
2. Émettre depuis l'écran : `const cue = useCue(); cue('mon.moment')` ou `<Cue on="mon.moment" when={…} />`.
3. Enregistrer son effet dans `registry.ts`.

## Sons

- Catalogue des clés + libellés dans `sound/sounds.ts`. Chaque clé a une recette
  synthétisée en Web Audio dans `sound/synth.ts`.
- Certaines clés sont jouées depuis un fichier enregistré, déclaré dans
  `sound/samples.ts` (fichier MP3 dans `sound/samples/`, provenance et licence
  dans `sound/samples/SOURCES.md`). Leur recette synthétisée sert alors de repli
  si le fichier ne se charge pas.
- Ajouter un son = ajouter une clé au catalogue et sa recette dans `synth.ts`,
  puis le référencer depuis `registry.ts`. Pour le jouer depuis un fichier,
  ajouter aussi le fichier et son entrée dans `samples.ts` (licence CC0 de
  préférence, le dépôt étant public, et une ligne dans `SOURCES.md`).
- One-shots via `sound.play(clé)` (le moteur de cues) ; boucles (ambiance
  lobby) via `sound.loop(clé)` / `sound.stop(clé)` directement dans l'écran.

## Vidéos

- `apps/web/public/media/<src>.mp4` (fallback dégradé si absent).

## Règles

- Ne JAMAIS importer `framer-motion`, le canvas ou Web Audio hors de `motion/`
  (garde : `architecture.test.ts`).
- Toute animation est `aria-hidden` et jamais le seul porteur d'info.
- Le visuel est coupé en reduced-motion ; le son passe par défaut (configurable
  par cue via `reducedMotion`).
- Le son est opt-in : `sound.unlock()` sur un geste utilisateur avant toute lecture.

## Décor (ciel, aurore, banquise)

`<Scenery ambiance="…" ice="none|dark|light" />` se place derrière le contenu, en sombre seulement.
Pour ajouter une ambiance :

1. L'ajouter au type `Ambiance` et à `AMBIANCES` (`scenery/ambiances.ts`) : deux teintes et une force.
2. Lancer `ambiances.test.ts` : si le blanc passe sous 4,5:1 sur la teinte la plus claire, baisser la force.
3. La choisir dans `screens/gameAmbiance.ts` (jeu) ou `theme/AdminScenery.tsx` (administration).

Garder le composant monté quand l'ambiance change, pour le fondu. La glace claire ne porte jamais de
texte : réserver `--ice-low` ou `--ice-high` sous le contenu. Le ciel est peint une fois par ambiance,
puis seulement déplacé par `transform` : ne pas ajouter de filtre ni de redessin en boucle.

## Thèmes

`<ThemeProvider theme="app"|"scene" scheme?="light"|"dark">`. Ajouter un thème =
un bloc `[data-theme="x"]` dans `theme/themes.css`.
