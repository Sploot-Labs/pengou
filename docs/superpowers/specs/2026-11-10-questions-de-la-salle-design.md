# Questions de la salle : conception

Date : 2026-11-10. Statut : validée par l'utilisateur le 2026-11-29.

## Intention

Pengou sert aussi à animer des réunions. Le nuage de mots récolte des mots, le sondage fait choisir entre des options préparées à l'avance. Il manque le moyen de laisser la salle écrire ses propres phrases, puis de faire ressortir celles qui comptent le plus pour elle.

Deux situations ont motivé cette étape. Un animateur de formation en entreprise demande quelles sont les dernières situations qui ont posé souci, et le groupe vote pour choisir celles qu'on traite. Un trimestriel réunit des participants en salle et en ligne : le comex recueille les questions via l'application, sans que leurs auteurs soient identifiés, et y répond en commençant par celles que la salle a le plus plébiscitées.

La valeur tient à trois choses : la parole est libre, y compris face à la direction, l'animateur garde la maîtrise de ce qui s'affiche devant tout le monde, et l'ordre de traitement vient de la salle.

## Objectifs

Une nouvelle étape, créable dans l'éditeur comme un type de question et mélangeable avec les autres dans un même quiz. Elle se déroule en quatre temps : la saisie sur les téléphones, la préparation de la liste par l'animateur, le vote, puis le classement que l'animateur traite dans l'ordre.

Deux modes, choisis à la création. En mode direct, chaque contribution apparaît sur le grand écran dès son arrivée, et l'animateur peut la retirer ensuite. En mode validé, rien n'apparaît avant que l'animateur ait accepté.

Une case « anonyme », choisie à la création. Cochée, rien ne permet de retrouver l'auteur d'une contribution une fois l'étape terminée. Décochée, le pseudo de l'auteur s'affiche à côté de sa contribution sur le grand écran.

Une tenue en charge au niveau de ce que Pengou annonce aujourd'hui, 640 joueurs par partie.

## Non-objectifs

Pas de filtre automatique de contenu : la modération est manuelle, comme pour le nuage de mots.

Pas de points, de bonne réponse ou de classement de joueurs.

Pas de fusion automatique des contributions semblables venant de personnes différentes. L'animateur retire les doublons au tri.

Pas de changement de comportement du nuage de mots et du sondage, y compris sur l'anonymat. Ils gardent le lien entre réponse et joueur en base.

Pas d'ajout de ce type aux paquets de la bibliothèque, comme le sondage.

Pas de réponse écrite aux contributions dans l'application : les réponses se donnent à l'oral.

## Anti-objectifs

Une étape annoncée comme anonyme alors qu'on peut retrouver un auteur, par l'application, l'export, la base ou les journaux après la fin de l'étape.

Un participant qui croit être anonyme alors que son pseudo va s'afficher.

Une contribution retirée par l'animateur qui apparaît ou réapparaît, sur le grand écran, à l'ouverture du vote, après une reconnexion ou dans l'export.

En mode validé, une contribution visible sur le grand écran avant la décision de l'animateur.

Un serveur qui ralentit parce que des arrivées de contributions ou des votes sont diffusés à toute la salle. C'est le défaut que les campagnes de charge ont corrigé trois fois (`docs/charge/2026-10-31-resultats.md`).

Une avance automatique qui ferait quitter le classement pendant que l'animateur le traite.

## Décisions de l'utilisateur

Le déroulé en quatre temps, avec la possibilité pour l'animateur d'écarter des contributions entre la saisie et le vote.

Les deux modes, direct et validé.

Le texte des contributions ne part pas vers les téléphones pendant la saisie et le tri. La liste retenue leur est envoyée une seule fois, à l'ouverture du vote. Le vote se fait ensuite sur le téléphone. L'utilisateur a d'abord envisagé un vote par numéro, sans aucune liste sur le téléphone, par crainte pour les performances, et a retenu l'envoi unique une fois les éléments de charge connus.

Les résultats et les compteurs ne vont qu'au grand écran et à l'animateur.

La case « anonyme » et, quand elle est décochée, le pseudo affiché à côté de la contribution pendant l'étape.

Le classement s'affiche sur le grand écran et l'animateur traite les contributions dans l'ordre.

La maquette basse fidélité du déroulé (`.superpowers/brainstorm/1522-1794298792/content/deroule.html`, non versionnée) a été validée. Cela couvre les points suivants, proposés par le concepteur : l'animateur fait avancer le classement lui-même, le vote dure un temps limité, chacun peut choisir plusieurs contributions, et le grand écran pagine une liste longue.

Le 2026-11-29, l'utilisateur a validé la spécification telle quelle, ainsi que trois arbitrages pris pendant la construction.

La durée de la saisie monte à 600 secondes au plus, comme celle du vote, alors que les autres types restent bornés à 120 secondes (arbitrage R11). Deux minutes pour écrire, sans moyen de prolonger, ne suffisent pas au cas du trimestriel. L'éditeur propose 120 secondes par défaut.

Le critère de réussite du scénario de charge `qna640` est recalculé (arbitrage R13) : le passage attend un acquittement de vote par joueur et autant d'acquittements d'envoi que de joueurs, dans la limite de 500, le plafond de la partie, et seuls les refus dus à ce plafond sont mis à part. Le critère du plan, deux acquittements par joueur, était inatteignable à 640 joueurs avec ce plafond. Les autres scénarios gardent leur critère strict.

« Ouvrir le vote » sans aucune contribution retenue demande une confirmation au lieu d'être désactivé (arbitrage R14) : la spécification prévoit de sauter le vote dans ce cas, et l'animateur doit pouvoir le faire volontairement.

## Contraintes

La saisie, le tri et les votes en cours ne produisent aucune diffusion vers les téléphones. Les mises à jour destinées au grand écran et à l'animateur passent par la room `viewers:<sessionId>` (`viewersRoomName`, `apps/server/src/game-gateway.ts`), de façon agrégée et cadencée, sur le modèle de `wordcloud:update` (environ 500 ms, et seulement si l'état a changé).

L'envoi de la liste aux téléphones est une diffusion unique par étape, à l'ouverture du vote. Un joueur qui rejoint ou se reconnecte pendant le vote la reçoit individuellement.

Les tests de charge actuels n'utilisent que des énoncés très courts (`Question ${i}`, `apps/server/charge/charge.mjs:158`). Le chantier doit ajouter au générateur un scénario avec la saisie simultanée et la liste la plus longue autorisée envoyée à la salle entière, jugé avec les critères de la campagne existante, à 640 joueurs. Si ce scénario échoue, on revoit les plafonds, et en dernier recours on revient à une liste affichée seulement sur le grand écran avec vote par numéro.

Le monorepo, le formatage et la vérification suivent le dépôt : `pnpm typecheck`, `pnpm lint`, `pnpm test`, et le contrôle Biome de la CI. Les textes visibles suivent la typographie du projet : ni tiret cadratin ni demi-cadratin, guillemets « », apostrophe droite.

## État actuel utile

Les types passent par le registre `packages/quiz/src/registry.ts` (`validatePayload`, `validateAnswer`, `playerView`, `isCorrect`, `score`, `scored`). Le type est aussi l'enum Postgres `question_type` (`packages/db/src/schema.ts:22`). Les migrations récentes sont écrites à la main, la dernière est `0023`, avec une entrée dans `meta/_journal.json`.

Le moteur (`packages/game/src/engine.ts`, `state.ts`) ne connaît qu'une phase `question` par question, avec un seul minuteur, et `submitAnswer` n'accepte rien hors de cette phase. Le déroulé en quatre temps demande donc un état supplémentaire, à concevoir. L'état `engine_state` est sauvegardé en base pendant la partie et remis à null au podium. Le rapport de charge signale qu'une déconnexion après le podium peut le réécrire jusqu'à l'éviction, dix minutes plus tard.

Le nuage de mots fournit des modèles à réutiliser : plusieurs envois par joueur, plafond par joueur, diffusion cadencée vers les viewers, retrait par l'hôte conservé dans l'état et en base (`wordcloud_removed`), rejeu à la reconnexion, section dans l'export. Le sondage fournit le vote à choix multiple, l'écran « Vote enregistré », la clôture sans classement de joueurs et la fin de partie « Merci » quand aucune question n'est notée. Son plafond de 6 choix ne convient pas ici.

`answer_record` lie chaque réponse à `player_id` par une contrainte non nulle, et `session_player` conserve le pseudo. Ces tables ne peuvent donc pas recevoir les contributions anonymes.

L'éditeur, `PlayerLive`, `BigScreen`, `HostLive`, `LibraryPreview`, le rapport et l'export ont chacun des aiguillages par type à compléter. L'avance automatique (`scheduleAutoAdvance`) doit être neutralisée pendant cette étape.

## Comportement attendu

### Création

Dans l'éditeur, l'animateur choisit « Questions de la salle », écrit l'énoncé (par exemple « Vos questions pour le comex » ou « Quelles situations vous ont posé souci ? »), choisit le mode, coche ou non « anonyme », et règle les durées de saisie et de vote. Comme l'énoncé peut demander autre chose que des questions, les libellés du téléphone et de l'écran restent neutres (« Ta proposition », « Propositions reçues ») et le type de l'étape ne figure pas dans ce que voit la salle. Choix du concepteur.

La case « anonyme » est cochée par défaut, car l'erreur inverse est la plus grave. Mode validé par défaut, pour la même raison. Choix du concepteur.

### Temps 1, saisie

Le téléphone affiche un champ, un bouton « Envoyer » et la liste de ses propres envois. Il indique dès l'ouverture ce qu'il advient de l'identité : « Ta proposition est anonyme », ou « Ton pseudo sera affiché avec ta proposition ». Chaque texte contient au plus 200 caractères. Un participant envoie au plus 3 contributions. Un texte vide, trop long ou déjà envoyé par la même personne (après normalisation) est refusé avec un message clair. La saisie compte au plus 500 contributions au total, au-delà de quoi les envois sont refusés avec un message. Ces trois valeurs sont des choix du concepteur, ajustables selon le test de charge.

En mode direct, le grand écran affiche les contributions au fil de leur arrivée, avec leur compteur. L'animateur peut en retirer une, qui disparaît immédiatement. En mode validé, le grand écran n'affiche que le compteur des contributions reçues, y compris une fois certaines acceptées, et l'animateur les garde ou les retire au fil de l'eau. Afficher les contributions acceptées dès la saisie reste possible ultérieurement. Choix du concepteur, conforme à la maquette validée.

La saisie se termine au chrono ou quand l'animateur la clôt. Il n'y a pas de clôture automatique quand tout le monde a envoyé quelque chose.

### Temps 2, préparation

Le téléphone remercie et annonce le vote. Le grand écran indique que le vote va commencer. L'animateur voit toutes les contributions avec leur état et décide pour chacune, ses décisions restant modifiables jusqu'à l'ouverture du vote. En mode validé, une contribution sans décision n'est pas retenue, et un bouton « Tout garder » évite de les traiter une à une. En mode direct, elles sont toutes retenues sauf celles retirées. Dans les deux modes, l'animateur passe par cet écran et ouvre le vote d'un clic. Choix du concepteur.

La liste soumise au vote compte au plus 40 contributions. Au-delà, l'animateur doit en retirer ou appeler « Ne garder que les 40 premières » avant d'ouvrir le vote. S'il ne reste aucune contribution retenue, le vote est sauté et on passe à la suite du quiz. Choix du concepteur.

### Temps 3, vote

La liste retenue part une fois vers les téléphones. Le participant choisit jusqu'à 3 contributions, puis valide. Son vote est définitif, comme au sondage, et il voit « Vote enregistré ». Le grand écran affiche la liste numérotée, paginée si besoin, et le compteur de votants. L'animateur voit le même compteur, le temps restant et « Clore le vote ». Le vote se termine au chrono ou par l'animateur, sans clôture automatique. Le plafond de 3 est un choix du concepteur.

### Temps 4, classement

Le grand écran affiche les contributions par nombre de votes décroissant, à égalité dans l'ordre d'arrivée, paginées si besoin. La contribution en cours est mise en avant, celles déjà traitées sont grisées. Sur `HostLive`, l'animateur voit la contribution en cours, avance d'un bouton « Suivante », et peut à tout moment passer à la suite du quiz. Le téléphone invite à regarder l'écran. Aucune avance automatique n'a lieu, et aucun classement de joueurs n'est affiché après l'étape.

### Reconnexion

Le grand écran et l'animateur retrouvent l'état complet du temps en cours. Un participant retrouve ses envois tant que l'étape dure, reçoit la liste si le vote est ouvert, et voit « Vote enregistré » s'il a déjà voté. Un redémarrage du serveur pendant l'étape ne fait rien perdre.

Un joueur exclu par l'animateur ne peut plus envoyer ni voter. Ses contributions restent en place, l'animateur peut les retirer. Choix du concepteur.

## Anonymat et persistance

Quand la case est cochée, la seule chose conservée après l'étape est le texte des contributions retenues et leur nombre de votes, dans un stockage dédié sans aucune référence à un joueur. Aucun `answer_record` n'est créé pour cette étape, y compris pour les votes.

Pendant l'étape, le serveur a besoin d'un lien entre joueur et contributions pour appliquer les plafonds, rejouer ses envois à la reconnexion et empêcher un double vote. Ce lien n'est montré à personne, ni à l'animateur, ni au grand écran, ni dans le rapport. Il est effacé de l'état dès la fin de l'étape, sans attendre le podium, pour ne pas dépendre de la remise à null d'`engine_state` ni de sa réécriture possible après le podium. L'ordre de stockage ne doit pas permettre de le reconstituer, et les journaux ne doivent contenir ni le texte, ni le lien.

Quand la case est décochée, le pseudo est conservé avec la contribution et apparaît dans le rapport et l'export.

Le réglage est figé au lancement de la partie : l'animateur ne peut pas lever l'anonymat en cours de route.

Les contributions retirées ou non retenues ne sont pas conservées après l'étape. Choix du concepteur, qui évite toute trace d'un texte que l'animateur a écarté.

### Limite connue : écritures de l'état non sérialisées

Le magasin persistant (`PersistentSessionStore`, `apps/server/src/persistent-store.ts`) écrit l'état du moteur (`engine_state`) en base sans sérialiser les écritures d'une même session : deux écritures lancées l'une après l'autre peuvent se terminer dans l'ordre inverse (arbitrage R15).

Le cas : pendant une étape anonyme, une écriture de l'état qui porte encore le lien entre joueurs et contributions est en vol au moment où l'étape se termine. Si elle se termine après l'écriture suivante, celle qui a effacé le lien, l'état en base retrouve ce lien. Toute écriture ultérieure l'efface à nouveau. Il ne reste donc en base que si l'étape est la dernière de la partie et que l'écriture en retard survit à celles qui la suivent jusqu'à la fin de partie, soit environ cinq allers-retours avec la base.

Les conséquences : dans ce cas très rare, la promesse d'anonymat n'est pas tenue en base. Le lien n'est montré nulle part, ni à l'animateur, ni au grand écran, ni dans le rapport ou l'export, mais il reste lisible dans `game_session.engine_state` par qui a accès à la base.

Pourquoi ce n'est pas corrigé maintenant : sérialiser les écritures par session touche le chemin chaud de tous les types de question, chaque réponse de chaque partie y passant. Le changement demande une nouvelle campagne de charge pour vérifier qu'il ne dégrade pas la tenue à 640 joueurs. La relecture finale l'a jugé non bloquant au vu de la rareté du cas, et l'utilisateur l'a retenu comme limite connue le 2026-11-29.

## Rapport et export

L'étape sort des statistiques de réussite, comme le sondage et le nuage de mots, et compte comme non notée pour la fin de partie sans podium.

Le rapport de partie affiche pour chaque étape le nombre de contributions, le nombre de votants, et la liste classée avec ses votes. L'export CSV ajoute une section sur le modèle de celle du sondage : rang, texte, votes, et le pseudo si l'étape n'est pas anonyme.

## Laissé au constructeur

La représentation de l'état à plusieurs temps dans le moteur, le nom technique du type, la forme des événements Socket.IO et du payload, le schéma exact du stockage dédié, le nombre de lignes par page sur le grand écran, le comportement des durées si le constructeur juge utile de rapprocher saisie et `timeLimit`, et la forme visuelle dans le respect des thèmes existants (`apps/web/src/theme/`).
