# API de Pengou

Cette page décrit l'accès à Pengou par clé API : ce qu'une clé permet de faire, comment l'utiliser, et ce qui la refuse. Elle s'adresse à celui qui veut piloter ses quiz depuis un script ou un outil d'automatisation. Un assistant IA, lui, se connecte par MCP ; voir [`docs/mcp.md`](mcp.md).

Ce guide donne le fil : la clé, les permissions, un scénario complet, les erreurs. La référence de chaque route (paramètres, champs du corps, exemple d'appel, réponses) est servie par l'instance elle-même, sous deux formes. La page `/docs/api` de l'application la présente à lire, sans connexion, et l'écran « Accès API et IA » y renvoie. `GET /api/openapi.json` la donne au format OpenAPI 3.1, à importer dans Postman, Insomnia, Bruno ou un générateur de client. Les deux viennent du même document, que les tests du serveur tiennent en accord avec le code : pour le détail d'une route, c'est lui qui fait foi. Les deux se lisent en français, en anglais ou en espagnol : la page suit la langue choisie dans l'application, et la description se demande avec `?lang=en` ou `?lang=es` (sans ce paramètre, la langue de l'en-tête `Accept-Language`, puis le français). Seuls les textes changent d'une langue à l'autre, jamais les routes ni les schémas. Sur une instance où l'accès par clé est désactivé, la description n'est pas servie et la page le dit.

Les exemples utilisent l'hôte `https://quiz.example.org` et supposent que la clé est dans la variable d'environnement `PENGOU_KEY`. Remplacez l'hôte par celui de votre instance.

## Créer une clé

Une clé se crée dans l'application, sur l'écran « Accès API et IA » (route `/access`). Vous y donnez un nom (1 à 80 caractères), vous cochez les permissions voulues et vous choisissez une durée de 30, 90 (valeur par défaut) ou 365 jours. Une clé n'est jamais sans expiration.

La clé est affichée une seule fois, à la création. Pengou n'en garde qu'une empreinte : si vous la perdez, révoquez-la et créez-en une autre. Elle commence par `pengou_` et se poursuit par 64 lettres.

Une clé est liée à un seul espace de travail, celui dans lequel vous l'avez créée. Vous pouvez avoir 10 clés actives au plus par espace. Pour piloter deux espaces, créez une clé dans chacun. Sur une instance où l'envoi d'e-mails est configuré, la création d'une clé demande une adresse e-mail confirmée.

## Authentification

Chaque requête porte la clé dans l'en-tête `Authorization`, avec le schéma `Bearer` :

```sh
curl https://quiz.example.org/api/whoami \
  -H "Authorization: Bearer $PENGOU_KEY"
```

La clé ne se transmet que dans cet en-tête, jamais dans l'adresse. Elle voyage telle quelle à chaque requête : sur une instance servie en HTTP simple, elle passe en clair sur le réseau, et quiconque l'intercepte agit à votre place jusqu'à sa révocation. Une instance de production doit être servie en HTTPS. L'en-tête `x-tenant-id` n'est pas nécessaire, puisque la clé désigne déjà son espace. Les routes qui déterminent l'espace à partir de cet en-tête le lisent quand même, et elles refusent la requête (403) s'il désigne un autre espace que celui de la clé.

Les routes sont celles de l'application, préfixées par `/api`. Les corps de requête et de réponse sont en JSON (`content-type: application/json`), sauf l'envoi d'image et l'export CSV.

## Qui suis-je

`GET /api/whoami` répond à toute clé valide, sans permission particulière. Elle rend l'utilisateur, l'espace lié à la clé avec le rôle actuel de l'utilisateur dans cet espace, les permissions effectivement exercées et la date d'expiration :

```sh
curl https://quiz.example.org/api/whoami \
  -H "Authorization: Bearer $PENGOU_KEY"
```

```json
{
  "user": { "id": "QDh6NynTlKG5D3k9xqosj7x90rMXK4wL", "email": "ada@example.org", "name": "Ada" },
  "via": "api-key",
  "workspace": { "tenantId": "4c6f01f5-85a7-4d83-977a-f6c74d023738", "role": "owner" },
  "scopes": ["quizzes:read", "quizzes:write"],
  "expiresAt": "2027-02-11T19:22:48.747Z"
}
```

C'est le bon premier appel pour vérifier qu'une clé fonctionne et voir ce qu'elle peut faire.

## Permissions et routes

Une clé porte une ou plusieurs des six permissions suivantes. Une route qui en demande deux exige les deux.

| Permission | Routes ouvertes |
| --- | --- |
| `quizzes:read` | `GET /api/quizzes`, `GET /api/quizzes/:id`, `GET /api/quizzes/:quizId/questions` |
| `quizzes:write` | `POST /api/quizzes`, `PATCH /api/quizzes/:id`, `POST /api/quizzes/:id/archive`, `POST /api/quizzes/:id/restore`, `DELETE /api/quizzes/:id`, `POST /api/quizzes/:quizId/questions`, `PATCH` et `DELETE /api/quizzes/:quizId/questions/:questionId`, `PUT /api/quizzes/:quizId/questions/order` |
| `library:read` | `GET /api/library/meta`, `GET /api/library/quizzes`, `GET /api/library/quizzes/:id`, `GET /api/library/questions`, `POST /api/library/draw` |
| `library:read` et `quizzes:write` | `POST /api/library/quizzes/:id/duplicate`, `POST /api/library/compose` |
| `media:write` | `POST /api/media` |
| `reports:read` | `GET /api/sessions`, `GET /api/sessions/:sessionId`, `GET /api/sessions/:sessionId/export.csv` |
| `workspace:manage` | `GET` et `POST /api/workspaces/:tenantId/invitations`, `POST /api/workspaces/:tenantId/invitations/:id/resend`, `DELETE /api/workspaces/:tenantId/invitations/:id`, `GET /api/workspaces/:tenantId/members`, `PATCH` et `DELETE /api/workspaces/:tenantId/members/:userId` |

Les autres routes de l'application sont fermées aux clés et répondent 403 : la gestion des clés elles-mêmes (une clé n'en crée pas d'autres), les applications connectées, la liste et la création des espaces, l'acceptation d'une invitation. Deux exceptions : les routes publiques (fonctionnalités de l'instance, texte des conditions d'utilisation, lecture d'une invitation par son lien, lancement d'une démonstration) répondent à une clé comme à un appelant anonyme, et les deux routes qui ne lisent que le cookie de session, `GET /api/me` et `POST /api/legal/accept`, répondent 401. Les parties en direct (hôte, grand écran, joueurs) passent par WebSocket et ne font pas partie de cette API.

### Droits effectifs

Ce qu'une clé peut faire à un instant donné est le croisement de ses permissions et du rôle actuel de son propriétaire dans l'espace. Le rôle est relu à chaque requête : une clé n'obtient jamais plus que son propriétaire, et un changement de rôle s'applique tout de suite.

Concrètement, un membre ne voit et ne modifie que ses propres quiz, alors qu'un propriétaire ou un administrateur accède à tous ceux de l'espace. La permission `workspace:manage` ne vaut que pour un propriétaire ou un administrateur. Un membre qui la demande en créant une clé est refusé (403) dès la création ; et sur la clé d'un utilisateur rétrogradé depuis, elle est sans effet, et `whoami` ne la liste plus.

## Exemples

Les commandes suivantes enchaînent un scénario complet. Elles utilisent quatre variables : `PENGOU_KEY` (la clé), `QUIZ_ID` (l'identifiant d'un quiz, rendu par la création), `TENANT_ID` (l'identifiant de l'espace, rendu par `whoami`) et `SESSION_ID` (l'identifiant d'une partie, rendu par la liste des parties).

### Créer un quiz

Le titre est obligatoire (200 caractères au plus), la description facultative (2000 caractères au plus). La réponse, de statut 201, contient le quiz et son `id`.

```sh
curl -X POST https://quiz.example.org/api/quizzes \
  -H "Authorization: Bearer $PENGOU_KEY" \
  -H "content-type: application/json" \
  -d '{"title": "Culture générale", "description": "Dix questions pour toute votre équipe"}'
```

`PATCH /api/quizzes/:id` modifie le titre (`title`, non vide), la description (`description`, ou `null` pour l'effacer) et l'image de couverture (`cover`, ou `null`). Les champs absents ne changent pas. La couverture accepte une adresse `http` ou `https` ou un chemin relatif, alors que le champ `media` d'une question n'accepte qu'une image envoyée dans votre espace.

`GET /api/quizzes` liste les quiz actifs de l'espace ; avec `?archived=true` (ou `?archived=1`), il liste à la place les quiz archivés. `POST /api/quizzes/:id/archive` et `POST /api/quizzes/:id/restore` archivent et restaurent un quiz. `DELETE /api/quizzes/:id` le supprime définitivement, avec ses questions, sauf si une partie a déjà été lancée avec lui, même sans aller au bout : ses rapports de partie en dépendent, la requête répond 409 avec le code `quiz_has_sessions` et le quiz reste intact. Archivez-le plutôt.

### Ajouter une question

Chaque question a un `type`, un énoncé `prompt` (500 caractères au plus), une durée de réponse `timeLimit` en secondes (entier positif) et un `payload` qui dépend du type. La phase de lecture, qui précède l'ouverture des réponses, se règle avec `readingTime` (entier positif ou nul, en secondes) : 6 secondes s'il est absent, 0 pour s'en passer. La réponse a le statut 201.

Question à choix multiples (`mcq`), de 2 à 6 options dont au moins une correcte :

```sh
curl -X POST https://quiz.example.org/api/quizzes/$QUIZ_ID/questions \
  -H "Authorization: Bearer $PENGOU_KEY" \
  -H "content-type: application/json" \
  -d '{"type": "mcq", "prompt": "Quelle est la capitale de la France ?", "timeLimit": 20,
       "payload": {"options": [{"label": "Lyon", "correct": false},
                               {"label": "Paris", "correct": true},
                               {"label": "Lille", "correct": false}]}}'
```

Vrai ou faux (`truefalse`) :

```sh
curl -X POST https://quiz.example.org/api/quizzes/$QUIZ_ID/questions \
  -H "Authorization: Bearer $PENGOU_KEY" \
  -H "content-type: application/json" \
  -d '{"type": "truefalse", "prompt": "Les manchots vivent au pôle Nord.", "timeLimit": 15,
       "payload": {"correct": false}}'
```

Réponse libre (`text`), de 1 à 20 réponses acceptées ; la casse et les accents sont ignorés, la casse comptant seulement si `caseSensitive` vaut `true` :

```sh
curl -X POST https://quiz.example.org/api/quizzes/$QUIZ_ID/questions \
  -H "Authorization: Bearer $PENGOU_KEY" \
  -H "content-type: application/json" \
  -d '{"type": "text", "prompt": "Quel est le plus grand océan ?", "timeLimit": 30,
       "payload": {"answers": ["Pacifique", "océan Pacifique"], "caseSensitive": false}}'
```

Curseur numérique (`slider`), avec `min` inférieur à `max` et `correct` dans cet intervalle ; `step` est facultatif :

```sh
curl -X POST https://quiz.example.org/api/quizzes/$QUIZ_ID/questions \
  -H "Authorization: Bearer $PENGOU_KEY" \
  -H "content-type: application/json" \
  -d '{"type": "slider", "prompt": "En quelle année a eu lieu la première Coupe du monde de football ?",
       "timeLimit": 30, "payload": {"min": 1900, "max": 1950, "correct": 1930, "step": 1}}'
```

Nuage de mots (`wordcloud`), dont le `payload` est un objet vide :

```sh
curl -X POST https://quiz.example.org/api/quizzes/$QUIZ_ID/questions \
  -H "Authorization: Bearer $PENGOU_KEY" \
  -H "content-type: application/json" \
  -d '{"type": "wordcloud", "prompt": "Un mot pour décrire votre lundi matin", "timeLimit": 45, "payload": {}}'
```

Sondage (`poll`), de 2 à 6 options sans bonne réponse ; `multiple` autorise plusieurs choix :

```sh
curl -X POST https://quiz.example.org/api/quizzes/$QUIZ_ID/questions \
  -H "Authorization: Bearer $PENGOU_KEY" \
  -H "content-type: application/json" \
  -d '{"type": "poll", "prompt": "Quel jour pour la prochaine réunion ?", "timeLimit": 20,
       "payload": {"options": [{"label": "Mardi"}, {"label": "Jeudi"}], "multiple": false}}'
```

Questions de la salle (`qna`) : les joueurs proposent des textes, puis votent pour leurs préférés, sans bonne réponse ni points. Le `timeLimit` est la durée de la saisie (l'éditeur la borne à 600 secondes) ; `voteTimeLimit` celle du vote, de 10 à 600 secondes. `moderation` vaut `validated` (l'animateur retient chaque proposition avant qu'elle ne s'affiche) ou `direct` (elle s'affiche dès son arrivée). `anonymous` à `false` affiche le pseudo de l'auteur, y compris dans le rapport. Tous ces champs sont facultatifs : un `payload` vide donne une étape validée, anonyme, avec 60 secondes de vote.

```sh
curl -X POST https://quiz.example.org/api/quizzes/$QUIZ_ID/questions \
  -H "Authorization: Bearer $PENGOU_KEY" \
  -H "content-type: application/json" \
  -d '{"type": "qna", "prompt": "Vos questions pour le comité de direction", "timeLimit": 180,
       "payload": {"moderation": "validated", "anonymous": true, "voteTimeLimit": 60}}'
```

Une question invalide répond 400 avec un message qui nomme le champ en défaut.

Pour modifier une question, `PATCH /api/quizzes/:quizId/questions/:questionId` accepte les mêmes champs, tous facultatifs, sauf `type` : le type d'une question ne change pas, et un champ `type` dans le corps est ignoré sans erreur. Un `payload` fourni remplace le contenu en entier ; il est validé selon le type de la question. `"media": null` retire l'image et, sauf si le corps fournit un `mediaAlt`, son texte alternatif.

`DELETE /api/quizzes/:quizId/questions/:questionId` supprime une question (204, sans corps), sauf si des joueurs y ont déjà répondu en partie : les rapports en dépendent, la requête répond 409 avec le code `question_has_answers` et la question reste.

`PUT /api/quizzes/:quizId/questions/order` réordonne le quiz avec `{"orderedIds": [...]}`. La liste doit contenir toutes les questions du quiz, chacune une fois ; sinon la requête répond 404 (« Quiz introuvable ou orderedIds invalide. »), comme pour un quiz introuvable.

### Envoyer une image

`POST /api/media` reçoit un fichier PNG, JPEG, WebP ou GIF de 2 Mo au plus, dans le champ `file` d'un formulaire multipart. Le format est reconnu d'après le contenu du fichier, pas d'après son nom. Un fichier trop lourd répond 413, un format non reconnu 415, et une requête sans fichier 400. Sur une instance multi-espaces (`TENANCY_MODE=multi`), les images d'un espace ont un quota : 100 Mo par défaut (réglable par l'administrateur avec `MEDIA_QUOTA_MB`) et 1000 images au plus. Tant que l'adresse e-mail du propriétaire de la clé n'est pas confirmée, sur une instance qui envoie des e-mails, ce quota est ramené à 10 Mo. Un envoi qui le dépasserait répond 403, sans code. La réponse (201) donne l'adresse de l'image :

```sh
curl -X POST https://quiz.example.org/api/media \
  -H "Authorization: Bearer $PENGOU_KEY" \
  -F "file=@manchot.png"
```

```json
{ "url": "/uploads/4c6f01f5-85a7-4d83-977a-f6c74d023738/d5a2f741-5662-4417-9c18-84708185f24f.png" }
```

Cette adresse se passe ensuite dans le champ `media` d'une question, avec un texte alternatif `mediaAlt` (200 caractères au plus). Seule une image envoyée dans votre espace est acceptée. Le champ `mediaAlt` n'est pas obligatoire, mais il rend la question lisible pour les joueurs qui ne voient pas l'image.

```sh
curl -X POST https://quiz.example.org/api/quizzes/$QUIZ_ID/questions \
  -H "Authorization: Bearer $PENGOU_KEY" \
  -H "content-type: application/json" \
  -d '{"type": "truefalse", "prompt": "Ce manchot est un empereur.", "timeLimit": 15,
       "payload": {"correct": true},
       "media": "/uploads/4c6f01f5-85a7-4d83-977a-f6c74d023738/d5a2f741-5662-4417-9c18-84708185f24f.png",
       "mediaAlt": "Un manchot sur la banquise"}'
```

### Tirer des questions de la bibliothèque

La bibliothèque est un catalogue de questions prêtes à l'emploi, commun à tous les espaces. `GET /api/library/meta` liste les thèmes, les difficultés, les publics et les langues disponibles. Pour tirer des questions au hasard, `POST /api/library/draw` prend un `count` de 1 à 50 et des critères facultatifs (`theme`, `language`, `difficulty`, `audience`, `search`) ; `excludeIds` écarte des questions déjà vues :

```sh
curl -X POST https://quiz.example.org/api/library/draw \
  -H "Authorization: Bearer $PENGOU_KEY" \
  -H "content-type: application/json" \
  -d '{"filters": {"language": "fr", "theme": "histoire"}, "count": 5}'
```

La réponse est `{"items": [...]}`, chaque élément portant son `id`. `excludeIds` compte 200 identifiants au plus, et les critères texte (`theme`, `language`, `search`) 200 caractères chacun. Pour parcourir plutôt que tirer, `GET /api/library/questions` accepte les mêmes critères en paramètres d'adresse, plus `offset` et `limit`. La page compte 50 questions par défaut ; une `limit` au-delà de 100 est ramenée à 100 sans erreur, et `limit=0` vaut le défaut. Un `offset` ou une `limit` qui n'est pas un entier positif ou nul répond 400 :

```sh
curl "https://quiz.example.org/api/library/questions?language=fr&limit=20" \
  -H "Authorization: Bearer $PENGOU_KEY"
```

Un quiz de la bibliothèque se copie dans votre espace avec `POST /api/library/quizzes/:id/duplicate`. Un quiz neuf composé de questions choisies se crée avec `POST /api/library/compose` (de 1 à 100 questions distinctes). Ces deux routes demandent `library:read` et `quizzes:write` :

```sh
curl -X POST https://quiz.example.org/api/library/compose \
  -H "Authorization: Bearer $PENGOU_KEY" \
  -H "content-type: application/json" \
  -d '{"title": "Ma sélection", "questionIds": ["oqdb-0467-2", "oqdb-0027-1"]}'
```

### Exporter un rapport en CSV

`GET /api/sessions` liste les parties de l'espace, les plus récentes d'abord, avec `limit` et `status` (une ou plusieurs valeurs parmi `lobby`, `active`, `ended` et `abandoned`, séparées par des virgules). La liste compte 50 parties par défaut, et une `limit` au-delà de 200 est ramenée à 200. Cette route ne refuse pas une requête mal formée : une `limit` qui n'est pas un entier positif est ignorée, de même qu'une valeur inconnue de `status`, et sans aucune valeur valide la liste n'est pas filtrée par statut. `GET /api/sessions/:sessionId` rend le rapport complet en JSON. L'export CSV contient les scores des joueurs puis les statistiques par question :

```sh
curl "https://quiz.example.org/api/sessions?status=ended&limit=10" \
  -H "Authorization: Bearer $PENGOU_KEY"

curl https://quiz.example.org/api/sessions/$SESSION_ID/export.csv \
  -H "Authorization: Bearer $PENGOU_KEY" \
  -o rapport.csv
```

Le fichier est en UTF-8 avec une marque d'ordre des octets, pour que les tableurs en lisent bien les accents. Les titres de ses sections et de ses colonnes sont en français par défaut : ajoutez `?lang=en` ou `?lang=es` à l'adresse, ou l'en-tête `Accept-Language`, pour les obtenir en anglais ou en espagnol.

### Lister les membres

Les routes de gestion de l'espace demandent `workspace:manage`, donc un propriétaire ou un administrateur. L'identifiant dans l'adresse doit être celui de l'espace de la clé (voir `whoami`).

```sh
curl https://quiz.example.org/api/workspaces/$TENANT_ID/members \
  -H "Authorization: Bearer $PENGOU_KEY"
```

La réponse est de la forme `{"members": [{"userId": "...", "email": "...", "name": "...", "role": "owner", "createdAt": "..."}]}`. `PATCH /api/workspaces/$TENANT_ID/members/:userId` change un rôle avec `{"role": "admin"}`. Les règles habituelles s'appliquent : seul un propriétaire gère les propriétaires, et le dernier propriétaire ne peut ni être rétrogradé ni être retiré.

De la même façon, `GET` et `POST /api/workspaces/$TENANT_ID/invitations` listent et créent des invitations (`{"email": "collegue@example.org", "role": "member"}`). Le rôle est `admin` ou `member`, et `member` s'il est absent ou `null` ; tout autre rôle, `owner` compris, est refusé par un 400 « Rôle invalide (admin ou member attendu). ». La réponse de création, de la forme `{"invitation": {...}, "emailSent": true}` (`emailSent` dit si l'e-mail est parti), porte le jeton de l'invitation dans `invitation.token` ; la liste ne le montre jamais. `POST /api/workspaces/$TENANT_ID/invitations/:id/resend` donne à une invitation en attente un nouveau jeton et une nouvelle échéance, la renvoie par e-mail et la fait passer au nom du propriétaire de la clé ; sa réponse a la même forme et porte le nouveau jeton. La création et le renvoi partagent une limite de 20 par heure et par utilisateur : au-delà, la réponse est un 429 sans code, `{"error": "Trop d'invitations envoyées en une heure. Réessayez plus tard."}`, avec `Retry-After`.

## Erreurs

Une erreur de l'application a la forme `{"error": "message", "code": "CODE"}`. Le message est en français par défaut, en anglais ou en espagnol quand la requête porte l'en-tête `Accept-Language: en` ou `Accept-Language: es`, et il peut changer ; le code, quand il est présent, est stable et ne dépend pas de la langue : c'est lui qu'un script doit tester. Quelques refus du serveur web font exception, décrits en fin de section.

401 `INVALID_API_KEY` : l'en-tête `Authorization` porte le schéma `Bearer`, mais la clé est vide, inconnue, expirée, révoquée, ou son propriétaire n'a plus accès à l'espace. La réponse porte `WWW-Authenticate: Bearer`. Les causes ne sont volontairement pas distinguées.

401 sans code : la requête n'a pas d'en-tête `Authorization`, ou il porte un autre schéma que `Bearer`. La route cherche alors une session de l'application, n'en trouve pas et répond `{"error": "Non authentifié."}`, sans `WWW-Authenticate`. C'est le cas d'un script qui a oublié l'en-tête.

403 `INSUFFICIENT_SCOPE` : la clé n'a pas les permissions nécessaires, ou la route n'est pas ouverte aux clés. Dans le premier cas, la réponse ajoute `required`, la liste des permissions que la route exige :

```json
{
  "error": "Cette clé API n'a pas les permissions nécessaires.",
  "code": "INSUFFICIENT_SCOPE",
  "required": ["quizzes:write"]
}
```

Dans le second, il n'y a pas de `required`, puisqu'aucune permission n'ouvrirait la route. Sur une route de gestion de l'espace, la permission `workspace:manage` portée par la clé d'un utilisateur devenu simple membre est ignorée : le refus cite alors `workspace:manage`.

403 sans code : la clé est liée à l'espace A mais la requête vise l'espace B. Le message est « Accès refusé à ce tenant. » quand c'est l'en-tête `x-tenant-id` qui désigne l'autre espace, et « Accès refusé à ce workspace. » quand c'est le `:tenantId` d'une route de gestion.

403 `TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter ; la clé fonctionne de nouveau ensuite.

429 `RATE_LIMITED` : la clé a dépassé sa limite de débit. La réponse porte `Retry-After`, le nombre de secondes à attendre. La limite des invitations répond, elle, un 429 sans code (voir « Lister les membres »).

409 `quiz_has_sessions` : une partie a déjà été lancée avec le quiz à supprimer. Archivez-le plutôt.

409 `question_has_answers` : des joueurs ont déjà répondu en partie à la question à supprimer.

Les erreurs de validation d'une route (400), un quiz ou une partie introuvable (404), les conflits (409) et les refus de quota ont une forme `{"error": "message"}`, avec parfois un `code`.

Une erreur interne du serveur (panne de la base, défaut du code) répond 500, ou un autre statut 5xx, avec `{"error": "Une erreur interne est survenue."}`, sans code ni détail : la cause n'est écrite que dans le journal du serveur.

Quelques refus ne viennent pas de l'application mais du serveur web qui la porte, et gardent sa forme, en anglais avec un champ `statusCode`. La limite générale par adresse IP (voir « Limites ») répond 429 avec `Retry-After` et un corps sans `code`, `{"statusCode": 429, "error": "Too Many Requests", "message": "Rate limit exceeded, retry in 1 minute"}`, dont le délai annoncé varie. Un corps JSON vide ou mal formé est refusé avant d'atteindre la route, par un 400 de la forme `{"statusCode": 400, "code": "FST_ERR_CTP_EMPTY_JSON_BODY", "error": "Bad Request", "message": "Body cannot be empty when content-type is set to 'application/json'"}` (code `FST_ERR_CTP_INVALID_JSON_BODY` pour un JSON mal formé). N'envoyez donc l'en-tête `content-type: application/json` qu'avec un corps : une requête sans corps, comme l'archivage, la restauration, le renvoi d'une invitation ou une suppression, est refusée si elle le porte. Un corps de plus de 1 Mio reçoit de même un 413 `FST_ERR_CTP_BODY_TOO_LARGE`, et une image envoyée en binaire brut plutôt que dans un formulaire multipart un 415 `FST_ERR_CTP_INVALID_MEDIA_TYPE`.

Enfin, une requête qui modifie des données (`POST`, `PUT`, `PATCH` ou `DELETE`) et porte un en-tête `Origin` étranger à l'instance est refusée par un 403 `{"error": "Origine non autorisée."}`, même avec une clé valide. Un script n'envoie pas cet en-tête ; un navigateur, si.

## Limites

Chaque clé est limitée à 120 requêtes par minute (réglable par l'administrateur de l'instance, voir `docs/devops.md`). La limite générale par adresse IP s'applique en plus, avec un 429 d'une autre forme (voir « Erreurs »). Un appel qui dépasse la limite reçoit un 429 et n'est pas traité ; les appels suivants passent dès que la minute est écoulée.

Les plafonds propres à chaque route restent ceux de l'application : taille des titres, des énoncés et des images, nombre de questions d'un tirage, quota de quiz d'un compte dont l'adresse n'est pas confirmée.

Un espace compte 1000 quiz au plus, archivés compris (réglable par l'administrateur avec `QUIZ_MAX_PER_WORKSPACE`). Au-delà, toute création de quiz, y compris par copie ou composition depuis la bibliothèque, répond 403 avec le code `workspace_quiz_limit` et le message « Cet espace a atteint le nombre maximal de quiz (1000). Supprimez des quiz pour en créer d'autres. ». Supprimer des quiz libère de la place, mais seul un quiz avec lequel aucune partie n'a été lancée se supprime ; les archiver ne libère rien.

Un espace compte 10 clés actives au plus par utilisateur. Une clé expirée ou révoquée ne compte plus.

Sur une instance auto-hébergée, l'administrateur peut désactiver tout l'accès par clé avec `API_KEYS_ENABLED=false` : la section des clés de l'écran disparaît et toute clé est refusée.

## Ce qui met fin à une clé

Une clé cesse de fonctionner, avec un 401 `INVALID_API_KEY`, dans quatre cas : elle arrive à expiration (30, 90 ou 365 jours après sa création), vous la révoquez depuis l'écran « Accès API et IA », vous êtes retiré de l'espace auquel elle est liée (elle est alors supprimée, et ne revient pas si vous y êtes invité de nouveau), ou votre compte est supprimé. La réinitialisation ou le changement de votre mot de passe révoque toutes vos clés, dans tous vos espaces.

Un dernier cas est provisoire : quand de nouvelles conditions d'utilisation sont à accepter, la clé répond 403 `TERMS_ACCEPTANCE_REQUIRED` jusqu'à ce que son propriétaire les accepte dans l'application.

Si une clé a pu être exposée, révoquez-la sans attendre : l'effet est immédiat.

## Stabilité

Les routes citées dans cette page, avec leurs corps de requête et de réponse, forment le périmètre stable de l'API. Un changement incompatible d'une de ces routes (route retirée, champ renommé ou supprimé, permission exigée modifiée, code d'erreur changé) est annoncé dans ce fichier avant d'entrer en vigueur. L'ajout d'un champ à une réponse, d'une route ou d'une permission n'est pas un changement incompatible : écrivez vos scripts pour ignorer les champs qu'ils ne connaissent pas.

### Version du contrat

La description OpenAPI porte la version du contrat dans `info.version`. Ce numéro est celui de l'API, pas celui de l'application : une version de Pengou qui ne touche pas à l'API garde le même. Il compte trois chiffres. Le premier change avec un changement incompatible (route retirée, champ renommé ou supprimé, permission exigée modifiée, code d'erreur changé). Le deuxième change avec un ajout compatible (route, champ de réponse, paramètre facultatif, permission). Le troisième change quand la description est corrigée sans que le comportement du serveur change. Un script peut lire `info.version` pour savoir à quel contrat il parle.

Historique des versions :

- 1.0.0 : première version de l'API par clé.
- 1.1.0 (2026-11-29) : type de question `qna` (questions de la salle) avec son schéma de contenu, champ `qna` des questions du rapport de partie, et contenu de question d'un corps de modification décrit par `anyOf` au lieu de `oneOf`, un objet vide pouvant être un nuage de mots ou des questions de la salle.

Pour qui modifie le code : le fichier `apps/server/src/openapi/contract.json` enregistre ce numéro et une empreinte du contrat (routes, paramètres, schémas, statuts et permissions, sans les textes ni les exemples). Le test `apps/server/src/openapi/contract.test.ts` échoue dès que l'un des deux change. Il faut alors décider du numéro d'après la règle ci-dessus, modifier `API_VERSION` dans `apps/server/src/openapi/document.ts` si le contrat diffère de celui de la dernière version publiée de Pengou, ajouter une ligne à l'historique, puis enregistrer l'empreinte :

```sh
UPDATE_API_CONTRACT=1 npx vitest run apps/server/src/openapi/contract.test.ts
```

Plusieurs modifications faites entre deux versions de Pengou partagent un seul changement de numéro.
