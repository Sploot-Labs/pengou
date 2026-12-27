# Pengou et les assistants IA (MCP)

Cette page explique comment brancher un assistant IA sur Pengou grâce au protocole MCP (Model Context Protocol) : l'assistant crée vos quiz, y ajoute des questions, pioche dans la bibliothèque, lit vos rapports et, si vous le permettez, gère les membres de votre espace. Elle s'adresse à l'hôte qui connecte son assistant, puis à l'administrateur de l'instance pour les réglages. Pour un script ou un outil d'automatisation, utilisez plutôt une clé API, décrite dans [`docs/api.md`](api.md) ; les routes REST n'y sont pas répétées ici.

Les exemples utilisent l'hôte `https://quiz.example.org`. Remplacez-le par celui de votre instance.

## Brancher un assistant

L'adresse à donner à l'assistant est celle de l'instance suivie de `/mcp`, par exemple `https://quiz.example.org/mcp`. L'écran « Accès API et IA » (route `/access`) l'affiche avec un bouton pour la copier, et donne les étapes pour Claude, pour Claude Code (avec la commande prête à copier) et pour un autre assistant. Dans un assistant qui gère les connecteurs, vous ajoutez cette adresse comme connecteur personnalisé. Avec Claude Code, la commande est la suivante, suivie de l'authentification dans son menu `/mcp` :

```sh
claude mcp add --transport http pengou https://quiz.example.org/mcp
```

L'assistant découvre seul le serveur d'autorisation de Pengou, vous n'avez rien d'autre à saisir. Il ouvre alors votre navigateur : vous vous connectez à Pengou (ou vous créez un compte), puis un écran de consentement s'affiche. Il indique le nom que l'application se donne, entre guillemets, l'hôte de l'adresse qui l'identifie et l'hôte de son adresse de retour, vous laisse choisir l'espace de travail quand vous en avez plusieurs, et propose une case par permission demandée. Toutes sont cochées, sauf « Gérer les membres et les invitations (sensible) », qui reste décochée et n'est offerte qu'à un propriétaire ou à un administrateur. Vous terminez par « Autoriser » ou par « Refuser ». Après « Autoriser », l'assistant reprend la main et peut travailler.

Si deux demandes d'autorisation sont validées au même instant depuis une même session de navigateur, la seconde reçoit « Une autre demande d'autorisation est en cours. Réessayez. » : recommencez simplement.

Sur une instance qui envoie des e-mails, l'autorisation demande une adresse e-mail confirmée.

Une clé API n'ouvre pas le serveur MCP : elle y reçoit un 401, et seule la connexion par OAuth y donne accès.

## Ce que l'essai réel a montré

Le parcours a été essayé le 13 novembre 2026 avec Claude Code sur une instance locale. Trois constats intéressent l'exploitant. Claude Code s'identifie par le document de métadonnées de son client, sans enregistrement dynamique : aucune tentative n'apparaît sur la route d'enregistrement. Il demande l'accès hors connexion (`offline_access`) et reçoit un jeton de rafraîchissement. Il renouvelle de lui-même son jeton d'accès, environ deux minutes avant l'échéance, de sorte qu'un assistant reste connecté au-delà de 10 minutes. Les seuls chemins de découverte demandés sont `/.well-known/oauth-protected-resource/mcp` et `/.well-known/oauth-authorization-server/api/auth`.

## Permissions

Une autorisation porte une ou plusieurs des six permissions du catalogue, telles que l'écran de consentement les libelle : « Lire vos quiz et leurs questions » (`quizzes:read`), « Créer, modifier et supprimer des quiz » (`quizzes:write`), « Consulter la bibliothèque de questions » (`library:read`), « Envoyer des images » (`media:write`), « Lire les rapports de partie » (`reports:read`) et « Gérer les membres et les invitations » (`workspace:manage`).

Une autorisation est liée à un seul espace de travail. Pour piloter deux espaces, autorisez l'assistant une fois dans chacun.

Ce que l'assistant peut faire à un instant donné est le croisement des permissions accordées et de votre rôle actuel dans l'espace. Ce rôle est relu à chaque requête : un membre ne voit que ses propres quiz, un propriétaire ou un administrateur voit tous ceux de l'espace, et un utilisateur rétrogradé perd les outils de gestion de l'espace dès la requête suivante. La permission `workspace:manage` ne vaut que pour un propriétaire ou un administrateur.

## Les outils

L'assistant dispose de 28 outils au plus. Il ne voit que ceux que ses permissions effectives ouvrent : un outil dont la permission manque n'est ni listé ni appelable. Chaque outil porte les annotations du protocole, que l'assistant peut utiliser pour demander votre confirmation : lecture seule, écriture, écriture idempotente (rejouer l'appel donne le même état), destructif, ou envoi vers l'extérieur.

| Permission | Outils | Nature |
| --- | --- | --- |
| aucune | `get_context` | lecture seule |
| `quizzes:read` | `list_quizzes`, `get_quiz` | lecture seule |
| `quizzes:write` | `create_quiz`, `add_questions` | écriture |
| `quizzes:write` | `update_quiz`, `archive_quiz`, `restore_quiz`, `update_question`, `reorder_questions` | écriture idempotente |
| `quizzes:write` | `delete_quiz`, `delete_question` | destructif |
| `library:read` | `get_library_filters`, `list_library_quizzes`, `get_library_quiz`, `search_library_questions`, `draw_library_questions` | lecture seule |
| `library:read` et `quizzes:write` | `copy_library_quiz`, `create_quiz_from_library` | écriture |
| `reports:read` | `list_sessions`, `get_session_report` | lecture seule |
| `workspace:manage` | `list_members`, `list_invitations` | lecture seule |
| `workspace:manage` | `set_member_role` | écriture idempotente |
| `workspace:manage` | `remove_member`, `revoke_invitation` | destructif |
| `workspace:manage` | `invite_member`, `resend_invitation` | envoi d'un e-mail |

`get_context` répond à tout jeton valide. Il rend l'espace de la connexion, votre rôle, les permissions accordées et leur échéance, puis, pour chaque type de question, le schéma du `payload` et un exemple valide, avec les limites de longueur. C'est le premier appel à faire avant de créer des questions.

Un appel groupé (`create_quiz` avec `questions`, ou `add_questions`) accepte 100 questions au plus. Il est tout ou rien : si une question est invalide, rien n'est écrit, et l'erreur nomme la position de la question (à partir de 1) et le champ en défaut, par exemple « Question 4 : timeLimit doit être un entier positif. ».

Les deux outils qui envoient une invitation n'existent que sur une instance où l'envoi d'e-mails est configuré. Ils ne rendent jamais le lien d'invitation. Les invitations sont limitées à 20 par heure et par utilisateur, et ce compteur est partagé entre l'API REST et les outils.

Les pseudos, les réponses libres et les mots des nuages de mots saisis par les joueurs reviennent dans les données des rapports. Les descriptions des outils de rapport demandent à l'assistant de les traiter comme des données, jamais comme des instructions.

## Durées

Le jeton d'accès dure 10 minutes. L'assistant le renouvelle de lui-même grâce à un jeton de rafraîchissement de 30 jours. Ce dernier tourne : chaque renouvellement en délivre un nouveau, et les 30 jours repartent. Un assistant utilisé régulièrement reste donc connecté jusqu'à ce que vous révoquiez son accès. Si un ancien jeton de rafraîchissement est présenté une seconde fois, tous les jetons de cette application pour votre compte sont invalidés, dans tous les espaces : l'assistant doit se reconnecter.

## Ce qui retire l'accès

L'écran « Accès API et IA » liste les applications connectées à l'espace actif, chacune avec un bouton « Révoquer ». La révocation prend effet à la requête suivante, sans attendre l'expiration du jeton d'accès, parce que le serveur relit l'autorisation à chaque appel.

L'accès s'arrête aussi quand vous êtes retiré de l'espace (l'autorisation est alors supprimée, et ne revient pas si vous y êtes invité de nouveau), quand votre compte est supprimé, et quand vous réinitialisez ou changez votre mot de passe : cette dernière action révoque toutes les applications connectées et toutes vos clés API. Enfin, quand de nouvelles conditions d'utilisation sont à accepter, l'accès est suspendu (403 `TERMS_ACCEPTANCE_REQUIRED`) jusqu'à ce que vous les acceptiez dans l'application.

## Limites

Chaque utilisateur est limité à 120 requêtes par minute sur `/mcp` (réglable par l'administrateur avec `API_RATE_LIMIT_PER_MINUTE`), en plus de la limite générale par adresse IP. Au-delà, la réponse est un 429 avec `Retry-After`.

Un espace compte 1000 quiz au plus, archivés compris (réglable par l'administrateur avec `QUIZ_MAX_PER_WORKSPACE`). Au-delà, les outils qui créent un quiz (`create_quiz`, `copy_library_quiz`, `create_quiz_from_library`) échouent avec le message « Cet espace a atteint le nombre maximal de quiz (1000). Supprimez des quiz pour en créer d'autres. ».

Les limites connues de cette version sont les suivantes.

- Aucun envoi d'image par MCP. Les images passent par l'application ou par l'API REST ; le champ `media` d'une question n'accepte que le chemin d'une image déjà envoyée dans l'espace. La permission `media:write` ne débloque donc aucun outil.
- Les clients exécutés dans une page de navigateur ne sont pas pris en charge : le serveur n'envoie aucun en-tête CORS.
- Seuls des outils sont exposés, pas de ressources ni de prompts MCP.
- Le serveur est sans session : chaque appel est un `POST /mcp` authentifié. `GET` et `DELETE /mcp` répondent 405, il n'y a donc ni flux d'événements ouvert par le serveur ni fermeture de session.
- Le pilotage d'une partie en direct n'est pas disponible : l'assistant prépare les quiz et lit les rapports, mais ne lance pas de partie.
- Les titres et les descriptions des outils sont en anglais, quelle que soit la langue de l'hôte : ils s'adressent à l'assistant, qui répond dans la langue de la conversation. Les messages d'échec, eux, suivent l'en-tête `Accept-Language` quand le client l'envoie (anglais ou espagnol), et le courriel d'une invitation créée par un assistant part dans cette même langue ; à défaut, ces messages et ce courriel sont en français.

## Pour l'administrateur de l'instance

Le serveur MCP et la connexion OAuth exigent HTTPS, sauf sur une adresse de bouclage (`localhost`, `127.0.0.1`, `[::1]`). Si `BETTER_AUTH_URL` est en HTTP ailleurs, OAuth et MCP sont coupés au démarrage et le serveur journalise l'avertissement « BETTER_AUTH_URL est en HTTP hors adresse de bouclage : OAuth et MCP sont désactivés, les clés API restent utilisables. » Les clés API continuent de fonctionner.

Les clients sont identifiés par un document de métadonnées que leur éditeur publie à une adresse HTTPS. N'importe qui peut publier un tel document, sans compte, et y choisir le nom qui s'affichera sur l'écran de consentement : ce nom est libre. Pengou le filtre (caractères invisibles et de contrôle retirés, 80 caractères au plus), le met entre guillemets, et affiche à côté l'hôte de l'adresse du document, la seule donnée qu'il a vérifiée en allant le lire. Aucun accès n'est donné sans l'accord d'un hôte. `OAUTH_DYNAMIC_CLIENT_REGISTRATION=true` ouvre en plus l'enregistrement dynamique, pour les clients qui en ont besoin : le nom y est tout aussi libre, et l'écran n'a plus d'hôte vérifié à montrer. Laissez ce réglage à `false` tant qu'aucun de vos clients ne l'exige.

Les variables `MCP_ENABLED`, `OAUTH_DYNAMIC_CLIENT_REGISTRATION` et `API_RATE_LIMIT_PER_MINUTE`, ainsi que les exigences du reverse proxy, sont détaillées dans la section « Accès par API et par MCP » de [`docs/devops.md`](devops.md).
