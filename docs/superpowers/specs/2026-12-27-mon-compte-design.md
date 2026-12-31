# Mon compte : menu, export des données et suppression

Date : 2026-12-27. Statut : approuvée le 28 décembre 2026. Plan : `docs/superpowers/plans/2026-12-28-mon-compte.md`.

## Intention

Un hôte doit pouvoir récupérer ses données et supprimer son compte sans écrire à l'éditeur. La demande porte aussi sur l'en-tête, dont les contrôles ont été ajoutés les uns à la suite des autres et se lisent comme une pile de boutons.

La raison de l'export et de la suppression n'a pas été formulée. Ce document suppose qu'il s'agit de tenir en libre-service ce que les CGU et la politique de confidentialité proposent aujourd'hui par e-mail.

## Objectifs, non-objectifs, anti-objectifs

Objectifs : un menu de compte identique sur les écrans de gestion ; une page « Mon compte » ; un export complet et utilisable ; une suppression immédiate qui dit exactement ce qui part et ce qui reste.

Non-objectifs : modifier son nom, son adresse ou son mot de passe ; importer un export ; supprimer un espace sans supprimer son compte ; supprimer automatiquement les comptes inactifs ; retirer les métadonnées des photos ; refondre l'écran de jeu en direct.

Anti-objectifs : effacer le contenu d'une équipe ; supprimer l'unique espace d'une instance auto-hébergée ; laisser des images sur le disque après la disparition de leur espace ; exporter des données auxquelles la personne n'a pas accès.

## Ce qui existe déjà

- `deleteGuest` (`packages/db/src/repos/demo.ts`) supprime un invité de la démonstration et ses espaces dans le bon ordre, sans les images.
- `quiz.owner_id`, `game_session.host_id` et `invitation.invited_by` référencent l'utilisateur sans cascade. Le reste (sessions, adhésions, avis, clés API, autorisations OAuth) part en cascade.
- Retirer un membre laisse ses quiz dans l'espace, toujours à son nom. Les propriétaires et administrateurs voient tout le contenu d'un espace, un membre ne voit que le sien.
- Les images sont dans `MEDIA_DIR/<espace>/`, sans mention de leur auteur.
- Le CSV d'un rapport est produit par `apps/server/src/routes/sessions.ts`.
- `AppHeader` reçoit ses boutons de chaque écran. La déconnexion n'existe que sur l'accueil et dans l'éditeur.

## Approches

A. Export ZIP immédiat et suppression immédiate, confirmée par le mot de passe (retenue par Julien le 27 décembre 2026). Simple et net. Une erreur ne se rattrape qu'à partir de l'export.

B. Même export, suppression différée de 14 jours. Rattrapable, mais demande un état « compte désactivé » dans tous les accès, une purge et des e-mails que certaines instances n'envoient pas.

C. Export en un seul fichier JSON et suppression immédiate. Moins de code, mais un fichier peu utile à un enseignant ou à un formateur.

Pour le contenu créé dans un espace partagé, Julien a choisi de le laisser à l'équipe, rattaché à un propriétaire, plutôt que de le supprimer avec le compte.

## Menu

```
Pengou                         [Équipe Marketing v]  (JZ v)
                                        +--------------------+
                                        | Julien Z.          |
                                        | adresse@exemple.fr |
                                        | Mon compte         |
                                        | Gérer les espaces  |
                                        | Accès API et IA    |
                                        | Langue   [ v ]     |
                                        | Thème    [ v ]     |
                                        | Se déconnecter     |
                                        +--------------------+
```

- Le menu est intégré à `AppHeader`. Il apparaît sur l'accueil, l'éditeur, la bibliothèque, le rapport de partie, « Gérer les espaces », « Accès API et IA » et « Mon compte ». L'écran de jeu en direct ne change pas.
- « Gérer les espaces » n'apparaît qu'en mode multi, « Accès API et IA » que si l'une des deux fonctions est active.
- Le sélecteur d'espace reste à côté du menu, sans son bouton « Gérer ». Il est masqué quand la personne n'a qu'un espace. Sans aucun espace, le lien « Créer un workspace » demeure.
- L'éditeur garde « Lancer la partie » comme bouton visible. Toute sortie par le menu, déconnexion comprise, enregistre d'abord la modification en attente.
- Sans session (crédits, documentation, invitation), l'en-tête garde les sélecteurs de langue et de thème actuels, sans menu.
- Comme il contient des listes déroulantes, le menu est un bouton avec `aria-expanded` qui ouvre un panneau de liens et de contrôles, et non un `role="menu"`. Échap ferme et rend le focus au bouton, un clic à l'extérieur ferme. Le panneau tient dans un écran de 360 px.

## Page « Mon compte »

Route `/account`, accessible même si de nouvelles CGU attendent une acceptation : refuser les conditions ne doit empêcher ni de récupérer ses données ni de partir. L'écran `TermsRevalidation` y renvoie par un lien. Un invité de la démonstration n'y a pas accès.

```
Mon compte
Julien Z., adresse@exemple.fr

Vos données
Un fichier ZIP avec vos quiz, vos rapports de partie et vos images.
[ Télécharger mes données ]

Supprimer mon compte
Supprimés : votre compte, l'espace « Julien » (12 quiz, 30 parties).
Conservés par l'équipe : 4 quiz et 9 parties dans « Équipe Marketing »,
rattachés à un propriétaire de l'espace.
« Club photo » n'a que vous comme propriétaire.
Nouveau propriétaire [ Choisir un membre v ]
Mot de passe [            ]
[ Supprimer définitivement ]
```

Le bouton ouvre le `ConfirmDialog` existant. Après la suppression, la personne arrive sur `/login` avec un message de confirmation.

## Règles de la suppression

Pour chaque espace dont la personne est membre :

- Seule membre, mode multi : l'espace est supprimé avec tout son contenu, y compris celui laissé par d'anciens membres, et son dossier d'images.
- Seule membre, mode single : l'espace demeure, vidé de ses quiz, parties, invitations et images. Le prochain inscrit en devient propriétaire, comme sur une instance neuve ; l'écran le signale. Si les inscriptions sont fermées (`DISABLE_SIGNUP=true`), la suppression est refusée, car plus personne ne pourrait ouvrir l'instance : l'écran invite à rouvrir les inscriptions ou à nommer d'abord un autre membre.
- D'autres membres, dont un autre propriétaire : quiz et parties sont rattachés au propriétaire dont l'adhésion est la plus ancienne. Les images restent.
- D'autres membres, mais unique propriétaire : la personne choisit sur place, parmi les membres, qui devient propriétaire. Le changement de rôle se fait dans la même transaction que la suppression, et quiz et parties sont rattachés à ce nouveau propriétaire. Sans ce choix, la suppression est refusée. La désignation se fait ici et non dans la gestion des membres, qui est fermée tant que des CGU sont en attente.

Les quiz et parties laissés dans un espace quitté auparavant sont rattachés de la même façon à un propriétaire de cet espace, ou à défaut à son plus ancien membre.

Un espace n'est jamais effacé si l'écran ne l'avait pas annoncé, par exemple quand le dernier collègue ou le successeur choisi part juste avant la confirmation : la suppression est refusée et le récapitulatif est relu.

Une partie en salon ou en cours bloque la suppression, si la personne l'anime ou si elle a lieu dans un espace qui va disparaître. L'écran donne le lien vers la partie si la personne peut encore l'ouvrir ; sinon, par exemple dans un espace qu'elle a quitté, il indique que la partie se ferme d'elle-même après une période d'inactivité. Rien n'est coupé d'office.

Les invitations envoyées par la personne sont supprimées, ainsi que celles en attente adressées à son adresse et les jetons de vérification à son nom. Tout le reste part par les cascades existantes.

## Serveur

Trois routes, réservées à la session (jamais par clé API ni MCP, donc hors du contrat d'API) et ouvertes malgré des CGU en attente :

- `GET /api/account/deletion` : le récapitulatif, les blocages éventuels et, pour les espaces à transmettre, la liste des membres.
- `GET /api/account/export` : le ZIP.
- `POST /api/account/delete` : dans le corps, le mot de passe, la liste des espaces que l'écran a annoncés comme supprimés ou vidés et, pour chaque espace dont la personne est l'unique propriétaire, le membre désigné. 204 si c'est fait, 403 si le mot de passe est faux, 409 avec la liste des blocages.

La suppression se fait dans une seule transaction sur la connexion privilégiée. Les règles y sont réévaluées après verrouillage des espaces concernés, pour qu'une arrivée, un départ ou une partie lancée au même moment ne fausse pas le résultat. Les dossiers d'images sont effacés après la validation ; un échec est journalisé avec l'identifiant de l'espace et ne fait pas échouer la réponse. La logique d'effacement d'un espace est partagée avec `deleteGuest`. Rien à ajouter côté images pour les invités, qui ne peuvent pas en envoyer.

Le mot de passe est limité à 5 essais par 10 minutes et par compte, l'export à 5 par heure et par compte. Un compte sans mot de passe est invité à en définir un par « Mot de passe oublié » : cela couvre la connexion Google, conçue mais pas encore construite. Sur une instance qui n'envoie pas d'e-mails, l'écran invite ce compte à contacter l'administrateur.

Si l'envoi d'e-mails est configuré, un dernier message confirme la suppression à l'adresse du compte. Son échec n'a pas de conséquence.

## Contenu de l'export

```
pengou-export-2026-12-27.zip
  LISEZMOI.txt
  donnees.json
  parties/2026-12-20-culture-generale-a1b2c3d4.csv
  images/<espace>/<fichier>
```

`donnees.json` porte un numéro de format et contient le profil (nom, adresse, dates, CGU acceptées, langue, fuseau, provenance de l'inscription), les espaces et le rôle dans chacun, les quiz avec leurs questions et leurs crédits, les parties avec joueurs et résultats par question, les avis donnés, les clés API (nom, dates, permissions) et les applications connectées. Il ne contient jamais de mot de passe, de secret, de jeton ni d'empreinte. Les sessions de connexion y figurent avec leur date, leur adresse IP et leur navigateur.

Dans un espace où la personne est seule, tout le contenu est exporté, avec toutes les images du dossier. Dans un espace partagé, seulement ses quiz, les parties qu'elle a animées et les images que ses quiz utilisent. Le contenu laissé dans un espace quitté n'est pas exporté, puisqu'elle n'y a plus accès.

Le CSV d'une partie est celui du rapport, dans la langue de l'interface. Les parties du JSON reprennent les données du rapport existant, jamais les réponses brutes : un sondage et un nuage de mots n'y figurent que par leurs totaux, sans dire qui a répondu quoi, les mots retirés par l'hôte restent absents, et les questions de la salle anonymes le restent. Une image absente du disque est signalée dans `LISEZMOI.txt` sans interrompre l'export. Le ZIP est produit au fil de l'eau, sans être chargé entier en mémoire ni écrit sur le disque.

## Textes

Interface, messages du serveur et e-mail en français, anglais et espagnol. Le mot « espace » remplace « workspace » dans les textes ajoutés.

Sur pengou.fr, au moment de la mise en ligne et dans les trois langues : les CGU ne disent plus que le bouton n'existe pas ; la politique de confidentialité précise que les quiz et rapports d'un espace partagé restent à l'équipe, et que les images disparaissent avec l'espace. Changer la date des CGU les fait accepter de nouveau à tous les hôtes ; ce changement peut être groupé avec celui prévu pour la connexion Google.

## Tests

- Suppression : chaque règle d'espace, en multi et en single ; transmission d'un espace, membre désigné parti entre-temps ; inscriptions fermées ; espace quitté ; partie en cours ; mot de passe faux ; limite d'essais ; arrivée simultanée d'un membre ; plus aucune ligne au nom de la personne.
- Images : dossier effacé, dossier d'un espace partagé intact, échec d'effacement journalisé.
- Export : contenu selon le type d'espace, absence de tout secret, aucun vote ni mot rattaché à un joueur, anonymat des questions de la salle, image manquante.
- Accès : refus par clé API et pour un invité, ouverture malgré des CGU en attente.
- Menu : clavier, focus, contenu selon le mode et les fonctions actives, enregistrement avant de quitter l'éditeur.

## Ordre de livraison

1. Menu et page « Mon compte » avec le profil.
2. Export.
3. Suppression.
4. Textes de pengou.fr, à la mise en production.

## Laissé au développeur

La bibliothèque ZIP (licence compatible, écriture en flux), le découpage des composants, le style exact du panneau dans la charte existante, les noms de fichiers du CSV en cas de doublon.
