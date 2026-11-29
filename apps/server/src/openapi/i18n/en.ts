/** Catalogue anglais de la description OpenAPI : clé française exacte, traduction. Voir localize.ts. */
export const openApiEn: Readonly<Record<string, string>> = {
  'API de Pengou': 'Pengou API',
  'L\'API de Pengou pilote vos quiz depuis un script ou un outil d\'automatisation : créer des quiz et leurs questions, puiser dans la bibliothèque, envoyer des images, lire les rapports de partie et gérer les membres de l\'espace. Les parties en direct se jouent dans l\'application et n\'en font pas partie.\n\nChaque requête porte une clé API dans l\'en-tête `Authorization: Bearer pengou_...`. Une clé est liée à un espace de travail et porte des permissions ; chaque opération indique celles qu\'elle exige. L\'en-tête `x-tenant-id` est inutile, la clé désignant déjà son espace.\n\nUne requête qui modifie des données (`POST`, `PUT`, `PATCH` ou `DELETE`) et porte un en-tête `Origin` étranger à l\'instance, ou, sans `Origin`, un en-tête `Sec-Fetch-Site` qui vaut `cross-site` ou `same-site`, est refusée avant même la lecture de la clé : 403 `{"error": "Origine non autorisée."}`, même avec une clé valide. Un script n\'envoie pas ces en-têtes ; un navigateur, si.\n\nLes corps de requête et de réponse sont en JSON, sauf l\'envoi d\'image et l\'export CSV. Pour toute opération, suppressions comprises, un corps JSON est lu dès que la requête porte l\'en-tête `content-type: application/json` : n\'envoyez cet en-tête qu\'avec un corps. Un corps vide (`FST_ERR_CTP_EMPTY_JSON_BODY`) ou mal formé (`FST_ERR_CTP_INVALID_JSON_BODY`) est refusé (400) avant même d\'atteindre l\'opération, et un corps de plus de 1 Mio (1 048 576 octets) l\'est aussi (413, `FST_ERR_CTP_BODY_TOO_LARGE`). Ces refus sont en anglais, de la forme `{"statusCode": 400, "code": "FST_ERR_...", "error": "Bad Request", "message": "..."}`.\n\nLes longueurs maximales des textes (titre, description, énoncé, texte alternatif, libellés, critères de recherche...) se comptent en unités UTF-16, comme `String.length` en JavaScript, et non en caractères : un émoji en compte souvent deux. Le mot-clé `maxLength` des schémas, qui compte des caractères, peut donc laisser passer un texte que le serveur refuse (400).\n\nLes autres erreurs ont la forme `{"error": "message", "code": "CODE"}` : le message est en français par défaut, en anglais ou en espagnol quand la requête le demande par l\'en-tête `Accept-Language` (`en` ou `es`) ; le code, quand il est présent, est stable et ne dépend pas de la langue. Exception : la limite générale par adresse IP répond elle aussi en anglais, sans code (voir les réponses 429). Une erreur interne du serveur répond 500, sans code ni détail : `{"error": "Une erreur interne est survenue."}`. Chaque clé est limitée à {{rateLimit}} requêtes par minute. Des champs peuvent s\'ajouter aux réponses sans préavis : ignorez ceux que vous ne connaissez pas.':
    'The Pengou API lets you manage your quizzes from a script or an automation tool: create quizzes and their questions, pull content from the library, upload images, read game reports and manage workspace members. Live games are played in the app and are not part of the API.\n\nEvery request carries an API key in the `Authorization: Bearer pengou_...` header. A key is tied to one workspace and carries permissions; each operation lists the ones it requires. The `x-tenant-id` header is not needed, since the key already identifies its workspace.\n\nA request that modifies data (`POST`, `PUT`, `PATCH` or `DELETE`) and carries an `Origin` header that does not match the instance, or, without `Origin`, a `Sec-Fetch-Site` header set to `cross-site` or `same-site`, is rejected before the key is even read: 403 `{"error": "Origine non autorisée."}`, even with a valid key. A script does not send these headers; a browser does.\n\nRequest and response bodies are JSON, except for image upload and CSV export. For every operation, deletions included, a JSON body is read as soon as the request carries the `content-type: application/json` header: only send this header along with a body. An empty body (`FST_ERR_CTP_EMPTY_JSON_BODY`) or a malformed one (`FST_ERR_CTP_INVALID_JSON_BODY`) is rejected (400) before it even reaches the operation, and so is a body larger than 1 MiB (1,048,576 bytes) (413, `FST_ERR_CTP_BODY_TOO_LARGE`). These error responses are in English, in the form `{"statusCode": 400, "code": "FST_ERR_...", "error": "Bad Request", "message": "..."}`.\n\nMaximum text lengths (title, description, question text, alt text, labels, search filters...) are counted in UTF-16 code units, like `String.length` in JavaScript, not in characters: an emoji often counts as two. The `maxLength` keyword in the schemas, which counts characters, can therefore let through a text that the server rejects (400).\n\nOther errors have the form `{"error": "message", "code": "CODE"}`: the message is in French by default, or in English or Spanish when the request asks for it with the `Accept-Language` header (`en` or `es`); the code, when present, is stable and does not depend on the language. Exception: the general per-IP-address limit also responds in English, with no code (see the 429 responses). An internal server error returns 500, with no code or details: `{"error": "Une erreur interne est survenue."}`. Each key is limited to {{rateLimit}} requests per minute. Fields may be added to responses without notice: ignore any you do not recognize.',
  "La clé elle-même : à qui elle appartient et ce qu'elle permet.":
    'The key itself: who it belongs to and what it allows.',
  Compte: 'Account',
  "Les quiz de l'espace : création, lecture, modification, archivage et suppression.":
    'The quizzes in the workspace: create, read, update, archive and delete.',
  Quiz: 'Quizzes',
  "Les questions d'un quiz, de tous les types : ajout, modification, suppression et ordre.":
    'The questions in a quiz, of every type: add, update, delete and reorder.',
  Questions: 'Questions',
  'Le catalogue de questions et de quiz tout prêts, commun à tous les espaces : recherche, tirage au hasard, et copie dans votre espace.':
    'The catalog of ready-made questions and quizzes, shared by all workspaces: search, random draw, and copy into your workspace.',
  Bibliothèque: 'Library',
  "L'envoi des images qui illustrent les questions et les quiz.":
    'Uploading the images that illustrate questions and quizzes.',
  Images: 'Images',
  'Les résultats des parties jouées : liste, rapport détaillé et export CSV.':
    'The results of the games played: list, detailed report and CSV export.',
  'Rapports de partie': 'Game reports',
  "Les membres de l'espace et les invitations, pour un propriétaire ou un administrateur.":
    "The workspace's members and invitations, for an owner or an admin.",
  'Espace de travail': 'Workspace',
  "Vérifier la clé et voir ce qu'elle permet": 'Check the key and see what it allows',
  "Rend le propriétaire de la clé, l'espace auquel elle est liée avec son rôle actuel dans cet espace, les permissions effectivement exercées et la date d'expiration de la clé.\n\nC'est le bon premier appel : il répond à toute clé valide, sans permission particulière. L'identifiant d'espace qu'il rend (`workspace.tenantId`) sert aux routes de l'espace de travail.\n\nLes permissions rendues sont celles de la clé que le rôle actuel permet : la permission `workspace:manage` d'un utilisateur devenu simple membre n'y figure plus.":
    "Returns the key's owner, the workspace the key is tied to and the owner's current role in it, the key's effective permissions and its expiration date.\n\nThis is the right first call to make: it works with any valid key and requires no particular permission. The workspace ID it returns (`workspace.tenantId`) is used by the workspace routes.\n\nThe permissions returned are those of the key that the current role allows: the `workspace:manage` permission of a user who has become a regular member is no longer listed.",
  'Identité de la clé.': "The key's identity.",
  'Lister les quiz': 'List quizzes',
  "Rend les quiz de l'espace de la clé avec leur nombre de questions. Un propriétaire ou un administrateur voit tous les quiz de l'espace, un simple membre seulement les siens.\n\nPar défaut, seuls les quiz actifs sont rendus ; `archived=true` rend uniquement les quiz archivés. La liste n'est pas paginée.":
    "Returns the quizzes in the key's workspace, with their question counts. An owner or an admin sees every quiz in the workspace; a regular member sees only their own.\n\nBy default, only active quizzes are returned; `archived=true` returns only archived quizzes. The list is not paginated.",
  'Vrai (`true` ou `1`) pour lister les quiz archivés au lieu des quiz actifs.':
    'True (`true` or `1`) to list archived quizzes instead of active ones.',
  "Quiz de l'espace.": 'Quizzes in the workspace.',
  'Créer un quiz': 'Create a quiz',
  "Crée un quiz vide dans l'espace de la clé, au nom du propriétaire de la clé. Le titre est obligatoire (200 caractères au plus) et la description facultative (2000 caractères au plus).\n\nLes questions s'ajoutent ensuite une à une avec `POST /api/quizzes/{quizId}/questions`.":
    "Creates an empty quiz in the key's workspace, on behalf of the key's owner. The title is required (200 characters at most) and the description is optional (2000 characters at most).\n\nQuestions are then added one at a time with `POST /api/quizzes/{quizId}/questions`.",
  'Quiz créé.': 'Quiz created.',
  "Titre absent ou vide, titre ou description trop long, ou corps qui n'est pas du JSON.":
    'Title missing or empty, title or description too long, or a body that is not JSON.',
  'Lire un quiz': 'Get a quiz',
  'Rend le quiz, actif ou archivé, sans ses questions : elles se lisent avec `GET /api/quizzes/{quizId}/questions`.':
    'Returns the quiz, whether active or archived, without its questions: get those with `GET /api/quizzes/{quizId}/questions`.',
  'Identifiant du quiz (champ `id` rendu par la création ou la liste).':
    'Quiz ID (the `id` field returned when the quiz is created or listed).',
  'Le quiz.': 'The quiz.',
  "Quiz introuvable : il n'existe pas, il est dans un autre espace, ou il appartient à un autre membre alors que la clé est celle d'un simple membre.":
    'Quiz not found: it does not exist, it is in another workspace, or it belongs to another member while the key belongs to a regular member.',
  'Modifier un quiz': 'Update a quiz',
  "Modifie le titre, la description ou l'image de couverture. Seuls les champs présents dans le corps changent. Toute modification réussie, même avec un corps vide (`{}`), met `updatedAt` à l'heure de la requête.":
    'Updates the title, the description or the cover image. Only the fields present in the body change. Any successful update, even with an empty body (`{}`), sets `updatedAt` to the time of the request.',
  'Quiz modifié.': 'Quiz updated.',
  'Titre vide ou trop long, description trop longue, ou couverture invalide.':
    'Title empty or too long, description too long, or invalid cover.',
  'Supprimer un quiz': 'Delete a quiz',
  'Supprime définitivement le quiz et ses questions.\n\nUn quiz qui a déjà été joué ne peut pas être supprimé, car ses rapports de partie en dépendent : la requête est refusée (409, code `quiz_has_sessions`) et le quiz reste intact. Archivez-le plutôt avec `POST /api/quizzes/{id}/archive`.':
    'Permanently deletes the quiz and its questions.\n\nA quiz that has already been played cannot be deleted, because its game reports depend on it: the request is rejected (409, code `quiz_has_sessions`) and the quiz is left untouched. Archive it instead with `POST /api/quizzes/{id}/archive`.',
  'Quiz supprimé.': 'Quiz deleted.',
  "Le quiz a déjà été joué : au moins une partie, terminée ou non, le référence. Rien n'est supprimé.":
    'The quiz has already been played: at least one game, finished or not, references it. Nothing is deleted.',
  'Archiver un quiz': 'Archive a quiz',
  "Archive le quiz : il disparaît de la liste des quiz actifs et ne peut plus être lancé, mais il reste lisible et se restaure à tout moment. Archiver un quiz déjà archivé met à jour sa date d'archivage.\n\nLa requête n'a pas de corps : ne lui donnez pas d'en-tête `content-type: application/json`, qui ferait refuser un corps vide (400).":
    'Archives the quiz: it disappears from the list of active quizzes and can no longer be started, but it remains readable and can be restored at any time. Archiving a quiz that is already archived updates its archive date.\n\nThe request has no body: do not send a `content-type: application/json` header, or the empty body will be rejected (400).',
  'Quiz archivé.': 'Quiz archived.',
  'Restaurer un quiz archivé': 'Restore an archived quiz',
  "Rend le quiz de nouveau actif. Restaurer un quiz actif ne change rien.\n\nComme une création, la restauration est soumise à la limite des comptes à l'adresse non confirmée. Le plafond de quiz de l'espace, lui, compte déjà les quiz archivés et ne s'y applique pas.\n\nLa requête n'a pas de corps : ne lui donnez pas d'en-tête `content-type: application/json`, qui ferait refuser un corps vide (400).":
    "Makes the quiz active again. Restoring an active quiz changes nothing.\n\nLike creating a quiz, restoring one is subject to the limit on accounts with an unconfirmed email address. The workspace's quiz limit, on the other hand, already counts archived quizzes and does not apply here.\n\nThe request has no body: do not send a `content-type: application/json` header, or the empty body will be rejected (400).",
  'Quiz restauré.': 'Quiz restored.',
  "Lister les questions d'un quiz": 'List the questions in a quiz',
  "Rend toutes les questions du quiz, réponses comprises, dans l'ordre du quiz.":
    'Returns all the questions in the quiz, answers included, in quiz order.',
  'Identifiant du quiz.': 'Quiz ID.',
  'Questions du quiz.': 'Questions in the quiz.',
  "Quiz introuvable, ou hors de portée de la clé (autre espace, ou quiz d'un autre membre pour un simple membre).":
    "Quiz not found, or out of the key's reach (another workspace, or another member's quiz when the key belongs to a regular member).",
  'Ajouter une question': 'Add a question',
  'Ajoute une question à la fin du quiz. Chaque question a un `type`, un énoncé `prompt` (500 caractères au plus), une durée de réponse `timeLimit` en secondes et un contenu `payload` qui dépend du type. Le type ne pourra plus changer.\n\nLa phase de lecture `readingTime` vaut 6 secondes si elle est absente. Une image se joint avec `media`, le chemin rendu par `POST /api/media`, et son texte alternatif `mediaAlt`.\n\nUne question invalide répond 400 avec un message qui nomme le champ en défaut.':
    'Adds a question at the end of the quiz. Each question has a `type`, a question text (`prompt`, 500 characters at most), a time limit for answering in seconds (`timeLimit`) and content that depends on the type (`payload`). The type cannot be changed afterwards.\n\nThe reading phase (`readingTime`) lasts 6 seconds when the field is omitted. To attach an image, set `media` to the path returned by `POST /api/media` and put its alt text in `mediaAlt`.\n\nAn invalid question returns 400 with a message that names the offending field.',
  'Choix multiples': 'Multiple choice',
  'Vrai ou faux': 'True or false',
  'Réponse libre': 'Free text answer',
  Curseur: 'Slider',
  'Nuage de mots': 'Word cloud',
  Sondage: 'Poll',
  'Questions de la salle': 'Audience questions',
  'Question ajoutée.': 'Question added.',
  'Question invalide : le message nomme le champ en défaut.':
    'Invalid question: the message names the offending field.',
  'Modifier une question': 'Update a question',
  "Modifie les champs présents dans le corps, avec les mêmes règles qu'à l'ajout. Le type ne change pas : un champ `type` est ignoré, et un nouveau contenu `payload` doit être celui du type de la question, qu'il remplace en entier.":
    "Updates the fields present in the body, under the same rules as when adding a question. The type does not change: a `type` field is ignored, and a new `payload` must match the question's type; it replaces the existing content in full.",
  'Identifiant de la question (champ `id` de la question).': "Question ID (the question's `id` field).",
  'Question modifiée.': 'Question updated.',
  'Champ invalide, ou contenu qui ne correspond pas au type de la question.':
    "Invalid field, or content that does not match the question's type.",
  "Quiz ou question introuvable, ou question d'un autre quiz.":
    'Quiz or question not found, or the question belongs to another quiz.',
  'Supprimer une question': 'Delete a question',
  'Supprime la question. Les autres gardent leur ordre.\n\nUne question à laquelle des joueurs ont déjà répondu en partie ne peut plus être supprimée, car les rapports de partie en dépendent : la requête est refusée (409, code `question_has_answers`) et la question reste intacte.':
    'Deletes the question. The others keep their order.\n\nA question that players have already answered in a game can no longer be deleted, because game reports depend on it: the request is rejected (409, code `question_has_answers`) and the question is left untouched.',
  'Question supprimée, sans corps de réponse.': 'Question deleted, with no response body.',
  "Des joueurs ont déjà répondu à cette question en partie. Rien n'est supprimé.":
    'Players have already answered this question in a game. Nothing is deleted.',
  'Réordonner les questions': 'Reorder questions',
  'Donne au quiz un nouvel ordre de questions. La liste doit contenir toutes les questions du quiz, chacune une seule fois : une liste incomplète, avec un doublon ou un identifiant étranger au quiz est refusée (404) et rien ne change.':
    'Gives the quiz a new question order. The list must contain every question in the quiz, each exactly once: a list that is incomplete, has a duplicate or includes an ID that does not belong to the quiz is rejected (404) and nothing changes.',
  'Nouvel ordre enregistré.': 'New order saved.',
  "`orderedIds` absent ou qui n'est pas un tableau de chaînes.":
    '`orderedIds` is missing or is not an array of strings.',
  "Quiz introuvable, ou liste qui n'est pas exactement celle des questions du quiz.":
    "Quiz not found, or the list does not exactly match the quiz's questions.",
  'Lister les critères disponibles': 'List available filters',
  'Rend les thèmes, les difficultés, les publics et les langues du catalogue, les valeurs à utiliser dans les critères des autres routes de la bibliothèque.':
    'Returns the themes, difficulties, audiences and languages of the catalog: the values to use as filters in the other library routes.',
  'Critères du catalogue.': 'Catalog filters.',
  'Lister les quiz tout prêts': 'List ready-made quizzes',
  "Rend les quiz tout prêts du catalogue qui répondent aux critères, triés par titre. La liste n'est pas paginée. Le critère `search` n'existe pas ici et serait ignoré.":
    'Returns the ready-made quizzes in the catalog that match the filters, sorted by title. The list is not paginated. The `search` filter does not exist here and would be ignored.',
  'Identifiant du thème (voir `GET /api/library/meta`).': 'Theme ID (see `GET /api/library/meta`).',
  'Identifiant du thème.': 'Theme ID.',
  'Code de la langue, par exemple `fr` ou `en`.': 'Language code, for example `fr` or `en`.',
  'Code de la langue.': 'Language code.',
  'Difficulté.': 'Difficulty.',
  'Public visé. `enfants` et `adultes` retiennent aussi le contenu marqué `tous`.':
    'Target audience. `enfants` and `adultes` also match content marked `tous`.',
  'Quiz du catalogue.': 'Quizzes in the catalog.',
  'Critère invalide : difficulté ou public inconnu, ou texte trop long.':
    'Invalid filter: unknown difficulty or audience, or text too long.',
  'Lire un quiz tout prêt': 'Get a ready-made quiz',
  "Rend le quiz du catalogue et ses questions dans l'ordre, réponses comprises.":
    'Returns the catalog quiz and its questions in order, answers included.',
  'Identifiant du quiz dans le catalogue (champ `id` de la liste).':
    'ID of the quiz in the catalog (the `id` field from the list).',
  'Le quiz et ses questions.': 'The quiz and its questions.',
  'Quiz introuvable dans la bibliothèque.': 'Quiz not found in the library.',
  'Parcourir les questions': 'Browse questions',
  'Rend une page de questions du catalogue qui répondent aux critères, triées par identifiant, et leur nombre total. Les pages se parcourent avec `offset` et `limit` (100 au plus).\n\nPour tirer des questions au hasard plutôt que parcourir, utilisez `POST /api/library/draw`.':
    'Returns a page of catalog questions that match the filters, sorted by ID, along with their total count. Page through them with `offset` and `limit` (100 at most).\n\nTo draw random questions instead of browsing, use `POST /api/library/draw`.',
  "Texte cherché dans l'énoncé, sans tenir compte de la casse ni des accents.":
    'Text to search for in the question text, ignoring case and accents.',
  'Texte cherché.': 'Search text.',
  'Nombre de questions à sauter, pour lire la page suivante.': 'Number of questions to skip, to get to the next page.',
  'Taille de la page. 0 donne la valeur par défaut, une valeur supérieure à 100 est ramenée à 100.':
    'Page size. 0 uses the default value; a value above 100 is capped at 100.',
  'Une page de questions.': 'A page of questions.',
  'Nombre de questions qui répondent aux critères.': 'Number of questions that match the filters.',
  "Critère invalide, ou `offset` ou `limit` qui n'est pas un entier positif ou nul.":
    'Invalid filter, or `offset` or `limit` is not a non-negative integer.',
  'Tirer des questions au hasard': 'Draw random questions',
  "Tire au hasard, sans doublon, de 1 à 50 questions du catalogue qui répondent aux critères. `excludeIds` écarte des questions déjà vues. Le tirage en rend moins que demandé si le catalogue n'en a pas assez.\n\nLes questions tirées ne sont copiées nulle part : pour en faire un quiz, passez leurs identifiants à `POST /api/library/compose`.":
    'Draws 1 to 50 catalog questions at random, without duplicates, from those that match the filters. `excludeIds` leaves out questions already seen. The draw returns fewer questions than requested if the catalog does not have enough.\n\nThe drawn questions are not copied anywhere: to turn them into a quiz, pass their IDs to `POST /api/library/compose`.',
  'Questions tirées.': 'Drawn questions.',
  "Critères invalides, nombre hors bornes, ou trop d'identifiants à écarter.":
    'Invalid filters, count out of range, or too many IDs to exclude.',
  'Copier un quiz tout prêt': 'Copy a ready-made quiz',
  "Copie le quiz du catalogue et ses questions dans l'espace de la clé, au nom du propriétaire de la clé. La copie se modifie ensuite comme tout autre quiz ; elle garde l'attribution de sa source.\n\nLa requête n'a pas de corps : ne lui donnez pas d'en-tête `content-type: application/json`, qui ferait refuser un corps vide (400).":
    "Copies the catalog quiz and its questions into the key's workspace, on behalf of the key's owner. The copy can then be edited like any other quiz; it keeps the attribution of its source.\n\nThe request has no body: do not send a `content-type: application/json` header, or the empty body will be rejected (400).",
  "Quiz copié dans l'espace.": 'Quiz copied into the workspace.',
  'Composer un quiz de questions choisies': 'Build a quiz from selected questions',
  "Crée dans l'espace de la clé un quiz fait des questions du catalogue choisies, dans l'ordre donné : de 1 à 100 questions distinctes, et un titre de 200 caractères au plus. Les questions copiées gardent l'attribution de leur source.":
    "Creates a quiz in the key's workspace from the selected catalog questions, in the given order: 1 to 100 distinct questions, and a title of 200 characters at most. The copied questions keep the attribution of their source.",
  'Titre absent ou trop long, liste vide, trop longue ou avec un doublon.':
    'Title missing or too long, or a list that is empty, too long or contains a duplicate.',
  'Une des questions est inconnue du catalogue.': 'One of the questions is not in the catalog.',
  'Envoyer une image': 'Upload an image',
  "Enregistre une image PNG, JPEG, WebP ou GIF de 2 Mo au plus, envoyée comme fichier d'un formulaire `multipart/form-data`. Le nom du champ est libre (`file` par convention) : le premier fichier du formulaire est pris. Le format est reconnu d'après le contenu du fichier, jamais d'après son nom ou le type annoncé.\n\nUne image envoyée en binaire brut, hors formulaire (par exemple avec `content-type: image/png`), est refusée avant d'atteindre l'opération : 415 en anglais, code `FST_ERR_CTP_INVALID_MEDIA_TYPE`.\n\nLa réponse donne le chemin de l'image dans l'espace de la clé. Il se passe ensuite dans le champ `media` d'une question, avec un texte alternatif `mediaAlt`, ou dans `cover` d'un quiz. Seule une image de l'espace de la clé est acceptée dans une question.\n\nAvec curl : `curl -X POST <adresse>/api/media -H \"Authorization: Bearer $PENGOU_KEY\" -F \"file=@manchot.png\"`.":
    'Stores a PNG, JPEG, WebP or GIF image of 2 MB at most, sent as a file in a `multipart/form-data` form. The field name is up to you (`file` by convention): the first file in the form is used. The format is detected from the file\'s content, never from its name or declared type.\n\nAn image sent as raw binary, outside a form (for example with `content-type: image/png`), is rejected before it reaches the operation: 415 in English, code `FST_ERR_CTP_INVALID_MEDIA_TYPE`.\n\nThe response gives the path of the image in the key\'s workspace. Pass it in the `media` field of a question, with alt text in `mediaAlt`, or in the `cover` field of a quiz. A question only accepts an image from the key\'s workspace.\n\nWith curl: `curl -X POST <url>/api/media -H "Authorization: Bearer $PENGOU_KEY" -F "file=@manchot.png"`.',
  "L'image, 2 Mo au plus. Un seul fichier par requête ; le champ peut porter un autre nom.":
    'The image, 2 MB at most. One file per request; the field can have a different name.',
  "Image enregistrée : son chemin sur l'instance.": 'Image stored: its path on the instance.',
  "Aucun fichier dans le formulaire, ou corps JSON envoyé à la place d'un formulaire multipart.":
    'No file in the form, or a JSON body sent instead of a multipart form.',
  'Image de plus de 2 Mo.': 'Image larger than 2 MB.',
  "Le fichier n'est pas une image PNG, JPEG, WebP ou GIF (message de l'application).\n\nOu la requête n'est pas un formulaire `multipart/form-data` mais une image en binaire brut : refus de Fastify, en anglais, avec `statusCode` et `message`.":
    'The file is not a PNG, JPEG, WebP or GIF image (message from the application).\n\nOr the request is not a `multipart/form-data` form but a raw binary image: rejected by Fastify, in English, with `statusCode` and `message`.',
  'Format non reconnu': 'Unrecognized format',
  'Image en binaire brut': 'Raw binary image',
  'Lister les parties': 'List games',
  "Rend les parties de l'espace, les plus récentes d'abord, avec leur nombre de joueurs. Un propriétaire ou un administrateur voit toutes les parties de l'espace, un simple membre seulement celles qu'il a animées.\n\nUne valeur invalide de `limit` ou de `status` est ignorée plutôt que refusée.":
    'Returns the games in the workspace, most recent first, with their player counts. An owner or an admin sees every game in the workspace; a regular member sees only the ones they hosted.\n\nAn invalid value for `limit` or `status` is ignored rather than rejected.',
  'Nombre de parties, 200 au plus : une valeur supérieure est ramenée à 200.':
    'Number of games, 200 at most: a higher value is capped at 200.',
  'Statuts à retenir, séparés par des virgules (par exemple `ended,abandoned`). Les valeurs inconnues sont ignorées ; sans valeur connue, toutes les parties sont rendues.':
    'Statuses to include, separated by commas (for example `ended,abandoned`). Unknown values are ignored; with no known value, all games are returned.',
  "Parties de l'espace.": 'Games in the workspace.',
  "Lire le rapport d'une partie": 'Get a game report',
  "Rend le rapport complet de la partie : la partie, les statistiques de chaque question du quiz et le classement des joueurs.\n\nLes nuages de mots, les sondages et les questions de la salle n'ont pas de bonne réponse : leurs statistiques sont dans `wordcloud`, `poll` et `qna`, et ils ne comptent pas dans les réponses des joueurs.":
    "Returns the full report for the game: the game itself, the statistics for each question in the quiz and the player ranking.\n\nWord clouds, polls and audience questions have no correct answer: their statistics are in `wordcloud`, `poll` and `qna`, and they are not counted in the players' answers.",
  'Identifiant de la partie (champ `id` de la liste des parties).': 'Game ID (the `id` field from the list of games).',
  'Rapport de la partie.': 'The game report.',
  "Partie introuvable : elle n'existe pas, elle est dans un autre espace, ou un autre membre l'a animée alors que la clé est celle d'un simple membre.":
    'Game not found: it does not exist, it is in another workspace, or another member hosted it while the key belongs to a regular member.',
  'Exporter le rapport en CSV': 'Export the report as CSV',
  "Rend le rapport de la partie dans un fichier CSV : les scores des joueurs, puis les statistiques par question, puis une section par nuage de mots, par sondage et par étape de questions de la salle. Le séparateur est la virgule. Les titres des sections et des colonnes sont en français par défaut, en anglais ou en espagnol avec le paramètre `lang` ou l'en-tête `Accept-Language` ; le contenu saisi par l'hôte et les joueurs n'est jamais traduit.\n\nLe fichier est en UTF-8 et commence par une marque d'ordre des octets, pour que les tableurs en lisent bien les accents.":
    "Returns the game report as a CSV file: the players' scores, then the statistics per question, then one section per word cloud, per poll and per audience questions step. The separator is a comma. Section and column headings are in French by default, or in English or Spanish with the `lang` parameter or the `Accept-Language` header; content entered by the host and the players is never translated.\n\nThe file is encoded in UTF-8 and starts with a byte order mark, so that spreadsheet applications read accented characters correctly.",
  "Langue des titres des sections et des colonnes. Sans ce paramètre, celle de l'en-tête `Accept-Language`, puis le français.":
    'Language of the section and column headings. Without this parameter, the language of the `Accept-Language` header is used, falling back to French.',
  'Le rapport, en fichier CSV.': 'The report, as a CSV file.',
  'Nom de fichier proposé, tiré du code de la partie : `pengou-partie-<code>.csv`.':
    'Suggested file name, derived from the game code: `pengou-partie-<code>.csv`.',
  "Lister les membres de l'espace": 'List workspace members',
  "Rend les membres de l'espace avec leur rôle, du plus ancien au plus récent.\n\nCes routes demandent `workspace:manage`, que seuls un propriétaire ou un administrateur de l'espace exercent.":
    'Returns the members of the workspace with their roles, from the earliest to join to the most recent.\n\nThese routes require `workspace:manage`, which is only effective for an owner or an admin of the workspace.',
  "Identifiant de l'espace : obligatoirement celui de la clé, que rend `GET /api/whoami` (`workspace.tenantId`).":
    "Workspace ID: it must be the key's own workspace, as returned by `GET /api/whoami` (`workspace.tenantId`).",
  "Membres de l'espace.": 'Workspace members.',
  "L'identifiant d'espace n'a pas la forme d'un UUID.": 'The workspace ID is not in UUID format.',
  "Changer le rôle d'un membre": "Change a member's role",
  "Donne au membre le rôle `owner`, `admin` ou `member`. Seul un propriétaire peut nommer ou rétrograder un propriétaire, et le dernier propriétaire de l'espace ne peut pas être rétrogradé.\n\nUn membre qui perd le droit de gérer l'espace voit ses invitations en attente révoquées.\n\nCes routes demandent `workspace:manage`, que seuls un propriétaire ou un administrateur de l'espace exercent.":
    'Gives the member the `owner`, `admin` or `member` role. Only an owner can make someone an owner or demote an owner, and the last owner of the workspace cannot be demoted.\n\nA member who loses the right to manage the workspace has their pending invitations revoked.\n\nThese routes require `workspace:manage`, which is only effective for an owner or an admin of the workspace.',
  'Identifiant du membre (champ `userId` de la liste des membres).':
    'Member ID (the `userId` field from the list of members).',
  'Rôle enregistré.': 'Role saved.',
  "Rôle absent ou inconnu, ou identifiant d'espace invalide.": 'Role missing or unknown, or invalid workspace ID.',
  "Cet utilisateur n'est pas membre de l'espace.": 'This user is not a member of the workspace.',
  "Le membre visé est le dernier propriétaire de l'espace.": 'The targeted member is the last owner of the workspace.',
  "Retirer un membre de l'espace": 'Remove a member from the workspace',
  "Retire le membre de l'espace. Ses invitations en attente sont révoquées, et ses clés API et applications connectées liées à cet espace sont supprimées : elles ne reviennent pas s'il est invité de nouveau. Ses quiz restent dans l'espace.\n\nSeul un propriétaire peut retirer un propriétaire, et le dernier propriétaire ne peut pas être retiré.\n\nCes routes demandent `workspace:manage`, que seuls un propriétaire ou un administrateur de l'espace exercent.":
    'Removes the member from the workspace. Their pending invitations are revoked, and their API keys and connected apps tied to this workspace are deleted: they do not come back if the member is invited again. Their quizzes stay in the workspace.\n\nOnly an owner can remove an owner, and the last owner cannot be removed.\n\nThese routes require `workspace:manage`, which is only effective for an owner or an admin of the workspace.',
  'Membre retiré.': 'Member removed.',
  'Lister les invitations en attente': 'List pending invitations',
  "Rend les invitations de l'espace qui n'ont été ni acceptées ni révoquées, expirées comprises. Les jetons n'y figurent pas : un jeton n'est rendu qu'à la création et au renvoi.\n\nCes routes demandent `workspace:manage`, que seuls un propriétaire ou un administrateur de l'espace exercent.":
    "Returns the workspace's invitations that have been neither accepted nor revoked, expired ones included. Tokens are not included: a token is only returned when an invitation is created or resent.\n\nThese routes require `workspace:manage`, which is only effective for an owner or an admin of the workspace.",
  'Invitations en attente.': 'Pending invitations.',
  "Inviter une personne dans l'espace": 'Invite someone to the workspace',
  "Crée une invitation pour l'adresse donnée, avec le rôle `admin` ou `member` (`member` si le champ est absent ou `null`). Tout autre rôle est refusé (400), `owner` compris : la propriété d'un espace ne se donne pas par invitation, nommez propriétaire un membre existant.\n\nL'invitation est valable 7 jours. Sur une instance qui envoie des e-mails, elle part aussitôt à l'adresse invitée : `emailSent` dit si l'envoi a réussi. La réponse porte toujours le jeton, et le lien `{{baseUrl}}/invitations/<jeton>` peut aussi être transmis à la main.\n\nLes créations et les renvois sont limités à 20 par heure et par utilisateur.\n\nCes routes demandent `workspace:manage`, que seuls un propriétaire ou un administrateur de l'espace exercent.":
    'Creates an invitation for the given email address, with the `admin` or `member` role (`member` if the field is missing or `null`). Any other role is rejected (400), `owner` included: ownership of a workspace cannot be granted by invitation; make an existing member an owner instead.\n\nThe invitation is valid for 7 days. On an instance that sends emails, it is sent to the invited address right away: `emailSent` tells you whether the email was sent. The response always includes the token, and the link `{{baseUrl}}/invitations/<token>` can also be shared by hand.\n\nInvitation creations and resends are limited to 20 per hour per user.\n\nThese routes require `workspace:manage`, which is only effective for an owner or an admin of the workspace.',
  'Invitation créée.': 'Invitation created.',
  "Adresse invalide, ou domaine qui ne peut pas recevoir d'e-mails (sur une instance qui le vérifie), rôle présent mais autre que `admin` ou `member` (`owner` compris), ou identifiant d'espace invalide.":
    'Invalid email address, or a domain that cannot receive emails (on an instance that checks this), a role that is present but is neither `admin` nor `member` (`owner` included), or an invalid workspace ID.',
  'Adresse invalide': 'Invalid email address',
  'Rôle invalide': 'Invalid role',
  'Renvoyer une invitation': 'Resend an invitation',
  "Donne à l'invitation en attente un nouveau jeton et 7 nouveaux jours de validité, puis la renvoie par e-mail. L'ancien lien cesse de fonctionner, et l'invitation passe au nom du propriétaire de la clé.\n\nL'invitation est valable 7 jours. Sur une instance qui envoie des e-mails, elle part aussitôt à l'adresse invitée : `emailSent` dit si l'envoi a réussi. La réponse porte toujours le jeton, et le lien `{{baseUrl}}/invitations/<jeton>` peut aussi être transmis à la main.\n\nLes créations et les renvois sont limités à 20 par heure et par utilisateur.\n\nLa requête n'a pas de corps : ne lui donnez pas d'en-tête `content-type: application/json`, qui ferait refuser un corps vide (400).\n\nCes routes demandent `workspace:manage`, que seuls un propriétaire ou un administrateur de l'espace exercent.":
    "Gives the pending invitation a new token and a fresh 7-day validity period, then resends it by email. The old link stops working, and the invitation is now issued in the name of the key's owner.\n\nThe invitation is valid for 7 days. On an instance that sends emails, it is sent to the invited address right away: `emailSent` tells you whether the email was sent. The response always includes the token, and the link `{{baseUrl}}/invitations/<token>` can also be shared by hand.\n\nInvitation creations and resends are limited to 20 per hour per user.\n\nThe request has no body: do not send a `content-type: application/json` header, or the empty body will be rejected (400).\n\nThese routes require `workspace:manage`, which is only effective for an owner or an admin of the workspace.",
  "Identifiant de l'invitation (champ `id`).": 'Invitation ID (the `id` field).',
  'Invitation renvoyée.': 'Invitation resent.',
  "Aucune invitation en attente avec cet identifiant dans l'espace.":
    'No pending invitation with this ID in the workspace.',
  'Révoquer une invitation': 'Revoke an invitation',
  "Révoque l'invitation en attente : son lien cesse de fonctionner.\n\nCes routes demandent `workspace:manage`, que seuls un propriétaire ou un administrateur de l'espace exercent.":
    'Revokes the pending invitation: its link stops working.\n\nThese routes require `workspace:manage`, which is only effective for an owner or an admin of the workspace.',
  'Invitation révoquée.': 'Invitation revoked.',
  "Clé API créée dans l'application, sur l'écran « Accès API et IA ». Elle commence par `pengou_` et se passe dans l'en-tête `Authorization: Bearer pengou_...`, jamais dans l'adresse.\n\nUne clé est liée à un seul espace de travail et ne donne jamais plus de droits que son propriétaire n'en a dans cet espace.":
    'API key created in the app, on the "API and AI access" screen. It starts with `pengou_` and is sent in the `Authorization: Bearer pengou_...` header, never in the URL.\n\nA key is tied to a single workspace and never grants more rights than its owner has in that workspace.',
  "Réponse d'erreur. Le message est en français, ou dans la langue demandée par l'en-tête `Accept-Language` (`en` ou `es`), et peut changer ; quand il est présent, le code est stable et c'est lui qu'un script doit tester.":
    'Error response. The message is in French, or in the language requested by the `Accept-Language` header (`en` or `es`), and may change; the code, when present, is stable and is what a script should test.',
  'Message lisible, en français par défaut.': 'Human-readable message, in French by default.',
  "Code stable de l'erreur, absent pour certaines erreurs.": 'Stable error code, absent for some errors.',
  'Avec `INSUFFICIENT_SCOPE` : les permissions que la route exige.':
    'With `INSUFFICIENT_SCOPE`: the permissions the route requires.',
  "Permission d'une clé. Les libellés des permissions sont dans `x-pengou-scope-labels`.":
    'A key permission. The permission labels are in `x-pengou-scope-labels`.',
  'Rôle dans un espace : propriétaire (`owner`), administrateur (`admin`) ou membre (`member`).':
    'Role in a workspace: owner (`owner`), admin (`admin`) or member (`member`).',
  'Propriétaire de la clé.': "The key's owner.",
  "Identifiant de l'utilisateur.": 'User ID.',
  "Moyen d'accès : toujours `api-key` avec une clé.": 'Access method: always `api-key` with a key.',
  'Espace lié à la clé, et rôle actuel du propriétaire dans cet espace.':
    "Workspace the key is tied to, and the owner's current role in that workspace.",
  "Identifiant de l'espace.": 'Workspace ID.',
  "Permissions effectivement exercées : celles de la clé que le rôle actuel permet, dans l'ordre du catalogue.":
    'Effective permissions: those of the key that the current role allows, in the order of the permission catalog.',
  "Date d'expiration de la clé.": 'Expiration date of the key.',
  "Attribution d'un contenu de la bibliothèque : sa source et sa licence.":
    'Attribution of library content: its source and its license.',
  'Nom de la source.': 'Name of the source.',
  'Licence du contenu.': 'License of the content.',
  'Adresse de la source.': 'URL of the source.',
  'Espace de travail du quiz.': "The quiz's workspace.",
  "Identifiant de l'utilisateur auteur du quiz.": 'ID of the user who authored the quiz.',
  'Titre du quiz.': 'Quiz title.',
  'Description, ou `null`.': 'Description, or `null`.',
  "Adresse de l'image de couverture, ou `null`.": 'URL of the cover image, or `null`.',
  'Attribution du contenu copié depuis la bibliothèque, ou `null` pour un quiz créé à la main.':
    'Attribution of the content copied from the library, or `null` for a quiz created by hand.',
  'Date de création.': 'Creation date.',
  "Date du dernier appel réussi à la modification du quiz (`PATCH`), même s'il n'a rien changé. Les changements de questions, l'archivage et la restauration ne la modifient pas.":
    'Date of the last successful call to the quiz update operation (`PATCH`), even if it changed nothing. Changes to questions, archiving and restoring do not affect it.',
  "Date d'archivage, ou `null` pour un quiz actif.": 'Archive date, or `null` for an active quiz.',
  'Quiz tel que la liste le rend : le quiz et son nombre de questions.':
    'Quiz as returned by the list: the quiz and its question count.',
  'Nombre de questions du quiz.': 'Number of questions in the quiz.',
  "Titre du quiz, qui ne peut pas être vide ni fait seulement d'espaces.":
    'Quiz title, which cannot be empty or consist only of whitespace.',
  'Description, facultative.': 'Description, optional.',
  'Seuls les champs présents sont modifiés.': 'Only the fields present are updated.',
  'Nouveau titre, non vide.': 'New title, not empty.',
  'Nouvelle description ; `null` la retire.': 'New description; `null` removes it.',
  'Image de couverture : une adresse `http` ou `https`, ou un chemin relatif comme celui que rend `POST /api/media`. `null` la retire.':
    'Cover image: an `http` or `https` URL, or a relative path such as the one returned by `POST /api/media`. `null` removes it.',
  '`mcq` : choix multiples, `truefalse` : vrai ou faux, `text` : réponse libre, `slider` : curseur, `wordcloud` : nuage de mots, `poll` : sondage, `qna` : questions de la salle.':
    '`mcq`: multiple choice, `truefalse`: true or false, `text`: free text answer, `slider`: slider, `wordcloud`: word cloud, `poll`: poll, `qna`: audience questions.',
  'Question à choix multiples : de 2 à 6 options, dont au moins une correcte. Le joueur choisit une option, et sa réponse est juste si cette option est correcte.':
    'Multiple choice question: 2 to 6 options, at least one of them correct. The player picks one option, and the answer is right if that option is correct.',
  "Options proposées aux joueurs, dans l'ordre d'affichage. Au moins une doit être correcte.":
    'Options offered to players, in display order. At least one must be correct.',
  'Affirmation à juger vraie ou fausse.': 'Statement to be judged true or false.',
  "Vrai si l'affirmation est vraie.": 'True if the statement is true.',
  'Réponse libre saisie par les joueurs, comparée aux réponses acceptées sans tenir compte des accents ni, par défaut, de la casse.':
    'Free text answer typed by players, compared with the accepted answers ignoring accents and, by default, case.',
  'Réponses acceptées, de 1 à 20.': 'Accepted answers, from 1 to 20.',
  'Vrai pour que la casse compte dans la comparaison.': 'True to make the comparison case-sensitive.',
  'Valeur numérique à placer sur un curseur. `min` doit être inférieur à `max`, et `correct` compris entre les deux.':
    'Numeric value to place on a slider. `min` must be lower than `max`, and `correct` must lie between the two.',
  'Borne basse du curseur.': 'Lower bound of the slider.',
  'Borne haute du curseur, supérieure à `min`.': 'Upper bound of the slider, greater than `min`.',
  'Bonne réponse, entre `min` et `max`.': 'Correct answer, between `min` and `max`.',
  'Pas du curseur, strictement positif. Facultatif.': 'Slider step, strictly positive. Optional.',
  'Nuage de mots : les joueurs proposent des mots, sans bonne réponse ni points. Le contenu est un objet vide.':
    'Word cloud: players submit words, with no correct answer and no points. The content is an empty object.',
  'Sondage : de 2 à 6 options, sans bonne réponse ni points.':
    'Poll: 2 to 6 options, with no correct answer and no points.',
  "Questions de la salle : les joueurs proposent des textes (200 caractères au plus, 3 par joueur et 500 par partie), l'animateur prépare la liste, puis les joueurs votent pour 3 propositions au plus ; sans bonne réponse ni points. Le `timeLimit` de la question est la durée de la saisie. Tous les champs du contenu sont facultatifs : un objet vide donne les valeurs par défaut.":
    "Audience questions: players submit texts (200 characters at most, 3 per player and 500 per game), the host prepares the list, then players vote for up to 3 submissions; with no correct answer and no points. The question's `timeLimit` is the duration of the submission phase. Every field of the content is optional: an empty object gives the default values.",
  "`validated` : une proposition ne s'affiche qu'une fois retenue par l'animateur. `direct` : elle s'affiche dès son arrivée, et l'animateur peut la retirer. Par défaut `validated`.":
    '`validated`: a submission is only displayed once the host has kept it. `direct`: it is displayed as soon as it arrives, and the host can remove it. Defaults to `validated`.',
  "Vrai pour que rien ne relie une proposition à son auteur une fois l'étape terminée ; faux pour afficher le pseudo de l'auteur à côté de sa proposition, dans la partie, le rapport et l'export. Par défaut vrai.":
    "True so that nothing links a submission to its author once the step is over; false to display the author's nickname next to the submission, during the game, in the report and in the export. Defaults to true.",
  'Durée du vote, en secondes, de 10 à 600. Par défaut 60.':
    'Duration of the vote, in seconds, from 10 to 600. Defaults to 60.',
  "Options proposées aux joueurs, dans l'ordre d'affichage.": 'Options offered to players, in display order.',
  'Vrai pour autoriser plusieurs choix par joueur.': 'True to allow several choices per player.',
  "Contenu propre au type de la question, tel qu'un corps de requête l'envoie. Les champs inconnus y sont refusés par le schéma (le serveur, lui, les ignore).":
    'Content specific to the question type, as sent in a request body. Unknown fields are rejected by the schema (the server itself ignores them).',
  "Contenu propre au type de la question, tel qu'une réponse le rend : celui du `type` de la question. Des champs peuvent s'y ajouter sans préavis.":
    "Content specific to the question type, as returned in a response: the content for the question's `type`. Fields may be added to it without notice.",
  'Identifiant de la question.': 'Question ID.',
  'Quiz de la question.': 'Quiz the question belongs to.',
  'Énoncé.': 'Question text.',
  "Chemin de l'image de la question, ou `null`.": "Path of the question's image, or `null`.",
  "Texte alternatif de l'image, ou `null`.": 'Alt text of the image, or `null`.',
  'Temps de réponse, en secondes.': 'Time allowed to answer, in seconds.',
  'Temps de lecture, en secondes.': 'Reading time, in seconds.',
  "Rang de la question : le quiz se joue dans l'ordre croissant de ce champ. Une suppression peut y laisser des trous.":
    'Position of the question: the quiz is played in ascending order of this field. Deleting a question can leave gaps.',
  'Attribution, pour une question copiée depuis la bibliothèque ; `null` sinon.':
    'Attribution, for a question copied from the library; `null` otherwise.',
  'Question à ajouter. Le contenu (`payload`) dépend du type, qui ne pourra plus changer.':
    'Question to add. The content (`payload`) depends on the type, which cannot be changed afterwards.',
  'Type de la question.': 'Question type.',
  "Énoncé, tel que les joueurs le liront. Il ne peut pas être vide ni fait seulement d'espaces.":
    'Question text, as players will read it. It cannot be empty or consist only of whitespace.',
  "Temps de lecture de l'énoncé avant l'ouverture des réponses, en secondes. 0 supprime la phase de lecture.":
    'Time to read the question text before answering opens, in seconds. 0 removes the reading phase.',
  "Chemin d'une image envoyée par `POST /api/media` dans l'espace de la clé. Une adresse externe ou l'image d'un autre espace est refusée.":
    "Path of an image uploaded with `POST /api/media` to the key's workspace. An external URL or an image from another workspace is rejected.",
  "Texte alternatif de l'image, lu aux joueurs qui ne la voient pas.":
    'Alt text of the image, read out to players who cannot see it.',
  'Contenu propre au type.': 'Content specific to the type.',
  'Seuls les champs présents sont modifiés. Le type ne change pas : un contenu (`payload`) est validé contre le type de la question.':
    "Only the fields present are updated. The type does not change: any content (`payload`) is validated against the question's type.",
  'Nouveau contenu, du type de la question.': "New content, matching the question's type.",
  "Chemin d'une image envoyée par `POST /api/media` dans l'espace de la clé. Une adresse externe ou l'image d'un autre espace est refusée. `null` retire l'image, et son texte alternatif si le corps n'en fournit pas.":
    "Path of an image uploaded with `POST /api/media` to the key's workspace. An external URL or an image from another workspace is rejected. `null` removes the image, along with its alt text if the body does not provide one.",
  "Texte alternatif de l'image ; `null` ou une chaîne vide le retire.":
    'Alt text of the image; `null` or an empty string removes it.',
  "Identifiants de toutes les questions du quiz, chacune une fois, dans le nouvel ordre. Une liste incomplète, avec un doublon ou une question d'un autre quiz répond 404.":
    'IDs of all the questions in the quiz, each exactly once, in the new order. A list that is incomplete, has a duplicate or includes a question from another quiz returns 404.',
  'Identifiant du thème, à passer dans le critère `theme`.': 'Theme ID, to pass in the `theme` filter.',
  'Libellé du thème.': 'Theme label.',
  'Public visé. Comme critère, `enfants` et `adultes` retiennent aussi le contenu marqué `tous`.':
    'Target audience. As a filter, `enfants` and `adultes` also match content marked `tous`.',
  'Thèmes, par libellé.': 'Themes, sorted by label.',
  'Codes des langues présentes dans le catalogue (`fr`, `en`…).':
    'Codes of the languages present in the catalog (`fr`, `en`…).',
  'Identifiant de la question dans le catalogue.': 'ID of the question in the catalog.',
  'Identifiant du quiz dans le catalogue.': 'ID of the quiz in the catalog.',
  'Nombre de questions.': 'Number of questions.',
  'Critères facultatifs ; une valeur vide est ignorée.': 'Optional filters; an empty value is ignored.',
  "Nombre de questions voulues. Le tirage en rend moins si le catalogue n'en a pas assez.":
    'Number of questions wanted. The draw returns fewer if the catalog does not have enough.',
  "Identifiant d'une question du catalogue ; une chaîne faite seulement d'espaces est refusée.":
    'ID of a catalog question; a string consisting only of whitespace is rejected.',
  'Identifiants de questions à écarter, par exemple celles déjà tirées.':
    'IDs of questions to exclude, for example those already drawn.',
  'Titre du nouveau quiz.': 'Title of the new quiz.',
  "Questions du catalogue, dans l'ordre du quiz, chacune une fois.":
    'Catalog questions, in quiz order, each exactly once.',
  "Chemin de l'image sur l'instance, à passer dans le champ `media` d'une question ou `cover` d'un quiz.":
    'Path of the image on the instance, to pass in the `media` field of a question or the `cover` field of a quiz.',
  "État de la partie : salle d'attente (`lobby`), en cours (`active`), terminée (`ended`) ou abandonnée faute d'activité (`abandoned`).":
    'Game status: lobby (`lobby`), in progress (`active`), finished (`ended`) or abandoned for lack of activity (`abandoned`).',
  'Identifiant de la partie.': 'Game ID.',
  'Code que les joueurs ont saisi pour rejoindre la partie.': 'Code that players entered to join the game.',
  "Début de la partie, ou `null` si elle n'a pas commencé.": 'Start of the game, or `null` if it has not started.',
  'Fin de la partie, ou `null`.': 'End of the game, or `null`.',
  'Quiz joué.': 'Quiz played.',
  'Titre actuel du quiz joué.': 'Current title of the quiz played.',
  'Nombre de joueurs.': 'Number of players.',
  'Début de la partie, ou `null`.': 'Start of the game, or `null`.',
  "Statistiques de chaque question du quiz, dans l'ordre du quiz, y compris sans réponse.":
    'Statistics for each question in the quiz, in quiz order, including questions that received no answers.',
  'Réponses données ; pour un sondage, le nombre de votants ; 0 pour des questions de la salle, dont les votants sont dans `qna`.':
    'Number of answers given; for a poll, the number of voters; 0 for audience questions, whose voters are in `qna`.',
  'Réponses justes ; `null` pour un nuage de mots, un sondage ou des questions de la salle.':
    'Number of correct answers; `null` for a word cloud, a poll or audience questions.',
  'Temps de réponse moyen en millisecondes ; `null` sans réponse, et pour un nuage de mots, un sondage ou des questions de la salle.':
    'Average answer time in milliseconds; `null` when there are no answers, and for a word cloud, a poll or audience questions.',
  'Pour un nuage de mots, les mots proposés ; `null` pour les autres types.':
    'For a word cloud, the words submitted; `null` for other types.',
  'Joueurs ayant proposé un mot.': 'Number of players who submitted a word.',
  'Mots proposés, tous joueurs confondus.': 'Number of words submitted, across all players.',
  'Mots regroupés, du plus fréquent au moins fréquent.': 'Grouped words, from most to least frequent.',
  'Pour un sondage, la répartition des votes ; `null` pour les autres types.':
    'For a poll, the breakdown of votes; `null` for other types.',
  'Pour des questions de la salle, le classement des propositions retenues ; `null` pour les autres types. Une étape passée sans vote rend des compteurs à 0 et une liste vide.':
    'For audience questions, the ranking of the submissions kept for the vote; `null` for the other types. A step skipped without a vote returns counters at 0 and an empty list.',
  "Propositions reçues pendant la saisie, y compris celles que l'animateur a retirées.":
    'Submissions received during the submission phase, including those the host removed.',
  "Vrai si l'étape était anonyme : aucun pseudo n'est alors rendu.":
    'True if the step was anonymous: no nickname is returned in that case.',
  "Propositions retenues pour le vote, de la plus votée à la moins votée, à égalité dans leur ordre d'arrivée. Les propositions retirées ne sont pas conservées.":
    'Submissions kept for the vote, from the most voted to the least voted, ties in order of arrival. Removed submissions are not kept.',
  'Rang, à partir de 1.': 'Rank, starting from 1.',
  "Pseudo de l'auteur, ou `null` si l'étape était anonyme.":
    "The author's nickname, or `null` if the step was anonymous.",
  'Joueurs ayant voté.': 'Number of players who voted.',
  'Vrai si plusieurs choix étaient permis.': 'True if several choices were allowed.',
  'Joueurs, du meilleur score au moins bon.': 'Players, from the highest score to the lowest.',
  'Identifiant du joueur dans la partie.': 'ID of the player in the game.',
  'Pseudo choisi par le joueur.': 'Nickname chosen by the player.',
  'Score final.': 'Final score.',
  'Réponses justes, hors nuages de mots, sondages et questions de la salle.':
    'Number of correct answers, excluding word clouds, polls and audience questions.',
  'Réponses données, hors nuages de mots, sondages et questions de la salle.':
    'Number of answers given, excluding word clouds, polls and audience questions.',
  "Date d'arrivée dans l'espace.": 'Date the member joined the workspace.',
  'Nouveau rôle.': 'New role.',
  "Identifiant de l'invitation.": 'Invitation ID.',
  'Espace auquel elle donne accès.': 'Workspace it gives access to.',
  'Adresse invitée.': 'Invited email address.',
  "Rôle donné à l'acceptation.": 'Role granted on acceptance.',
  "Utilisateur qui l'a créée ou renvoyée en dernier.": 'User who created it or last resent it.',
  'En attente (`pending`), acceptée (`accepted`) ou révoquée (`revoked`).':
    'Pending (`pending`), accepted (`accepted`) or revoked (`revoked`).',
  "Fin de validité de l'invitation.": 'Expiration date of the invitation.',
  "Date d'acceptation, ou `null`.": 'Acceptance date, or `null`.',
  "Date du dernier envoi par e-mail réussi, ou `null` si aucun e-mail n'est parti.":
    'Date the invitation email was last sent successfully, or `null` if no email has been sent.',
  'Adresse à inviter.': 'Email address to invite.',
  "Rôle donné à l'acceptation, `member` si le champ est absent ou `null`. Toute autre valeur, `owner` compris, est refusée (400).":
    'Role granted on acceptance, `member` if the field is missing or `null`. Any other value, `owner` included, is rejected (400).',
  "L'invitation, avec son jeton.": 'The invitation, with its token.',
  "Jeton de l'invitation. Il n'est rendu qu'à la création et au renvoi ; quiconque le détient peut accepter l'invitation.":
    'Invitation token. It is only returned when the invitation is created or resent; anyone who holds it can accept the invitation.',
  "Vrai si l'e-mail d'invitation est parti. Faux sur une instance sans envoi d'e-mails.":
    'True if the invitation email was sent. False on an instance that does not send emails.',
  "Présent quand l'e-mail n'a pas été envoyé parce que l'adresse de l'auteur n'est pas confirmée (instance à plusieurs espaces, comme le service hébergé).":
    "Present when the email was not sent because the inviter's email address is not confirmed (multi-workspace instance, such as the hosted service).",
  "`INVALID_API_KEY`, avec l'en-tête `WWW-Authenticate: Bearer` : l'en-tête `Authorization` porte le schéma `Bearer`, mais la clé est vide, inconnue, expirée ou révoquée, ou son propriétaire n'a plus accès à l'espace. Les causes ne sont volontairement pas distinguées.\n\nSans code ni `WWW-Authenticate` : la requête n'a pas d'en-tête `Authorization`, ou il porte un autre schéma que `Bearer` (`Basic`, par exemple). La route cherche alors une session de l'application et n'en trouve pas.":
    '`INVALID_API_KEY`, with the `WWW-Authenticate: Bearer` header: the `Authorization` header uses the `Bearer` scheme, but the key is empty, unknown, expired or revoked, or its owner no longer has access to the workspace. These causes are deliberately not distinguished.\n\nNo code and no `WWW-Authenticate`: the request has no `Authorization` header, or the header uses a scheme other than `Bearer` (`Basic`, for example). The route then looks for an app session and finds none.',
  'Seulement avec `INVALID_API_KEY`, et vaut alors `Bearer`.':
    'Only with `INVALID_API_KEY`, in which case its value is `Bearer`.',
  'Clé invalide, expirée ou révoquée': 'Invalid, expired or revoked key',
  'Aucune clé dans la requête': 'No key in the request',
  "`RATE_LIMITED` : la clé a dépassé sa limite de {{rateLimit}} requêtes par minute. La requête n'a pas été traitée.\n\nSans code, avec les champs `statusCode` et `message` : la limite générale par adresse IP, qui s'applique en plus, est dépassée.":
    "`RATE_LIMITED`: the key has exceeded its limit of {{rateLimit}} requests per minute. The request was not processed.\n\nNo code, with the `statusCode` and `message` fields: the general per-IP-address limit, which applies on top of the key's limit, has been exceeded.",
  'Nombre de secondes à attendre avant de réessayer.': 'Number of seconds to wait before retrying.',
  'Limite de la clé': 'Key rate limit',
  "Limite de l'adresse IP": 'IP address rate limit',
  "`RATE_LIMITED` : la clé a dépassé sa limite de {{rateLimit}} requêtes par minute. La requête n'a pas été traitée.\n\nSans code, avec les champs `statusCode` et `message` : la limite générale par adresse IP, qui s'applique en plus, est dépassée.\n\nSans code : plus de 20 invitations créées ou renvoyées en une heure par l'utilisateur, toutes routes confondues.":
    "`RATE_LIMITED`: the key has exceeded its limit of {{rateLimit}} requests per minute. The request was not processed.\n\nNo code, with the `statusCode` and `message` fields: the general per-IP-address limit, which applies on top of the key's limit, has been exceeded.\n\nNo code: the user has created or resent more than 20 invitations in one hour, across all routes.",
  "Trop d'invitations": 'Too many invitations',
  "`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.":
    "`TERMS_ACCEPTANCE_REQUIRED`: the instance has published new terms of use that the key's owner has not yet accepted. The owner must sign in to the app to accept them.",
  "Conditions d'utilisation à accepter": 'Terms of use to accept',
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.":
    "`INSUFFICIENT_SCOPE`: the key lacks the permissions the route requires, or its owner no longer has the role that allows them (a user who becomes a regular member loses `workspace:manage`). The `required` field lists the required permissions.\n\n`TERMS_ACCEPTANCE_REQUIRED`: the instance has published new terms of use that the key's owner has not yet accepted. The owner must sign in to the app to accept them.",
  'Permission manquante': 'Missing permission',
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.\n\nSans code, avant même la lecture de la clé : la requête porte un en-tête `Origin` étranger à l'instance, ou, sans `Origin`, un en-tête `Sec-Fetch-Site` qui vaut `cross-site` ou `same-site`. Un script n'envoie pas ces en-têtes ; un navigateur, si.":
    "`INSUFFICIENT_SCOPE`: the key lacks the permissions the route requires, or its owner no longer has the role that allows them (a user who becomes a regular member loses `workspace:manage`). The `required` field lists the required permissions.\n\n`TERMS_ACCEPTANCE_REQUIRED`: the instance has published new terms of use that the key's owner has not yet accepted. The owner must sign in to the app to accept them.\n\nNo code, before the key is even read: the request carries an `Origin` header that does not match the instance, or, without `Origin`, a `Sec-Fetch-Site` header set to `cross-site` or `same-site`. A script does not send these headers; a browser does.",
  'Origine non autorisée': 'Origin not allowed',
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.\n\nSans code : l'en-tête facultatif `x-tenant-id` désigne un autre espace que celui de la clé.":
    "`INSUFFICIENT_SCOPE`: the key lacks the permissions the route requires, or its owner no longer has the role that allows them (a user who becomes a regular member loses `workspace:manage`). The `required` field lists the required permissions.\n\n`TERMS_ACCEPTANCE_REQUIRED`: the instance has published new terms of use that the key's owner has not yet accepted. The owner must sign in to the app to accept them.\n\nNo code: the optional `x-tenant-id` header refers to a workspace other than the key's.",
  'Autre espace': 'Another workspace',
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.\n\nSans code : l'en-tête facultatif `x-tenant-id` désigne un autre espace que celui de la clé.\n\nSans code, avant même la lecture de la clé : la requête porte un en-tête `Origin` étranger à l'instance, ou, sans `Origin`, un en-tête `Sec-Fetch-Site` qui vaut `cross-site` ou `same-site`. Un script n'envoie pas ces en-têtes ; un navigateur, si.":
    "`INSUFFICIENT_SCOPE`: the key lacks the permissions the route requires, or its owner no longer has the role that allows them (a user who becomes a regular member loses `workspace:manage`). The `required` field lists the required permissions.\n\n`TERMS_ACCEPTANCE_REQUIRED`: the instance has published new terms of use that the key's owner has not yet accepted. The owner must sign in to the app to accept them.\n\nNo code: the optional `x-tenant-id` header refers to a workspace other than the key's.\n\nNo code, before the key is even read: the request carries an `Origin` header that does not match the instance, or, without `Origin`, a `Sec-Fetch-Site` header set to `cross-site` or `same-site`. A script does not send these headers; a browser does.",
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.\n\nSans code : l'en-tête facultatif `x-tenant-id` désigne un autre espace que celui de la clé.\n\n`email_unverified_quiz_limit` : sur une instance à plusieurs espaces qui envoie des e-mails, comme le service hébergé, un compte à l'adresse non confirmée ne possède qu'un quiz actif. Il doit confirmer son adresse pour en créer d'autres.\n\n`workspace_quiz_limit` : l'espace compte déjà {{quizMax}} quiz, archivés compris, le maximum de cette instance. Supprimez des quiz pour en créer d'autres.\n\nSans code, avant même la lecture de la clé : la requête porte un en-tête `Origin` étranger à l'instance, ou, sans `Origin`, un en-tête `Sec-Fetch-Site` qui vaut `cross-site` ou `same-site`. Un script n'envoie pas ces en-têtes ; un navigateur, si.":
    "`INSUFFICIENT_SCOPE`: the key lacks the permissions the route requires, or its owner no longer has the role that allows them (a user who becomes a regular member loses `workspace:manage`). The `required` field lists the required permissions.\n\n`TERMS_ACCEPTANCE_REQUIRED`: the instance has published new terms of use that the key's owner has not yet accepted. The owner must sign in to the app to accept them.\n\nNo code: the optional `x-tenant-id` header refers to a workspace other than the key's.\n\n`email_unverified_quiz_limit`: on a multi-workspace instance that sends emails, such as the hosted service, an account with an unconfirmed email address can own only one active quiz. Its owner must confirm the address to create more.\n\n`workspace_quiz_limit`: the workspace already has {{quizMax}} quizzes, archived ones included, which is the maximum on this instance. Delete some quizzes to create new ones.\n\nNo code, before the key is even read: the request carries an `Origin` header that does not match the instance, or, without `Origin`, a `Sec-Fetch-Site` header set to `cross-site` or `same-site`. A script does not send these headers; a browser does.",
  'Adresse non confirmée': 'Unconfirmed email address',
  "Plafond de l'espace": 'Workspace quiz limit',
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.\n\nSans code : l'en-tête facultatif `x-tenant-id` désigne un autre espace que celui de la clé.\n\n`email_unverified_quiz_limit` : sur une instance à plusieurs espaces qui envoie des e-mails, comme le service hébergé, un compte à l'adresse non confirmée ne possède qu'un quiz actif. Il doit confirmer son adresse pour en créer d'autres.\n\nSans code, avant même la lecture de la clé : la requête porte un en-tête `Origin` étranger à l'instance, ou, sans `Origin`, un en-tête `Sec-Fetch-Site` qui vaut `cross-site` ou `same-site`. Un script n'envoie pas ces en-têtes ; un navigateur, si.":
    "`INSUFFICIENT_SCOPE`: the key lacks the permissions the route requires, or its owner no longer has the role that allows them (a user who becomes a regular member loses `workspace:manage`). The `required` field lists the required permissions.\n\n`TERMS_ACCEPTANCE_REQUIRED`: the instance has published new terms of use that the key's owner has not yet accepted. The owner must sign in to the app to accept them.\n\nNo code: the optional `x-tenant-id` header refers to a workspace other than the key's.\n\n`email_unverified_quiz_limit`: on a multi-workspace instance that sends emails, such as the hosted service, an account with an unconfirmed email address can own only one active quiz. Its owner must confirm the address to create more.\n\nNo code, before the key is even read: the request carries an `Origin` header that does not match the instance, or, without `Origin`, a `Sec-Fetch-Site` header set to `cross-site` or `same-site`. A script does not send these headers; a browser does.",
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.\n\nSans code : l'en-tête facultatif `x-tenant-id` désigne un autre espace que celui de la clé.\n\nSans code : l'espace d'images de l'espace de travail est plein ou compte déjà 1000 images, ou, pour un compte à l'adresse non confirmée, son espace réduit est plein. Ce plafond ne s'applique que sur une instance à plusieurs espaces, comme le service hébergé.\n\nSans code, avant même la lecture de la clé : la requête porte un en-tête `Origin` étranger à l'instance, ou, sans `Origin`, un en-tête `Sec-Fetch-Site` qui vaut `cross-site` ou `same-site`. Un script n'envoie pas ces en-têtes ; un navigateur, si.":
    "`INSUFFICIENT_SCOPE`: the key lacks the permissions the route requires, or its owner no longer has the role that allows them (a user who becomes a regular member loses `workspace:manage`). The `required` field lists the required permissions.\n\n`TERMS_ACCEPTANCE_REQUIRED`: the instance has published new terms of use that the key's owner has not yet accepted. The owner must sign in to the app to accept them.\n\nNo code: the optional `x-tenant-id` header refers to a workspace other than the key's.\n\nNo code: the workspace's image storage is full or already holds 1000 images, or, for an account with an unconfirmed email address, its reduced storage is full. This limit only applies on a multi-workspace instance, such as the hosted service.\n\nNo code, before the key is even read: the request carries an `Origin` header that does not match the instance, or, without `Origin`, a `Sec-Fetch-Site` header set to `cross-site` or `same-site`. A script does not send these headers; a browser does.",
  'Espace plein': 'Storage full',
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.\n\nSans code : le paramètre `tenantId` désigne un autre espace que celui de la clé.":
    "`INSUFFICIENT_SCOPE`: the key lacks the permissions the route requires, or its owner no longer has the role that allows them (a user who becomes a regular member loses `workspace:manage`). The `required` field lists the required permissions.\n\n`TERMS_ACCEPTANCE_REQUIRED`: the instance has published new terms of use that the key's owner has not yet accepted. The owner must sign in to the app to accept them.\n\nNo code: the `tenantId` parameter refers to a workspace other than the key's.",
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.\n\nSans code : le paramètre `tenantId` désigne un autre espace que celui de la clé.\n\nSans code, avant même la lecture de la clé : la requête porte un en-tête `Origin` étranger à l'instance, ou, sans `Origin`, un en-tête `Sec-Fetch-Site` qui vaut `cross-site` ou `same-site`. Un script n'envoie pas ces en-têtes ; un navigateur, si.":
    "`INSUFFICIENT_SCOPE`: the key lacks the permissions the route requires, or its owner no longer has the role that allows them (a user who becomes a regular member loses `workspace:manage`). The `required` field lists the required permissions.\n\n`TERMS_ACCEPTANCE_REQUIRED`: the instance has published new terms of use that the key's owner has not yet accepted. The owner must sign in to the app to accept them.\n\nNo code: the `tenantId` parameter refers to a workspace other than the key's.\n\nNo code, before the key is even read: the request carries an `Origin` header that does not match the instance, or, without `Origin`, a `Sec-Fetch-Site` header set to `cross-site` or `same-site`. A script does not send these headers; a browser does.",
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.\n\nSans code : le paramètre `tenantId` désigne un autre espace que celui de la clé.\n\nSans code : seul un propriétaire peut nommer un propriétaire ou changer le rôle d'un propriétaire. Un administrateur reçoit ce refus.\n\nSans code, avant même la lecture de la clé : la requête porte un en-tête `Origin` étranger à l'instance, ou, sans `Origin`, un en-tête `Sec-Fetch-Site` qui vaut `cross-site` ou `same-site`. Un script n'envoie pas ces en-têtes ; un navigateur, si.":
    "`INSUFFICIENT_SCOPE`: the key lacks the permissions the route requires, or its owner no longer has the role that allows them (a user who becomes a regular member loses `workspace:manage`). The `required` field lists the required permissions.\n\n`TERMS_ACCEPTANCE_REQUIRED`: the instance has published new terms of use that the key's owner has not yet accepted. The owner must sign in to the app to accept them.\n\nNo code: the `tenantId` parameter refers to a workspace other than the key's.\n\nNo code: only an owner can make someone an owner or change an owner's role. An admin receives this error.\n\nNo code, before the key is even read: the request carries an `Origin` header that does not match the instance, or, without `Origin`, a `Sec-Fetch-Site` header set to `cross-site` or `same-site`. A script does not send these headers; a browser does.",
  'Réservé aux propriétaires': 'Owners only',
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.\n\nSans code : le paramètre `tenantId` désigne un autre espace que celui de la clé.\n\nSans code : seul un propriétaire peut retirer un propriétaire. Un administrateur reçoit ce refus.\n\nSans code, avant même la lecture de la clé : la requête porte un en-tête `Origin` étranger à l'instance, ou, sans `Origin`, un en-tête `Sec-Fetch-Site` qui vaut `cross-site` ou `same-site`. Un script n'envoie pas ces en-têtes ; un navigateur, si.":
    "`INSUFFICIENT_SCOPE`: the key lacks the permissions the route requires, or its owner no longer has the role that allows them (a user who becomes a regular member loses `workspace:manage`). The `required` field lists the required permissions.\n\n`TERMS_ACCEPTANCE_REQUIRED`: the instance has published new terms of use that the key's owner has not yet accepted. The owner must sign in to the app to accept them.\n\nNo code: the `tenantId` parameter refers to a workspace other than the key's.\n\nNo code: only an owner can remove an owner. An admin receives this error.\n\nNo code, before the key is even read: the request carries an `Origin` header that does not match the instance, or, without `Origin`, a `Sec-Fetch-Site` header set to `cross-site` or `same-site`. A script does not send these headers; a browser does.",
  'Lire vos quiz et leurs questions': 'Read your quizzes and their questions',
  'Créer, modifier et supprimer des quiz': 'Create, edit and delete quizzes',
  'Consulter la bibliothèque de questions': 'Browse the question library',
  'Envoyer des images': 'Upload images',
  'Lire les rapports de partie': 'Read game reports',
  'Gérer les membres et les invitations': 'Manage members and invitations',
}
