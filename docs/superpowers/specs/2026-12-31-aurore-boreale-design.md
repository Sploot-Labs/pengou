# Thème sombre « aurore boréale » : conception

Date : 2026-12-31. Statut : validée par l'utilisateur le 2026-12-31.

## Intention

Le thème sombre est jugé triste, dans l'administration comme pendant le quiz. L'utilisateur le veut plus joyeux, sympathique et vivant. Aujourd'hui l'administration est un aplat presque noir où les cartes se détachent à peine du fond (contraste d'environ 1,1:1), et la partie retombe sur un aplat bleu nuit entre ses temps forts.

Deux directions ont été maquettées. L'utilisateur a choisi l'aurore boréale, avec une demande : que le fond du nuage de mots soit le même que celui des questions, pour ne plus paraître « cassé ».

Référence de rendu : la maquette https://claude.ai/artifact/2cFJtZatiXybSpuBE6PAZU, direction 2. Son code est jetable, ses couleurs et ses dosages font foi. Ses mises en page sont approchées : celles de l'application priment.

## Objectifs

1. Une palette sombre indigo, plus lumineuse, avec des surfaces nettement détachées du fond.
2. Un décor commun (étoiles, aurore, banquise), discret dans l'administration, généreux pendant la partie, dont la teinte suit le moment du jeu.
3. Un seul fond continu sur le grand écran, nuage de mots compris.

## Ce qui ne change pas

- Les couleurs, formes et encres des réponses (`--ans-*`), les couleurs du podium (réservées au classement) et le logo.
- Le déroulement du jeu, les textes de l'interface et le placement des mots dans le nuage.
- La palette du thème clair et son absence de décor. La scène de jeu reste sombre quel que soit le schéma choisi.
- L'écran joueur « juste » (glace claire en plein cadre) et la banquise du salon joueur, déjà réussis.

À éviter : un décor qui gêne la lecture au vidéoprojecteur, qui fait chauffer un téléphone, ou qui distrait pendant une question.

## Approches

- Nuit polaire réchauffée : la palette seule. Rapide et sans risque, mais le salon et le podium restent des aplats. Écartée comme cible, gardée comme premier lot.
- Aurore boréale : la palette, plus un décor dosé selon le moment. Plus de travail et une lisibilité à surveiller. Retenue par l'utilisateur.
- Banquise de jour : un jeu en clair. Le plus gros chantier, éblouissant en salle sombre. Non maquettée.

## Palette

| Rôle | Administration sombre et scène |
|---|---|
| fond (`--stage`) | `#121a48` |
| creux (`--stage-2`) | `#0c1236` |
| surface | `#232e6d` |
| surface secondaire | `#1b2559` |
| trait | `#4555a6` |
| texte secondaire | `#c5cff7` |

Le texte principal est blanc. Le cyan, le corail, le jaune, le violet et le vert gardent les valeurs sombres actuelles de l'administration. La scène, qui avait un cyan, un corail et un violet plus ternes, les adopte aussi, comme dans la maquette (choix du concepteur) ; l'encre des boutons et des barres est à revérifier. Les primitives sombres sont écrites à trois endroits (`pengou-primitives.css` deux fois, `themes.css` une fois) et la scène a son propre bloc en dur dans `themes.css` : les quatre sont à modifier ensemble. Les bleus nuit écrits en dur dans `prototype.css` et servant de fond passent aux rôles du thème ; ceux qui servent d'encre sur un aplat clair restent. La couleur `theme-color` de `index.html` suit le nouveau fond.

## Administration

- Accueil : chaque carte de quiz reçoit un bandeau à la couleur de sa forme, avec la forme en grand et le nombre de questions. Ce nombre quitte la ligne du bas, qui ne garde que la date. Le bouton « Lancer » devient corail. Pour les boutons, le corail plein est réservé au lancement d'une partie : il s'applique donc aussi à « Lancer la partie » (éditeur et pilotage de l'hôte), à « Jouer maintenant » dans la bibliothèque et à « Lancer la démonstration ». La variante de bouton doit fonctionner dans les deux thèmes, `app` et `scene`. La mascotte accompagne « Bonjour » et l'état vide de « Mes quiz ».
- Écrans d'entrée (connexion, inscription, mot de passe, démonstration, invitation) : le formulaire est posé sur une carte. La mascotte est posée sur le haut de la carte à la connexion et à l'inscription seulement. Les libellés passent en casse de phrase, sur ces écrans et sur « Rejoindre ».
- Les autres pages autonomes bâties sur `.join-screen` (consentement OAuth, nouvelles conditions, avis par e-mail, désinscription) reçoivent la carte et l'ambiance « entrée », sans mascotte. Les états de chargement et d'erreur ne reçoivent que la palette (choix du concepteur).
- Bandeau, mascotte, carte et bouton corail valent aussi en clair, pour ne pas entretenir deux structures (choix du concepteur). Le décor de ciel et de glace n'existe qu'en sombre.
- En sombre, toutes les pages d'administration ont les étoiles et une aurore discrète en haut, derrière l'en-tête et le titre, pour que le passage de l'accueil à un écran de travail ne fasse pas de rupture (demande de l'utilisateur). Sur les écrans de travail (éditeur, bibliothèque, rapport, réglages, compte, accès API, documentation, crédits), elle s'efface avant le contenu, qui reste sur fond uni, et il n'y a pas de banquise. L'accueil et les écrans d'entrée ont une aurore plus haute et la banquise sombre.

## Décor

Un composant unique, décoratif et caché aux lecteurs d'écran, placé derrière le contenu. Il reçoit une ambiance :

| Ambiance | Où | Teintes de l'aurore | Force | Banquise |
|---|---|---|---|---|
| accueil | accueil | vert et violet | 0,30 | sombre |
| travail | autres pages d'administration | vert et violet | 0,30, limitée au haut de page | aucune |
| entrée | connexion et assimilés | vert et violet | 0,50 | sombre |
| salon | salon grand écran, « Rejoindre », attente du joueur | vert et cyan | 0,46 | claire avec manchots sur le grand écran, sombre sur « Rejoindre », aucune à l'attente du joueur |
| question | lecture, question, classement, écrans joueur en cours de partie | violet et bleu | 0,38 au plus | claire et basse |
| révélation | révélation d'une question notée | vert et vert tendre | 0,42 | claire et basse |
| podium | podium et clôture, fin de partie du joueur | rose et doré | 0,42 | claire, avec manchots sur le grand écran |

Teintes : vert `#3fe0b0`, violet `#8a7bff`, cyan `#35cbec`, bleu `#4f8dff`, vert tendre `#a5f07a`, rose `#ff7fb4`, doré `#ffc46b`.

L'attente du joueur a déjà sa banquise et son manchot : elle ne reçoit que le ciel. Les écrans joueur « raté », « temps écoulé » et « merci » perdent leur fond opaque et laissent voir l'ambiance « question » ; le vert de la révélation n'apparaît pas sur le téléphone, où il contredirait un mauvais résultat.

Le texte ne se pose jamais directement sur la glace claire. Le grand écran réserve en bas la hauteur de la banquise : 12 % au plus au salon et au podium, 7 % ailleurs. Au salon, si les joueurs ne tiennent pas au-dessus, la banquise descend à 7 % et les manchots disparaissent. Le classement complet et les crédits du podium, qui peuvent défiler, sont sur un panneau `--stage-2` (choix du concepteur).

Sur le grand écran, le décor est monté une seule fois, hors de `PhaseTransition` : le ciel reste en place pendant que le contenu change, et passe d'une ambiance à l'autre en fondu d'environ une seconde. Le pilotage de l'hôte garde l'ambiance « question », sans manchots : c'est un écran de travail.

L'aurore est dessinée une fois dans un petit canvas étiré, puis seulement déplacée par transformation CSS. Pas de flou, pas de redessin en boucle. Le canvas vit dans `motion/`, comme l'exige `architecture.test.ts`. Si le canvas n'est pas disponible, il reste le fond uni. Avec `prefers-reduced-motion`, tout est immobile et le changement d'ambiance est immédiat.

Les confettis gardent leur fonctionnement et prennent les accents de la palette (corail, jaune, cyan, rose).

## Nuage de mots

Le cadre du nuage perd son fond, ses étoiles et ses coins arrondis. Il devient transparent et laisse voir le décor commun : la salle voit le même ciel que pour une question à choix, sans rectangle posé dessus. Les dimensions, le placement, les couleurs des mots, la révélation et les pastilles ne changent pas.

À la révélation d'une question sans bonne réponse (nuage, sondage, questions de la salle), le ciel reste sur l'ambiance « question ». Le vert signifie qu'une bonne réponse vient d'être dévoilée, et le nuage, qui reste monté entre les deux phases, ne change pas de fond sous les yeux de la salle.

Les mots sont lus directement sur l'aurore. Leurs sept couleurs doivent garder au moins 3:1 dans le pire cas, y compris les mots peu cités, aujourd'hui atténués à 62 % : si besoin, relever cette opacité, puis baisser la force de l'ambiance « question », qui reste la même pour toutes les questions. Les mots volontairement éteints à la révélation ne sont pas concernés. Le nuage du pilotage hôte suit la palette, sans autre changement.

## Lisibilité

Texte courant à 4,5:1 au moins, grand texte et mots du nuage à 3:1 au moins, calculés contre le point le plus clair de l'aurore. Sur le grand écran, l'énoncé est posé sur un panneau `--stage-2` opaque, qui remplace le halo flou actuel. L'énoncé du nuage reçoit le même panneau dans son en-tête compact, sans en changer la hauteur. Les petits textes posés sur le ciel (compteurs, rappel d'adhésion, compte à rebours) reçoivent un fond `--stage-2` en pastille.

L'ajustement automatique des énoncés longs (`useFitToScreen`) doit continuer à tenir en 1280 × 720 avec le panneau.

## Vérification

Tests automatiques : ambiance attendue par phase et par type de question, décor non remonté d'une phase à l'autre, nuage sans fond propre, contrastes de la palette et des mots contre le pire cas de l'aurore, décor caché aux lecteurs d'écran et immobile en mouvement réduit.

Captures à comparer : accueil, connexion et chaque écran de travail en clair et en sombre, chaque phase du grand écran en 1280 × 720 et 1920 × 1080, nuage en direct et révélé, écrans joueur à 390 px. Essai de l'utilisateur sur un vidéoprojecteur et un téléphone modeste avant la mise en production.

## Livraison

Deux lots, deux PR. Le premier : palette, cartes, écrans d'entrée, corail, et nuage rendu transparent sur le nouveau fond uni. Le second : décor et ambiances, panneaux et pastilles. Le défaut du nuage est donc corrigé dès le premier lot.

## Laissé au réalisateur

Le découpage des composants et leurs noms, la courbe exacte des voiles, la taille des manchots, les arrondis, et l'ajustement fin des forces d'aurore à la baisse si un contraste l'exige. Les captures de la vitrine pengou.fr et de la documentation sont hors périmètre.
