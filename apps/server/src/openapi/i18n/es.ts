/** Catalogue espagnol de la description OpenAPI : clé française exacte, traduction. Voir localize.ts. */
export const openApiEs: Readonly<Record<string, string>> = {
  'API de Pengou': 'API de Pengou',
  'L\'API de Pengou pilote vos quiz depuis un script ou un outil d\'automatisation : créer des quiz et leurs questions, puiser dans la bibliothèque, envoyer des images, lire les rapports de partie et gérer les membres de l\'espace. Les parties en direct se jouent dans l\'application et n\'en font pas partie.\n\nChaque requête porte une clé API dans l\'en-tête `Authorization: Bearer pengou_...`. Une clé est liée à un espace de travail et porte des permissions ; chaque opération indique celles qu\'elle exige. L\'en-tête `x-tenant-id` est inutile, la clé désignant déjà son espace.\n\nUne requête qui modifie des données (`POST`, `PUT`, `PATCH` ou `DELETE`) et porte un en-tête `Origin` étranger à l\'instance, ou, sans `Origin`, un en-tête `Sec-Fetch-Site` qui vaut `cross-site` ou `same-site`, est refusée avant même la lecture de la clé : 403 `{"error": "Origine non autorisée."}`, même avec une clé valide. Un script n\'envoie pas ces en-têtes ; un navigateur, si.\n\nLes corps de requête et de réponse sont en JSON, sauf l\'envoi d\'image et l\'export CSV. Pour toute opération, suppressions comprises, un corps JSON est lu dès que la requête porte l\'en-tête `content-type: application/json` : n\'envoyez cet en-tête qu\'avec un corps. Un corps vide (`FST_ERR_CTP_EMPTY_JSON_BODY`) ou mal formé (`FST_ERR_CTP_INVALID_JSON_BODY`) est refusé (400) avant même d\'atteindre l\'opération, et un corps de plus de 1 Mio (1 048 576 octets) l\'est aussi (413, `FST_ERR_CTP_BODY_TOO_LARGE`). Ces refus sont en anglais, de la forme `{"statusCode": 400, "code": "FST_ERR_...", "error": "Bad Request", "message": "..."}`.\n\nLes longueurs maximales des textes (titre, description, énoncé, texte alternatif, libellés, critères de recherche...) se comptent en unités UTF-16, comme `String.length` en JavaScript, et non en caractères : un émoji en compte souvent deux. Le mot-clé `maxLength` des schémas, qui compte des caractères, peut donc laisser passer un texte que le serveur refuse (400).\n\nLes autres erreurs ont la forme `{"error": "message", "code": "CODE"}` : le message est en français par défaut, en anglais ou en espagnol quand la requête le demande par l\'en-tête `Accept-Language` (`en` ou `es`) ; le code, quand il est présent, est stable et ne dépend pas de la langue. Exception : la limite générale par adresse IP répond elle aussi en anglais, sans code (voir les réponses 429). Une erreur interne du serveur répond 500, sans code ni détail : `{"error": "Une erreur interne est survenue."}`. Chaque clé est limitée à {{rateLimit}} requêtes par minute. Des champs peuvent s\'ajouter aux réponses sans préavis : ignorez ceux que vous ne connaissez pas.':
    'La API de Pengou permite controlar tus quiz desde un script o una herramienta de automatización: crear quiz y sus preguntas, tomar contenido de la biblioteca, subir imágenes, leer los informes de partida y gestionar los miembros del espacio de trabajo. Las partidas en vivo se juegan en la aplicación y no forman parte de la API.\n\nCada solicitud lleva una clave de API en la cabecera `Authorization: Bearer pengou_...`. Una clave está vinculada a un espacio de trabajo y tiene permisos; cada operación indica los que exige. La cabecera `x-tenant-id` no hace falta, porque la clave ya designa su espacio de trabajo.\n\nUna solicitud que modifica datos (`POST`, `PUT`, `PATCH` o `DELETE`) y lleva una cabecera `Origin` ajena a la instancia o, sin `Origin`, una cabecera `Sec-Fetch-Site` con el valor `cross-site` o `same-site`, se rechaza incluso antes de leer la clave: 403 `{"error": "Origine non autorisée."}`, aunque la clave sea válida. Un script no envía estas cabeceras; un navegador, sí.\n\nLos cuerpos de solicitud y de respuesta están en JSON, salvo la subida de imágenes y la exportación a CSV. En cualquier operación, incluidas las eliminaciones, se lee un cuerpo JSON en cuanto la solicitud lleva la cabecera `content-type: application/json`: envía esta cabecera solo cuando haya un cuerpo. Un cuerpo vacío (`FST_ERR_CTP_EMPTY_JSON_BODY`) o mal formado (`FST_ERR_CTP_INVALID_JSON_BODY`) se rechaza (400) incluso antes de llegar a la operación, y un cuerpo de más de 1 MiB (1 048 576 bytes) también (413, `FST_ERR_CTP_BODY_TOO_LARGE`). Estos rechazos están en inglés y tienen la forma `{"statusCode": 400, "code": "FST_ERR_...", "error": "Bad Request", "message": "..."}`.\n\nLas longitudes máximas de los textos (título, descripción, enunciado, texto alternativo, etiquetas, criterios de búsqueda...) se cuentan en unidades UTF-16, como `String.length` en JavaScript, y no en caracteres: un emoji suele contar como dos. La palabra clave `maxLength` de los esquemas, que cuenta caracteres, puede por tanto dejar pasar un texto que el servidor rechaza (400).\n\nLos demás errores tienen la forma `{"error": "message", "code": "CODE"}`: el mensaje está en francés por defecto, o en inglés o en español cuando la solicitud lo pide con la cabecera `Accept-Language` (`en` o `es`); el código, cuando está presente, es estable y no depende del idioma. Excepción: el límite general por dirección IP también responde en inglés, sin código (consulta las respuestas 429). Un error interno del servidor responde 500, sin código ni detalle: `{"error": "Une erreur interne est survenue."}`. Cada clave está limitada a {{rateLimit}} solicitudes por minuto. Pueden añadirse campos a las respuestas sin previo aviso: ignora los que no conozcas.',
  "La clé elle-même : à qui elle appartient et ce qu'elle permet.": 'La clave en sí: a quién pertenece y qué permite.',
  Compte: 'Cuenta',
  "Les quiz de l'espace : création, lecture, modification, archivage et suppression.":
    'Los quiz del espacio de trabajo: creación, lectura, edición, archivado y eliminación.',
  Quiz: 'Quiz',
  "Les questions d'un quiz, de tous les types : ajout, modification, suppression et ordre.":
    'Las preguntas de un quiz, de todos los tipos: adición, edición, eliminación y orden.',
  Questions: 'Preguntas',
  'Le catalogue de questions et de quiz tout prêts, commun à tous les espaces : recherche, tirage au hasard, et copie dans votre espace.':
    'El catálogo de preguntas y de quiz ya preparados, común a todos los espacios de trabajo: búsqueda, sorteo al azar y copia en tu espacio de trabajo.',
  Bibliothèque: 'Biblioteca',
  "L'envoi des images qui illustrent les questions et les quiz.":
    'La subida de las imágenes que ilustran las preguntas y los quiz.',
  Images: 'Imágenes',
  'Les résultats des parties jouées : liste, rapport détaillé et export CSV.':
    'Los resultados de las partidas jugadas: lista, informe detallado y exportación a CSV.',
  'Rapports de partie': 'Informes de partida',
  "Les membres de l'espace et les invitations, pour un propriétaire ou un administrateur.":
    'Los miembros del espacio de trabajo y las invitaciones, para un propietario o un administrador.',
  'Espace de travail': 'Espacio de trabajo',
  "Vérifier la clé et voir ce qu'elle permet": 'Comprobar la clave y ver qué permite',
  "Rend le propriétaire de la clé, l'espace auquel elle est liée avec son rôle actuel dans cet espace, les permissions effectivement exercées et la date d'expiration de la clé.\n\nC'est le bon premier appel : il répond à toute clé valide, sans permission particulière. L'identifiant d'espace qu'il rend (`workspace.tenantId`) sert aux routes de l'espace de travail.\n\nLes permissions rendues sont celles de la clé que le rôle actuel permet : la permission `workspace:manage` d'un utilisateur devenu simple membre n'y figure plus.":
    'Devuelve el propietario de la clave, el espacio de trabajo al que está vinculada junto con el rol actual del propietario en él, los permisos que se ejercen realmente y la fecha de caducidad de la clave.\n\nEs la llamada adecuada para empezar: responde a cualquier clave válida, sin ningún permiso en particular. El identificador de espacio de trabajo que devuelve (`workspace.tenantId`) sirve para las rutas del espacio de trabajo.\n\nLos permisos devueltos son los de la clave que el rol actual permite: el permiso `workspace:manage` de un usuario que ha pasado a ser simple miembro ya no figura entre ellos.',
  'Identité de la clé.': 'Identidad de la clave.',
  'Lister les quiz': 'Listar los quiz',
  "Rend les quiz de l'espace de la clé avec leur nombre de questions. Un propriétaire ou un administrateur voit tous les quiz de l'espace, un simple membre seulement les siens.\n\nPar défaut, seuls les quiz actifs sont rendus ; `archived=true` rend uniquement les quiz archivés. La liste n'est pas paginée.":
    'Devuelve los quiz del espacio de trabajo de la clave con su número de preguntas. Un propietario o un administrador ve todos los quiz del espacio de trabajo; un simple miembro, solo los suyos.\n\nPor defecto, solo se devuelven los quiz activos; `archived=true` devuelve únicamente los quiz archivados. La lista no está paginada.',
  'Vrai (`true` ou `1`) pour lister les quiz archivés au lieu des quiz actifs.':
    'Verdadero (`true` o `1`) para listar los quiz archivados en lugar de los activos.',
  "Quiz de l'espace.": 'Quiz del espacio de trabajo.',
  'Créer un quiz': 'Crear un quiz',
  "Crée un quiz vide dans l'espace de la clé, au nom du propriétaire de la clé. Le titre est obligatoire (200 caractères au plus) et la description facultative (2000 caractères au plus).\n\nLes questions s'ajoutent ensuite une à une avec `POST /api/quizzes/{quizId}/questions`.":
    'Crea un quiz vacío en el espacio de trabajo de la clave, en nombre del propietario de la clave. El título es obligatorio (200 caracteres como máximo) y la descripción, opcional (2000 caracteres como máximo).\n\nDespués, las preguntas se añaden una a una con `POST /api/quizzes/{quizId}/questions`.',
  'Quiz créé.': 'Quiz creado.',
  "Titre absent ou vide, titre ou description trop long, ou corps qui n'est pas du JSON.":
    'Título ausente o vacío, título o descripción demasiado largos, o cuerpo que no es JSON.',
  'Lire un quiz': 'Leer un quiz',
  'Rend le quiz, actif ou archivé, sans ses questions : elles se lisent avec `GET /api/quizzes/{quizId}/questions`.':
    'Devuelve el quiz, activo o archivado, sin sus preguntas: estas se leen con `GET /api/quizzes/{quizId}/questions`.',
  'Identifiant du quiz (champ `id` rendu par la création ou la liste).':
    'Identificador del quiz (campo `id` devuelto por la creación o la lista).',
  'Le quiz.': 'El quiz.',
  "Quiz introuvable : il n'existe pas, il est dans un autre espace, ou il appartient à un autre membre alors que la clé est celle d'un simple membre.":
    'Quiz no encontrado: no existe, está en otro espacio de trabajo, o pertenece a otro miembro y la clave es la de un simple miembro.',
  'Modifier un quiz': 'Editar un quiz',
  "Modifie le titre, la description ou l'image de couverture. Seuls les champs présents dans le corps changent. Toute modification réussie, même avec un corps vide (`{}`), met `updatedAt` à l'heure de la requête.":
    'Edita el título, la descripción o la imagen de portada. Solo cambian los campos presentes en el cuerpo. Toda edición correcta, incluso con un cuerpo vacío (`{}`), pone `updatedAt` a la hora de la solicitud.',
  'Quiz modifié.': 'Quiz editado.',
  'Titre vide ou trop long, description trop longue, ou couverture invalide.':
    'Título vacío o demasiado largo, descripción demasiado larga, o portada no válida.',
  'Supprimer un quiz': 'Eliminar un quiz',
  'Supprime définitivement le quiz et ses questions.\n\nUn quiz qui a déjà été joué ne peut pas être supprimé, car ses rapports de partie en dépendent : la requête est refusée (409, code `quiz_has_sessions`) et le quiz reste intact. Archivez-le plutôt avec `POST /api/quizzes/{id}/archive`.':
    'Elimina definitivamente el quiz y sus preguntas.\n\nUn quiz que ya se ha jugado no se puede eliminar, porque sus informes de partida dependen de él: la solicitud se rechaza (409, código `quiz_has_sessions`) y el quiz queda intacto. En su lugar, archívalo con `POST /api/quizzes/{id}/archive`.',
  'Quiz supprimé.': 'Quiz eliminado.',
  "Le quiz a déjà été joué : au moins une partie, terminée ou non, le référence. Rien n'est supprimé.":
    'El quiz ya se ha jugado: al menos una partida, terminada o no, hace referencia a él. No se elimina nada.',
  'Archiver un quiz': 'Archivar un quiz',
  "Archive le quiz : il disparaît de la liste des quiz actifs et ne peut plus être lancé, mais il reste lisible et se restaure à tout moment. Archiver un quiz déjà archivé met à jour sa date d'archivage.\n\nLa requête n'a pas de corps : ne lui donnez pas d'en-tête `content-type: application/json`, qui ferait refuser un corps vide (400).":
    'Archiva el quiz: desaparece de la lista de quiz activos y ya no se puede iniciar, pero se puede seguir leyendo y restaurar en cualquier momento. Archivar un quiz ya archivado actualiza su fecha de archivado.\n\nLa solicitud no tiene cuerpo: no le añadas la cabecera `content-type: application/json`, porque el cuerpo vacío se rechazaría (400).',
  'Quiz archivé.': 'Quiz archivado.',
  'Restaurer un quiz archivé': 'Restaurar un quiz archivado',
  "Rend le quiz de nouveau actif. Restaurer un quiz actif ne change rien.\n\nComme une création, la restauration est soumise à la limite des comptes à l'adresse non confirmée. Le plafond de quiz de l'espace, lui, compte déjà les quiz archivés et ne s'y applique pas.\n\nLa requête n'a pas de corps : ne lui donnez pas d'en-tête `content-type: application/json`, qui ferait refuser un corps vide (400).":
    'Vuelve a activar el quiz. Restaurar un quiz activo no cambia nada.\n\nIgual que una creación, la restauración está sujeta al límite de las cuentas con el correo electrónico sin confirmar. El número máximo de quiz del espacio de trabajo, en cambio, ya cuenta los quiz archivados y no se aplica aquí.\n\nLa solicitud no tiene cuerpo: no le añadas la cabecera `content-type: application/json`, porque el cuerpo vacío se rechazaría (400).',
  'Quiz restauré.': 'Quiz restaurado.',
  "Lister les questions d'un quiz": 'Listar las preguntas de un quiz',
  "Rend toutes les questions du quiz, réponses comprises, dans l'ordre du quiz.":
    'Devuelve todas las preguntas del quiz, respuestas incluidas, en el orden del quiz.',
  'Identifiant du quiz.': 'Identificador del quiz.',
  'Questions du quiz.': 'Preguntas del quiz.',
  "Quiz introuvable, ou hors de portée de la clé (autre espace, ou quiz d'un autre membre pour un simple membre).":
    'Quiz no encontrado, o fuera del alcance de la clave (otro espacio de trabajo, o quiz de otro miembro cuando la clave es la de un simple miembro).',
  'Ajouter une question': 'Añadir una pregunta',
  'Ajoute une question à la fin du quiz. Chaque question a un `type`, un énoncé `prompt` (500 caractères au plus), une durée de réponse `timeLimit` en secondes et un contenu `payload` qui dépend du type. Le type ne pourra plus changer.\n\nLa phase de lecture `readingTime` vaut 6 secondes si elle est absente. Une image se joint avec `media`, le chemin rendu par `POST /api/media`, et son texte alternatif `mediaAlt`.\n\nUne question invalide répond 400 avec un message qui nomme le champ en défaut.':
    'Añade una pregunta al final del quiz. Cada pregunta tiene un `type`, un enunciado `prompt` (500 caracteres como máximo), un tiempo de respuesta `timeLimit` en segundos y un contenido `payload` que depende del tipo. El tipo ya no podrá cambiar.\n\nLa fase de lectura `readingTime` dura 6 segundos si no se indica. Una imagen se adjunta con `media`, la ruta que devuelve `POST /api/media`, y su texto alternativo `mediaAlt`.\n\nUna pregunta no válida responde 400 con un mensaje que nombra el campo incorrecto.',
  'Choix multiples': 'Opción múltiple',
  'Vrai ou faux': 'Verdadero o falso',
  'Réponse libre': 'Respuesta libre',
  Curseur: 'Deslizador',
  'Nuage de mots': 'Nube de palabras',
  Sondage: 'Encuesta',
  'Questions de la salle': 'Preguntas del público',
  'Question ajoutée.': 'Pregunta añadida.',
  'Question invalide : le message nomme le champ en défaut.':
    'Pregunta no válida: el mensaje nombra el campo incorrecto.',
  'Modifier une question': 'Editar una pregunta',
  "Modifie les champs présents dans le corps, avec les mêmes règles qu'à l'ajout. Le type ne change pas : un champ `type` est ignoré, et un nouveau contenu `payload` doit être celui du type de la question, qu'il remplace en entier.":
    'Modifica los campos presentes en el cuerpo, con las mismas reglas que al añadir la pregunta. El tipo no cambia: un campo `type` se ignora, y un nuevo contenido `payload` debe corresponder al tipo de la pregunta y sustituye por completo al anterior.',
  'Identifiant de la question (champ `id` de la question).':
    'Identificador de la pregunta (campo `id` de la pregunta).',
  'Question modifiée.': 'Pregunta editada.',
  'Champ invalide, ou contenu qui ne correspond pas au type de la question.':
    'Campo no válido, o contenido que no corresponde al tipo de la pregunta.',
  "Quiz ou question introuvable, ou question d'un autre quiz.":
    'Quiz o pregunta no encontrados, o pregunta de otro quiz.',
  'Supprimer une question': 'Eliminar una pregunta',
  'Supprime la question. Les autres gardent leur ordre.\n\nUne question à laquelle des joueurs ont déjà répondu en partie ne peut plus être supprimée, car les rapports de partie en dépendent : la requête est refusée (409, code `question_has_answers`) et la question reste intacte.':
    'Elimina la pregunta. Las demás conservan su orden.\n\nUna pregunta a la que ya han respondido jugadores en una partida ya no se puede eliminar, porque los informes de partida dependen de ella: la solicitud se rechaza (409, código `question_has_answers`) y la pregunta queda intacta.',
  'Question supprimée, sans corps de réponse.': 'Pregunta eliminada, sin cuerpo de respuesta.',
  "Des joueurs ont déjà répondu à cette question en partie. Rien n'est supprimé.":
    'Ya han respondido jugadores a esta pregunta en una partida. No se elimina nada.',
  'Réordonner les questions': 'Reordenar las preguntas',
  'Donne au quiz un nouvel ordre de questions. La liste doit contenir toutes les questions du quiz, chacune une seule fois : une liste incomplète, avec un doublon ou un identifiant étranger au quiz est refusée (404) et rien ne change.':
    'Da al quiz un nuevo orden de preguntas. La lista debe contener todas las preguntas del quiz, cada una solo una vez: una lista incompleta, con un duplicado o con un identificador ajeno al quiz se rechaza (404) y no cambia nada.',
  'Nouvel ordre enregistré.': 'Nuevo orden guardado.',
  "`orderedIds` absent ou qui n'est pas un tableau de chaînes.":
    '`orderedIds` ausente o que no es una lista de cadenas.',
  "Quiz introuvable, ou liste qui n'est pas exactement celle des questions du quiz.":
    'Quiz no encontrado, o lista que no coincide exactamente con las preguntas del quiz.',
  'Lister les critères disponibles': 'Listar los criterios disponibles',
  'Rend les thèmes, les difficultés, les publics et les langues du catalogue, les valeurs à utiliser dans les critères des autres routes de la bibliothèque.':
    'Devuelve los temas, las dificultades, los públicos y los idiomas del catálogo: los valores que se usan en los criterios de las demás rutas de la biblioteca.',
  'Critères du catalogue.': 'Criterios del catálogo.',
  'Lister les quiz tout prêts': 'Listar los quiz ya preparados',
  "Rend les quiz tout prêts du catalogue qui répondent aux critères, triés par titre. La liste n'est pas paginée. Le critère `search` n'existe pas ici et serait ignoré.":
    'Devuelve los quiz ya preparados del catálogo que cumplen los criterios, ordenados por título. La lista no está paginada. El criterio `search` no existe aquí y se ignoraría.',
  'Identifiant du thème (voir `GET /api/library/meta`).': 'Identificador del tema (consulta `GET /api/library/meta`).',
  'Identifiant du thème.': 'Identificador del tema.',
  'Code de la langue, par exemple `fr` ou `en`.': 'Código del idioma, por ejemplo `fr` o `en`.',
  'Code de la langue.': 'Código del idioma.',
  'Difficulté.': 'Dificultad.',
  'Public visé. `enfants` et `adultes` retiennent aussi le contenu marqué `tous`.':
    'Público objetivo. `enfants` y `adultes` incluyen también el contenido marcado como `tous`.',
  'Quiz du catalogue.': 'Quiz del catálogo.',
  'Critère invalide : difficulté ou public inconnu, ou texte trop long.':
    'Criterio no válido: dificultad o público desconocidos, o texto demasiado largo.',
  'Lire un quiz tout prêt': 'Leer un quiz ya preparado',
  "Rend le quiz du catalogue et ses questions dans l'ordre, réponses comprises.":
    'Devuelve el quiz del catálogo y sus preguntas en orden, respuestas incluidas.',
  'Identifiant du quiz dans le catalogue (champ `id` de la liste).':
    'Identificador del quiz en el catálogo (campo `id` de la lista).',
  'Le quiz et ses questions.': 'El quiz y sus preguntas.',
  'Quiz introuvable dans la bibliothèque.': 'Quiz no encontrado en la biblioteca.',
  'Parcourir les questions': 'Recorrer las preguntas',
  'Rend une page de questions du catalogue qui répondent aux critères, triées par identifiant, et leur nombre total. Les pages se parcourent avec `offset` et `limit` (100 au plus).\n\nPour tirer des questions au hasard plutôt que parcourir, utilisez `POST /api/library/draw`.':
    'Devuelve una página de preguntas del catálogo que cumplen los criterios, ordenadas por identificador, y su número total. Las páginas se recorren con `offset` y `limit` (100 como máximo).\n\nPara sortear preguntas al azar en lugar de recorrerlas, usa `POST /api/library/draw`.',
  "Texte cherché dans l'énoncé, sans tenir compte de la casse ni des accents.":
    'Texto buscado en el enunciado, sin tener en cuenta las mayúsculas ni los acentos.',
  'Texte cherché.': 'Texto buscado.',
  'Nombre de questions à sauter, pour lire la page suivante.':
    'Número de preguntas que se omiten, para leer la página siguiente.',
  'Taille de la page. 0 donne la valeur par défaut, une valeur supérieure à 100 est ramenée à 100.':
    'Tamaño de la página. 0 da el valor por defecto; un valor superior a 100 se reduce a 100.',
  'Une page de questions.': 'Una página de preguntas.',
  'Nombre de questions qui répondent aux critères.': 'Número de preguntas que cumplen los criterios.',
  "Critère invalide, ou `offset` ou `limit` qui n'est pas un entier positif ou nul.":
    'Criterio no válido, o `offset` o `limit` que no es un entero positivo o cero.',
  'Tirer des questions au hasard': 'Sortear preguntas al azar',
  "Tire au hasard, sans doublon, de 1 à 50 questions du catalogue qui répondent aux critères. `excludeIds` écarte des questions déjà vues. Le tirage en rend moins que demandé si le catalogue n'en a pas assez.\n\nLes questions tirées ne sont copiées nulle part : pour en faire un quiz, passez leurs identifiants à `POST /api/library/compose`.":
    'Sortea al azar, sin duplicados, de 1 a 50 preguntas del catálogo que cumplen los criterios. `excludeIds` excluye preguntas ya vistas. El sorteo devuelve menos preguntas de las pedidas si el catálogo no tiene suficientes.\n\nLas preguntas sorteadas no se copian en ningún sitio: para crear un quiz con ellas, pasa sus identificadores a `POST /api/library/compose`.',
  'Questions tirées.': 'Preguntas sorteadas.',
  "Critères invalides, nombre hors bornes, ou trop d'identifiants à écarter.":
    'Criterios no válidos, número fuera de los límites, o demasiados identificadores que excluir.',
  'Copier un quiz tout prêt': 'Copiar un quiz ya preparado',
  "Copie le quiz du catalogue et ses questions dans l'espace de la clé, au nom du propriétaire de la clé. La copie se modifie ensuite comme tout autre quiz ; elle garde l'attribution de sa source.\n\nLa requête n'a pas de corps : ne lui donnez pas d'en-tête `content-type: application/json`, qui ferait refuser un corps vide (400).":
    'Copia el quiz del catálogo y sus preguntas en el espacio de trabajo de la clave, en nombre del propietario de la clave. Después, la copia se edita como cualquier otro quiz; conserva la atribución de su fuente.\n\nLa solicitud no tiene cuerpo: no le añadas la cabecera `content-type: application/json`, porque el cuerpo vacío se rechazaría (400).',
  "Quiz copié dans l'espace.": 'Quiz copiado en el espacio de trabajo.',
  'Composer un quiz de questions choisies': 'Componer un quiz con preguntas elegidas',
  "Crée dans l'espace de la clé un quiz fait des questions du catalogue choisies, dans l'ordre donné : de 1 à 100 questions distinctes, et un titre de 200 caractères au plus. Les questions copiées gardent l'attribution de leur source.":
    'Crea en el espacio de trabajo de la clave un quiz formado por las preguntas del catálogo elegidas, en el orden indicado: de 1 a 100 preguntas distintas y un título de 200 caracteres como máximo. Las preguntas copiadas conservan la atribución de su fuente.',
  'Titre absent ou trop long, liste vide, trop longue ou avec un doublon.':
    'Título ausente o demasiado largo, lista vacía, demasiado larga o con un duplicado.',
  'Une des questions est inconnue du catalogue.': 'Una de las preguntas no existe en el catálogo.',
  'Envoyer une image': 'Subir una imagen',
  "Enregistre une image PNG, JPEG, WebP ou GIF de 2 Mo au plus, envoyée comme fichier d'un formulaire `multipart/form-data`. Le nom du champ est libre (`file` par convention) : le premier fichier du formulaire est pris. Le format est reconnu d'après le contenu du fichier, jamais d'après son nom ou le type annoncé.\n\nUne image envoyée en binaire brut, hors formulaire (par exemple avec `content-type: image/png`), est refusée avant d'atteindre l'opération : 415 en anglais, code `FST_ERR_CTP_INVALID_MEDIA_TYPE`.\n\nLa réponse donne le chemin de l'image dans l'espace de la clé. Il se passe ensuite dans le champ `media` d'une question, avec un texte alternatif `mediaAlt`, ou dans `cover` d'un quiz. Seule une image de l'espace de la clé est acceptée dans une question.\n\nAvec curl : `curl -X POST <adresse>/api/media -H \"Authorization: Bearer $PENGOU_KEY\" -F \"file=@manchot.png\"`.":
    'Guarda una imagen PNG, JPEG, WebP o GIF de 2 MB como máximo, enviada como archivo de un formulario `multipart/form-data`. El nombre del campo es libre (`file` por convención): se toma el primer archivo del formulario. El formato se reconoce por el contenido del archivo, nunca por su nombre ni por el tipo declarado.\n\nUna imagen enviada como binario sin procesar, fuera de un formulario (por ejemplo con `content-type: image/png`), se rechaza antes de llegar a la operación: 415 en inglés, código `FST_ERR_CTP_INVALID_MEDIA_TYPE`.\n\nLa respuesta da la ruta de la imagen en el espacio de trabajo de la clave. Después, esa ruta se pasa en el campo `media` de una pregunta, con un texto alternativo `mediaAlt`, o en `cover` de un quiz. En una pregunta solo se acepta una imagen del espacio de trabajo de la clave.\n\nCon curl: `curl -X POST <url>/api/media -H "Authorization: Bearer $PENGOU_KEY" -F "file=@manchot.png"`.',
  "L'image, 2 Mo au plus. Un seul fichier par requête ; le champ peut porter un autre nom.":
    'La imagen, de 2 MB como máximo. Un solo archivo por solicitud; el campo puede llevar otro nombre.',
  "Image enregistrée : son chemin sur l'instance.": 'Imagen guardada: su ruta en la instancia.',
  "Aucun fichier dans le formulaire, ou corps JSON envoyé à la place d'un formulaire multipart.":
    'Ningún archivo en el formulario, o cuerpo JSON enviado en lugar de un formulario multipart.',
  'Image de plus de 2 Mo.': 'Imagen de más de 2 MB.',
  "Le fichier n'est pas une image PNG, JPEG, WebP ou GIF (message de l'application).\n\nOu la requête n'est pas un formulaire `multipart/form-data` mais une image en binaire brut : refus de Fastify, en anglais, avec `statusCode` et `message`.":
    'El archivo no es una imagen PNG, JPEG, WebP o GIF (mensaje de la aplicación).\n\nO bien la solicitud no es un formulario `multipart/form-data`, sino una imagen en binario sin procesar: rechazo de Fastify, en inglés, con `statusCode` y `message`.',
  'Format non reconnu': 'Formato no reconocido',
  'Image en binaire brut': 'Imagen en binario sin procesar',
  'Lister les parties': 'Listar las partidas',
  "Rend les parties de l'espace, les plus récentes d'abord, avec leur nombre de joueurs. Un propriétaire ou un administrateur voit toutes les parties de l'espace, un simple membre seulement celles qu'il a animées.\n\nUne valeur invalide de `limit` ou de `status` est ignorée plutôt que refusée.":
    'Devuelve las partidas del espacio de trabajo, de la más reciente a la más antigua, con su número de jugadores. Un propietario o un administrador ve todas las partidas del espacio de trabajo; un simple miembro, solo aquellas de las que ha sido anfitrión.\n\nUn valor no válido de `limit` o de `status` se ignora en lugar de rechazarse.',
  'Nombre de parties, 200 au plus : une valeur supérieure est ramenée à 200.':
    'Número de partidas, 200 como máximo: un valor superior se reduce a 200.',
  'Statuts à retenir, séparés par des virgules (par exemple `ended,abandoned`). Les valeurs inconnues sont ignorées ; sans valeur connue, toutes les parties sont rendues.':
    'Estados que se incluyen, separados por comas (por ejemplo `ended,abandoned`). Los valores desconocidos se ignoran; si no hay ningún valor conocido, se devuelven todas las partidas.',
  "Parties de l'espace.": 'Partidas del espacio de trabajo.',
  "Lire le rapport d'une partie": 'Leer el informe de una partida',
  "Rend le rapport complet de la partie : la partie, les statistiques de chaque question du quiz et le classement des joueurs.\n\nLes nuages de mots, les sondages et les questions de la salle n'ont pas de bonne réponse : leurs statistiques sont dans `wordcloud`, `poll` et `qna`, et ils ne comptent pas dans les réponses des joueurs.":
    'Devuelve el informe completo de la partida: la partida, las estadísticas de cada pregunta del quiz y la clasificación de los jugadores.\n\nLas nubes de palabras, las encuestas y las preguntas del público no tienen respuesta correcta: sus estadísticas están en `wordcloud`, `poll` y `qna`, y no cuentan en las respuestas de los jugadores.',
  'Identifiant de la partie (champ `id` de la liste des parties).':
    'Identificador de la partida (campo `id` de la lista de partidas).',
  'Rapport de la partie.': 'Informe de la partida.',
  "Partie introuvable : elle n'existe pas, elle est dans un autre espace, ou un autre membre l'a animée alors que la clé est celle d'un simple membre.":
    'Partida no encontrada: no existe, está en otro espacio de trabajo, o su anfitrión fue otro miembro y la clave es la de un simple miembro.',
  'Exporter le rapport en CSV': 'Exportar el informe a CSV',
  "Rend le rapport de la partie dans un fichier CSV : les scores des joueurs, puis les statistiques par question, puis une section par nuage de mots, par sondage et par étape de questions de la salle. Le séparateur est la virgule. Les titres des sections et des colonnes sont en français par défaut, en anglais ou en espagnol avec le paramètre `lang` ou l'en-tête `Accept-Language` ; le contenu saisi par l'hôte et les joueurs n'est jamais traduit.\n\nLe fichier est en UTF-8 et commence par une marque d'ordre des octets, pour que les tableurs en lisent bien les accents.":
    'Devuelve el informe de la partida en un archivo CSV: las puntuaciones de los jugadores, luego las estadísticas por pregunta y, por último, una sección por cada nube de palabras, por cada encuesta y por cada etapa de preguntas del público. El separador es la coma. Los títulos de las secciones y de las columnas están en francés por defecto, o en inglés o en español con el parámetro `lang` o la cabecera `Accept-Language`; el contenido introducido por el anfitrión y los jugadores nunca se traduce.\n\nEl archivo está en UTF-8 y empieza por una marca de orden de bytes, para que los programas de hojas de cálculo lean bien los acentos.',
  "Langue des titres des sections et des colonnes. Sans ce paramètre, celle de l'en-tête `Accept-Language`, puis le français.":
    'Idioma de los títulos de las secciones y de las columnas. Sin este parámetro, el de la cabecera `Accept-Language` y, en su defecto, el francés.',
  'Le rapport, en fichier CSV.': 'El informe, en un archivo CSV.',
  'Nom de fichier proposé, tiré du code de la partie : `pengou-partie-<code>.csv`.':
    'Nombre de archivo propuesto, formado a partir del código de la partida: `pengou-partie-<código>.csv`.',
  "Lister les membres de l'espace": 'Listar los miembros del espacio de trabajo',
  "Rend les membres de l'espace avec leur rôle, du plus ancien au plus récent.\n\nCes routes demandent `workspace:manage`, que seuls un propriétaire ou un administrateur de l'espace exercent.":
    'Devuelve los miembros del espacio de trabajo con su rol, del más antiguo al más reciente.\n\nEstas rutas requieren `workspace:manage`, que solo ejercen un propietario o un administrador del espacio de trabajo.',
  "Identifiant de l'espace : obligatoirement celui de la clé, que rend `GET /api/whoami` (`workspace.tenantId`).":
    'Identificador del espacio de trabajo: obligatoriamente el de la clave, que devuelve `GET /api/whoami` (`workspace.tenantId`).',
  "Membres de l'espace.": 'Miembros del espacio de trabajo.',
  "L'identifiant d'espace n'a pas la forme d'un UUID.":
    'El identificador del espacio de trabajo no tiene forma de UUID.',
  "Changer le rôle d'un membre": 'Cambiar el rol de un miembro',
  "Donne au membre le rôle `owner`, `admin` ou `member`. Seul un propriétaire peut nommer ou rétrograder un propriétaire, et le dernier propriétaire de l'espace ne peut pas être rétrogradé.\n\nUn membre qui perd le droit de gérer l'espace voit ses invitations en attente révoquées.\n\nCes routes demandent `workspace:manage`, que seuls un propriétaire ou un administrateur de l'espace exercent.":
    'Asigna al miembro el rol `owner`, `admin` o `member`. Solo un propietario puede nombrar o degradar a un propietario, y el último propietario del espacio de trabajo no se puede degradar.\n\nA un miembro que pierde el derecho a gestionar el espacio de trabajo se le revocan las invitaciones pendientes.\n\nEstas rutas requieren `workspace:manage`, que solo ejercen un propietario o un administrador del espacio de trabajo.',
  'Identifiant du membre (champ `userId` de la liste des membres).':
    'Identificador del miembro (campo `userId` de la lista de miembros).',
  'Rôle enregistré.': 'Rol guardado.',
  "Rôle absent ou inconnu, ou identifiant d'espace invalide.":
    'Rol ausente o desconocido, o identificador de espacio de trabajo no válido.',
  "Cet utilisateur n'est pas membre de l'espace.": 'Este usuario no es miembro del espacio de trabajo.',
  "Le membre visé est le dernier propriétaire de l'espace.":
    'El miembro indicado es el último propietario del espacio de trabajo.',
  "Retirer un membre de l'espace": 'Quitar a un miembro del espacio de trabajo',
  "Retire le membre de l'espace. Ses invitations en attente sont révoquées, et ses clés API et applications connectées liées à cet espace sont supprimées : elles ne reviennent pas s'il est invité de nouveau. Ses quiz restent dans l'espace.\n\nSeul un propriétaire peut retirer un propriétaire, et le dernier propriétaire ne peut pas être retiré.\n\nCes routes demandent `workspace:manage`, que seuls un propriétaire ou un administrateur de l'espace exercent.":
    'Quita al miembro del espacio de trabajo. Sus invitaciones pendientes se revocan, y sus claves de API y aplicaciones conectadas vinculadas a este espacio de trabajo se eliminan: no se recuperan si se le vuelve a invitar. Sus quiz permanecen en el espacio de trabajo.\n\nSolo un propietario puede quitar a un propietario, y al último propietario no se le puede quitar.\n\nEstas rutas requieren `workspace:manage`, que solo ejercen un propietario o un administrador del espacio de trabajo.',
  'Membre retiré.': 'Miembro quitado.',
  'Lister les invitations en attente': 'Listar las invitaciones pendientes',
  "Rend les invitations de l'espace qui n'ont été ni acceptées ni révoquées, expirées comprises. Les jetons n'y figurent pas : un jeton n'est rendu qu'à la création et au renvoi.\n\nCes routes demandent `workspace:manage`, que seuls un propriétaire ou un administrateur de l'espace exercent.":
    'Devuelve las invitaciones del espacio de trabajo que no se han aceptado ni revocado, incluidas las caducadas. Los tokens no figuran en ellas: un token solo se devuelve al crear la invitación y al reenviarla.\n\nEstas rutas requieren `workspace:manage`, que solo ejercen un propietario o un administrador del espacio de trabajo.',
  'Invitations en attente.': 'Invitaciones pendientes.',
  "Inviter une personne dans l'espace": 'Invitar a una persona al espacio de trabajo',
  "Crée une invitation pour l'adresse donnée, avec le rôle `admin` ou `member` (`member` si le champ est absent ou `null`). Tout autre rôle est refusé (400), `owner` compris : la propriété d'un espace ne se donne pas par invitation, nommez propriétaire un membre existant.\n\nL'invitation est valable 7 jours. Sur une instance qui envoie des e-mails, elle part aussitôt à l'adresse invitée : `emailSent` dit si l'envoi a réussi. La réponse porte toujours le jeton, et le lien `{{baseUrl}}/invitations/<jeton>` peut aussi être transmis à la main.\n\nLes créations et les renvois sont limités à 20 par heure et par utilisateur.\n\nCes routes demandent `workspace:manage`, que seuls un propriétaire ou un administrateur de l'espace exercent.":
    'Crea una invitación para el correo electrónico indicado, con el rol `admin` o `member` (`member` si el campo está ausente o es `null`). Cualquier otro rol se rechaza (400), incluido `owner`: la propiedad de un espacio de trabajo no se concede por invitación; nombra propietario a un miembro existente.\n\nLa invitación es válida durante 7 días. En una instancia que envía correos electrónicos, se envía de inmediato a la dirección invitada: `emailSent` indica si el envío se ha realizado correctamente. La respuesta siempre incluye el token, y el enlace `{{baseUrl}}/invitations/<token>` también se puede compartir a mano.\n\nLas creaciones y los reenvíos están limitados a 20 por hora y por usuario.\n\nEstas rutas requieren `workspace:manage`, que solo ejercen un propietario o un administrador del espacio de trabajo.',
  'Invitation créée.': 'Invitación creada.',
  "Adresse invalide, ou domaine qui ne peut pas recevoir d'e-mails (sur une instance qui le vérifie), rôle présent mais autre que `admin` ou `member` (`owner` compris), ou identifiant d'espace invalide.":
    'Correo electrónico no válido, o dominio que no puede recibir correos electrónicos (en una instancia que lo comprueba), rol presente pero distinto de `admin` o `member` (incluido `owner`), o identificador de espacio de trabajo no válido.',
  'Adresse invalide': 'Correo electrónico no válido',
  'Rôle invalide': 'Rol no válido',
  'Renvoyer une invitation': 'Reenviar una invitación',
  "Donne à l'invitation en attente un nouveau jeton et 7 nouveaux jours de validité, puis la renvoie par e-mail. L'ancien lien cesse de fonctionner, et l'invitation passe au nom du propriétaire de la clé.\n\nL'invitation est valable 7 jours. Sur une instance qui envoie des e-mails, elle part aussitôt à l'adresse invitée : `emailSent` dit si l'envoi a réussi. La réponse porte toujours le jeton, et le lien `{{baseUrl}}/invitations/<jeton>` peut aussi être transmis à la main.\n\nLes créations et les renvois sont limités à 20 par heure et par utilisateur.\n\nLa requête n'a pas de corps : ne lui donnez pas d'en-tête `content-type: application/json`, qui ferait refuser un corps vide (400).\n\nCes routes demandent `workspace:manage`, que seuls un propriétaire ou un administrateur de l'espace exercent.":
    'Da a la invitación pendiente un nuevo token y otros 7 días de validez, y luego la reenvía por correo electrónico. El enlace anterior deja de funcionar, y la invitación pasa a estar a nombre del propietario de la clave.\n\nLa invitación es válida durante 7 días. En una instancia que envía correos electrónicos, se envía de inmediato a la dirección invitada: `emailSent` indica si el envío se ha realizado correctamente. La respuesta siempre incluye el token, y el enlace `{{baseUrl}}/invitations/<token>` también se puede compartir a mano.\n\nLas creaciones y los reenvíos están limitados a 20 por hora y por usuario.\n\nLa solicitud no tiene cuerpo: no le añadas la cabecera `content-type: application/json`, porque el cuerpo vacío se rechazaría (400).\n\nEstas rutas requieren `workspace:manage`, que solo ejercen un propietario o un administrador del espacio de trabajo.',
  "Identifiant de l'invitation (champ `id`).": 'Identificador de la invitación (campo `id`).',
  'Invitation renvoyée.': 'Invitación reenviada.',
  "Aucune invitation en attente avec cet identifiant dans l'espace.":
    'Ninguna invitación pendiente con este identificador en el espacio de trabajo.',
  'Révoquer une invitation': 'Revocar una invitación',
  "Révoque l'invitation en attente : son lien cesse de fonctionner.\n\nCes routes demandent `workspace:manage`, que seuls un propriétaire ou un administrateur de l'espace exercent.":
    'Revoca la invitación pendiente: su enlace deja de funcionar.\n\nEstas rutas requieren `workspace:manage`, que solo ejercen un propietario o un administrador del espacio de trabajo.',
  'Invitation révoquée.': 'Invitación revocada.',
  "Clé API créée dans l'application, sur l'écran « Accès API et IA ». Elle commence par `pengou_` et se passe dans l'en-tête `Authorization: Bearer pengou_...`, jamais dans l'adresse.\n\nUne clé est liée à un seul espace de travail et ne donne jamais plus de droits que son propriétaire n'en a dans cet espace.":
    'Clave de API creada en la aplicación, en la pantalla «Acceso por API e IA». Empieza por `pengou_` y se pasa en la cabecera `Authorization: Bearer pengou_...`, nunca en la URL.\n\nUna clave está vinculada a un solo espacio de trabajo y nunca da más derechos de los que su propietario tiene en ese espacio de trabajo.',
  "Réponse d'erreur. Le message est en français, ou dans la langue demandée par l'en-tête `Accept-Language` (`en` ou `es`), et peut changer ; quand il est présent, le code est stable et c'est lui qu'un script doit tester.":
    'Respuesta de error. El mensaje está en francés, o en el idioma pedido con la cabecera `Accept-Language` (`en` o `es`), y puede cambiar; cuando está presente, el código es estable y es lo que un script debe comprobar.',
  'Message lisible, en français par défaut.': 'Mensaje legible, en francés por defecto.',
  "Code stable de l'erreur, absent pour certaines erreurs.": 'Código estable del error, ausente en algunos errores.',
  'Avec `INSUFFICIENT_SCOPE` : les permissions que la route exige.':
    'Con `INSUFFICIENT_SCOPE`: los permisos que exige la ruta.',
  "Permission d'une clé. Les libellés des permissions sont dans `x-pengou-scope-labels`.":
    'Permiso de una clave. Las etiquetas de los permisos están en `x-pengou-scope-labels`.',
  'Rôle dans un espace : propriétaire (`owner`), administrateur (`admin`) ou membre (`member`).':
    'Rol en un espacio de trabajo: propietario (`owner`), administrador (`admin`) o miembro (`member`).',
  'Propriétaire de la clé.': 'Propietario de la clave.',
  "Identifiant de l'utilisateur.": 'Identificador del usuario.',
  "Moyen d'accès : toujours `api-key` avec une clé.": 'Medio de acceso: siempre `api-key` con una clave.',
  'Espace lié à la clé, et rôle actuel du propriétaire dans cet espace.':
    'Espacio de trabajo vinculado a la clave, y rol actual del propietario en ese espacio de trabajo.',
  "Identifiant de l'espace.": 'Identificador del espacio de trabajo.',
  "Permissions effectivement exercées : celles de la clé que le rôle actuel permet, dans l'ordre du catalogue.":
    'Permisos que se ejercen realmente: los de la clave que el rol actual permite, en el orden del catálogo.',
  "Date d'expiration de la clé.": 'Fecha de caducidad de la clave.',
  "Attribution d'un contenu de la bibliothèque : sa source et sa licence.":
    'Atribución de un contenido de la biblioteca: su fuente y su licencia.',
  'Nom de la source.': 'Nombre de la fuente.',
  'Licence du contenu.': 'Licencia del contenido.',
  'Adresse de la source.': 'Dirección de la fuente.',
  'Espace de travail du quiz.': 'Espacio de trabajo del quiz.',
  "Identifiant de l'utilisateur auteur du quiz.": 'Identificador del usuario autor del quiz.',
  'Titre du quiz.': 'Título del quiz.',
  'Description, ou `null`.': 'Descripción, o `null`.',
  "Adresse de l'image de couverture, ou `null`.": 'Dirección de la imagen de portada, o `null`.',
  'Attribution du contenu copié depuis la bibliothèque, ou `null` pour un quiz créé à la main.':
    'Atribución del contenido copiado de la biblioteca, o `null` para un quiz creado a mano.',
  'Date de création.': 'Fecha de creación.',
  "Date du dernier appel réussi à la modification du quiz (`PATCH`), même s'il n'a rien changé. Les changements de questions, l'archivage et la restauration ne la modifient pas.":
    'Fecha de la última llamada correcta a la edición del quiz (`PATCH`), aunque no haya cambiado nada. Los cambios en las preguntas, el archivado y la restauración no la modifican.',
  "Date d'archivage, ou `null` pour un quiz actif.": 'Fecha de archivado, o `null` para un quiz activo.',
  'Quiz tel que la liste le rend : le quiz et son nombre de questions.':
    'Quiz tal como lo devuelve la lista: el quiz y su número de preguntas.',
  'Nombre de questions du quiz.': 'Número de preguntas del quiz.',
  "Titre du quiz, qui ne peut pas être vide ni fait seulement d'espaces.":
    'Título del quiz, que no puede estar vacío ni constar solo de espacios.',
  'Description, facultative.': 'Descripción, opcional.',
  'Seuls les champs présents sont modifiés.': 'Solo se modifican los campos presentes.',
  'Nouveau titre, non vide.': 'Nuevo título, no vacío.',
  'Nouvelle description ; `null` la retire.': 'Nueva descripción; `null` la quita.',
  'Image de couverture : une adresse `http` ou `https`, ou un chemin relatif comme celui que rend `POST /api/media`. `null` la retire.':
    'Imagen de portada: una dirección `http` o `https`, o una ruta relativa como la que devuelve `POST /api/media`. `null` la quita.',
  '`mcq` : choix multiples, `truefalse` : vrai ou faux, `text` : réponse libre, `slider` : curseur, `wordcloud` : nuage de mots, `poll` : sondage, `qna` : questions de la salle.':
    '`mcq`: opción múltiple, `truefalse`: verdadero o falso, `text`: respuesta libre, `slider`: deslizador, `wordcloud`: nube de palabras, `poll`: encuesta, `qna`: preguntas del público.',
  'Question à choix multiples : de 2 à 6 options, dont au moins une correcte. Le joueur choisit une option, et sa réponse est juste si cette option est correcte.':
    'Pregunta de opción múltiple: de 2 a 6 opciones, de las que al menos una es correcta. El jugador elige una opción, y su respuesta es correcta si esa opción lo es.',
  "Options proposées aux joueurs, dans l'ordre d'affichage. Au moins une doit être correcte.":
    'Opciones propuestas a los jugadores, en el orden en que se muestran. Al menos una debe ser correcta.',
  'Affirmation à juger vraie ou fausse.': 'Afirmación que hay que juzgar verdadera o falsa.',
  "Vrai si l'affirmation est vraie.": 'Verdadero si la afirmación es verdadera.',
  'Réponse libre saisie par les joueurs, comparée aux réponses acceptées sans tenir compte des accents ni, par défaut, de la casse.':
    'Respuesta libre escrita por los jugadores, comparada con las respuestas aceptadas sin tener en cuenta los acentos ni, por defecto, las mayúsculas.',
  'Réponses acceptées, de 1 à 20.': 'Respuestas aceptadas, de 1 a 20.',
  'Vrai pour que la casse compte dans la comparaison.': 'Verdadero para que las mayúsculas cuenten en la comparación.',
  'Valeur numérique à placer sur un curseur. `min` doit être inférieur à `max`, et `correct` compris entre les deux.':
    'Valor numérico que hay que situar en un deslizador. `min` debe ser menor que `max`, y `correct` debe estar entre ambos.',
  'Borne basse du curseur.': 'Límite inferior del deslizador.',
  'Borne haute du curseur, supérieure à `min`.': 'Límite superior del deslizador, mayor que `min`.',
  'Bonne réponse, entre `min` et `max`.': 'Respuesta correcta, entre `min` y `max`.',
  'Pas du curseur, strictement positif. Facultatif.': 'Paso del deslizador, estrictamente positivo. Opcional.',
  'Nuage de mots : les joueurs proposent des mots, sans bonne réponse ni points. Le contenu est un objet vide.':
    'Nube de palabras: los jugadores proponen palabras, sin respuesta correcta ni puntos. El contenido es un objeto vacío.',
  'Sondage : de 2 à 6 options, sans bonne réponse ni points.':
    'Encuesta: de 2 a 6 opciones, sin respuesta correcta ni puntos.',
  "Questions de la salle : les joueurs proposent des textes (200 caractères au plus, 3 par joueur et 500 par partie), l'animateur prépare la liste, puis les joueurs votent pour 3 propositions au plus ; sans bonne réponse ni points. Le `timeLimit` de la question est la durée de la saisie. Tous les champs du contenu sont facultatifs : un objet vide donne les valeurs par défaut.":
    'Preguntas del público: los jugadores proponen textos (200 caracteres como máximo, 3 por jugador y 500 por partida), el anfitrión prepara la lista y luego los jugadores votan hasta 3 propuestas; sin respuesta correcta ni puntos. El `timeLimit` de la pregunta es la duración de la fase de propuestas. Todos los campos del contenido son opcionales: un objeto vacío da los valores por defecto.',
  "`validated` : une proposition ne s'affiche qu'une fois retenue par l'animateur. `direct` : elle s'affiche dès son arrivée, et l'animateur peut la retirer. Par défaut `validated`.":
    '`validated`: una propuesta solo se muestra cuando el anfitrión la ha aceptado. `direct`: se muestra en cuanto llega, y el anfitrión puede retirarla. Por defecto, `validated`.',
  "Vrai pour que rien ne relie une proposition à son auteur une fois l'étape terminée ; faux pour afficher le pseudo de l'auteur à côté de sa proposition, dans la partie, le rapport et l'export. Par défaut vrai.":
    'Verdadero para que nada vincule una propuesta con su autor una vez terminada la etapa; falso para mostrar el apodo del autor junto a su propuesta, durante la partida, en el informe y en la exportación. Por defecto, verdadero.',
  'Durée du vote, en secondes, de 10 à 600. Par défaut 60.':
    'Duración de la votación, en segundos, de 10 a 600. Por defecto, 60.',
  "Options proposées aux joueurs, dans l'ordre d'affichage.":
    'Opciones propuestas a los jugadores, en el orden en que se muestran.',
  'Vrai pour autoriser plusieurs choix par joueur.': 'Verdadero para permitir varias opciones por jugador.',
  "Contenu propre au type de la question, tel qu'un corps de requête l'envoie. Les champs inconnus y sont refusés par le schéma (le serveur, lui, les ignore).":
    'Contenido propio del tipo de la pregunta, tal como lo envía un cuerpo de solicitud. El esquema rechaza los campos desconocidos (el servidor, en cambio, los ignora).',
  "Contenu propre au type de la question, tel qu'une réponse le rend : celui du `type` de la question. Des champs peuvent s'y ajouter sans préavis.":
    'Contenido propio del tipo de la pregunta, tal como lo devuelve una respuesta: el del `type` de la pregunta. Pueden añadirse campos sin previo aviso.',
  'Identifiant de la question.': 'Identificador de la pregunta.',
  'Quiz de la question.': 'Quiz de la pregunta.',
  'Énoncé.': 'Enunciado.',
  "Chemin de l'image de la question, ou `null`.": 'Ruta de la imagen de la pregunta, o `null`.',
  "Texte alternatif de l'image, ou `null`.": 'Texto alternativo de la imagen, o `null`.',
  'Temps de réponse, en secondes.': 'Tiempo de respuesta, en segundos.',
  'Temps de lecture, en secondes.': 'Tiempo de lectura, en segundos.',
  "Rang de la question : le quiz se joue dans l'ordre croissant de ce champ. Une suppression peut y laisser des trous.":
    'Posición de la pregunta: el quiz se juega en orden creciente de este campo. Una eliminación puede dejar huecos.',
  'Attribution, pour une question copiée depuis la bibliothèque ; `null` sinon.':
    'Atribución, para una pregunta copiada de la biblioteca; `null` en caso contrario.',
  'Question à ajouter. Le contenu (`payload`) dépend du type, qui ne pourra plus changer.':
    'Pregunta que se añade. El contenido (`payload`) depende del tipo, que ya no podrá cambiar.',
  'Type de la question.': 'Tipo de la pregunta.',
  "Énoncé, tel que les joueurs le liront. Il ne peut pas être vide ni fait seulement d'espaces.":
    'Enunciado, tal como lo leerán los jugadores. No puede estar vacío ni constar solo de espacios.',
  "Temps de lecture de l'énoncé avant l'ouverture des réponses, en secondes. 0 supprime la phase de lecture.":
    'Tiempo de lectura del enunciado antes de que se abran las respuestas, en segundos. 0 suprime la fase de lectura.',
  "Chemin d'une image envoyée par `POST /api/media` dans l'espace de la clé. Une adresse externe ou l'image d'un autre espace est refusée.":
    'Ruta de una imagen subida con `POST /api/media` al espacio de trabajo de la clave. Una dirección externa o la imagen de otro espacio de trabajo se rechaza.',
  "Texte alternatif de l'image, lu aux joueurs qui ne la voient pas.":
    'Texto alternativo de la imagen, que se lee a los jugadores que no la ven.',
  'Contenu propre au type.': 'Contenido propio del tipo.',
  'Seuls les champs présents sont modifiés. Le type ne change pas : un contenu (`payload`) est validé contre le type de la question.':
    'Solo se modifican los campos presentes. El tipo no cambia: un contenido (`payload`) se valida con respecto al tipo de la pregunta.',
  'Nouveau contenu, du type de la question.': 'Nuevo contenido, del tipo de la pregunta.',
  "Chemin d'une image envoyée par `POST /api/media` dans l'espace de la clé. Une adresse externe ou l'image d'un autre espace est refusée. `null` retire l'image, et son texte alternatif si le corps n'en fournit pas.":
    'Ruta de una imagen subida con `POST /api/media` al espacio de trabajo de la clave. Una dirección externa o la imagen de otro espacio de trabajo se rechaza. `null` quita la imagen, y también su texto alternativo si el cuerpo no proporciona uno.',
  "Texte alternatif de l'image ; `null` ou une chaîne vide le retire.":
    'Texto alternativo de la imagen; `null` o una cadena vacía lo quitan.',
  "Identifiants de toutes les questions du quiz, chacune une fois, dans le nouvel ordre. Une liste incomplète, avec un doublon ou une question d'un autre quiz répond 404.":
    'Identificadores de todas las preguntas del quiz, cada una solo una vez, en el nuevo orden. Una lista incompleta, con un duplicado o con una pregunta de otro quiz responde 404.',
  'Identifiant du thème, à passer dans le critère `theme`.':
    'Identificador del tema, que se pasa en el criterio `theme`.',
  'Libellé du thème.': 'Etiqueta del tema.',
  'Public visé. Comme critère, `enfants` et `adultes` retiennent aussi le contenu marqué `tous`.':
    'Público objetivo. Como criterio, `enfants` y `adultes` incluyen también el contenido marcado como `tous`.',
  'Thèmes, par libellé.': 'Temas, ordenados por etiqueta.',
  'Codes des langues présentes dans le catalogue (`fr`, `en`…).':
    'Códigos de los idiomas presentes en el catálogo (`fr`, `en`…).',
  'Identifiant de la question dans le catalogue.': 'Identificador de la pregunta en el catálogo.',
  'Identifiant du quiz dans le catalogue.': 'Identificador del quiz en el catálogo.',
  'Nombre de questions.': 'Número de preguntas.',
  'Critères facultatifs ; une valeur vide est ignorée.': 'Criterios opcionales; un valor vacío se ignora.',
  "Nombre de questions voulues. Le tirage en rend moins si le catalogue n'en a pas assez.":
    'Número de preguntas deseadas. El sorteo devuelve menos si el catálogo no tiene suficientes.',
  "Identifiant d'une question du catalogue ; une chaîne faite seulement d'espaces est refusée.":
    'Identificador de una pregunta del catálogo; una cadena formada solo por espacios se rechaza.',
  'Identifiants de questions à écarter, par exemple celles déjà tirées.':
    'Identificadores de las preguntas que se excluyen, por ejemplo las ya sorteadas.',
  'Titre du nouveau quiz.': 'Título del nuevo quiz.',
  "Questions du catalogue, dans l'ordre du quiz, chacune une fois.":
    'Preguntas del catálogo, en el orden del quiz, cada una solo una vez.',
  "Chemin de l'image sur l'instance, à passer dans le champ `media` d'une question ou `cover` d'un quiz.":
    'Ruta de la imagen en la instancia, que se pasa en el campo `media` de una pregunta o `cover` de un quiz.',
  "État de la partie : salle d'attente (`lobby`), en cours (`active`), terminée (`ended`) ou abandonnée faute d'activité (`abandoned`).":
    'Estado de la partida: sala de espera (`lobby`), en curso (`active`), terminada (`ended`) o abandonada por falta de actividad (`abandoned`).',
  'Identifiant de la partie.': 'Identificador de la partida.',
  'Code que les joueurs ont saisi pour rejoindre la partie.':
    'Código que los jugadores han introducido para unirse a la partida.',
  "Début de la partie, ou `null` si elle n'a pas commencé.": 'Inicio de la partida, o `null` si no ha empezado.',
  'Fin de la partie, ou `null`.': 'Fin de la partida, o `null`.',
  'Quiz joué.': 'Quiz jugado.',
  'Titre actuel du quiz joué.': 'Título actual del quiz jugado.',
  'Nombre de joueurs.': 'Número de jugadores.',
  'Début de la partie, ou `null`.': 'Inicio de la partida, o `null`.',
  "Statistiques de chaque question du quiz, dans l'ordre du quiz, y compris sans réponse.":
    'Estadísticas de cada pregunta del quiz, en el orden del quiz, incluidas las preguntas sin respuestas.',
  'Réponses données ; pour un sondage, le nombre de votants ; 0 pour des questions de la salle, dont les votants sont dans `qna`.':
    'Respuestas dadas; en una encuesta, el número de votantes; 0 en las preguntas del público, cuyos votantes están en `qna`.',
  'Réponses justes ; `null` pour un nuage de mots, un sondage ou des questions de la salle.':
    'Respuestas correctas; `null` en una nube de palabras, una encuesta o preguntas del público.',
  'Temps de réponse moyen en millisecondes ; `null` sans réponse, et pour un nuage de mots, un sondage ou des questions de la salle.':
    'Tiempo medio de respuesta en milisegundos; `null` si no hay respuestas, y en una nube de palabras, una encuesta o preguntas del público.',
  'Pour un nuage de mots, les mots proposés ; `null` pour les autres types.':
    'En una nube de palabras, las palabras propuestas; `null` en los demás tipos.',
  'Joueurs ayant proposé un mot.': 'Jugadores que han propuesto una palabra.',
  'Mots proposés, tous joueurs confondus.': 'Palabras propuestas por el conjunto de los jugadores.',
  'Mots regroupés, du plus fréquent au moins fréquent.':
    'Palabras agrupadas, de la más frecuente a la menos frecuente.',
  'Pour un sondage, la répartition des votes ; `null` pour les autres types.':
    'En una encuesta, el reparto de los votos; `null` en los demás tipos.',
  'Pour des questions de la salle, le classement des propositions retenues ; `null` pour les autres types. Une étape passée sans vote rend des compteurs à 0 et une liste vide.':
    'En las preguntas del público, la clasificación de las propuestas aceptadas; `null` en los demás tipos. Una etapa saltada sin votación devuelve contadores a 0 y una lista vacía.',
  "Propositions reçues pendant la saisie, y compris celles que l'animateur a retirées.":
    'Propuestas recibidas durante la fase de propuestas, incluidas las que el anfitrión retiró.',
  "Vrai si l'étape était anonyme : aucun pseudo n'est alors rendu.":
    'Verdadero si la etapa era anónima: en ese caso no se devuelve ningún apodo.',
  "Propositions retenues pour le vote, de la plus votée à la moins votée, à égalité dans leur ordre d'arrivée. Les propositions retirées ne sont pas conservées.":
    'Propuestas aceptadas para la votación, de la más votada a la menos votada, y en caso de empate por orden de llegada. Las propuestas retiradas no se conservan.',
  'Rang, à partir de 1.': 'Posición, empezando por 1.',
  "Pseudo de l'auteur, ou `null` si l'étape était anonyme.": 'Apodo del autor, o `null` si la etapa era anónima.',
  'Joueurs ayant voté.': 'Jugadores que han votado.',
  'Vrai si plusieurs choix étaient permis.': 'Verdadero si se permitían varias opciones.',
  'Joueurs, du meilleur score au moins bon.': 'Jugadores, de la mejor puntuación a la peor.',
  'Identifiant du joueur dans la partie.': 'Identificador del jugador en la partida.',
  'Pseudo choisi par le joueur.': 'Apodo elegido por el jugador.',
  'Score final.': 'Puntuación final.',
  'Réponses justes, hors nuages de mots, sondages et questions de la salle.':
    'Respuestas correctas, sin contar las nubes de palabras, las encuestas ni las preguntas del público.',
  'Réponses données, hors nuages de mots, sondages et questions de la salle.':
    'Respuestas dadas, sin contar las nubes de palabras, las encuestas ni las preguntas del público.',
  "Date d'arrivée dans l'espace.": 'Fecha de incorporación al espacio de trabajo.',
  'Nouveau rôle.': 'Nuevo rol.',
  "Identifiant de l'invitation.": 'Identificador de la invitación.',
  'Espace auquel elle donne accès.': 'Espacio de trabajo al que da acceso.',
  'Adresse invitée.': 'Correo electrónico invitado.',
  "Rôle donné à l'acceptation.": 'Rol que se concede al aceptarla.',
  "Utilisateur qui l'a créée ou renvoyée en dernier.": 'Usuario que la creó o la reenvió por última vez.',
  'En attente (`pending`), acceptée (`accepted`) ou révoquée (`revoked`).':
    'Pendiente (`pending`), aceptada (`accepted`) o revocada (`revoked`).',
  "Fin de validité de l'invitation.": 'Fin de la validez de la invitación.',
  "Date d'acceptation, ou `null`.": 'Fecha de aceptación, o `null`.',
  "Date du dernier envoi par e-mail réussi, ou `null` si aucun e-mail n'est parti.":
    'Fecha del último envío correcto por correo electrónico, o `null` si no se ha enviado ningún correo.',
  'Adresse à inviter.': 'Correo electrónico al que se invita.',
  "Rôle donné à l'acceptation, `member` si le champ est absent ou `null`. Toute autre valeur, `owner` compris, est refusée (400).":
    'Rol que se concede al aceptarla; `member` si el campo está ausente o es `null`. Cualquier otro valor, incluido `owner`, se rechaza (400).',
  "L'invitation, avec son jeton.": 'La invitación, con su token.',
  "Jeton de l'invitation. Il n'est rendu qu'à la création et au renvoi ; quiconque le détient peut accepter l'invitation.":
    'Token de la invitación. Solo se devuelve al crearla y al reenviarla; cualquiera que lo tenga puede aceptar la invitación.',
  "Vrai si l'e-mail d'invitation est parti. Faux sur une instance sans envoi d'e-mails.":
    'Verdadero si el correo de invitación se ha enviado. Falso en una instancia que no envía correos electrónicos.',
  "Présent quand l'e-mail n'a pas été envoyé parce que l'adresse de l'auteur n'est pas confirmée (instance à plusieurs espaces, comme le service hébergé).":
    'Presente cuando el correo no se ha enviado porque la dirección del autor no está confirmada (instancia con varios espacios de trabajo, como el servicio alojado).',
  "`INVALID_API_KEY`, avec l'en-tête `WWW-Authenticate: Bearer` : l'en-tête `Authorization` porte le schéma `Bearer`, mais la clé est vide, inconnue, expirée ou révoquée, ou son propriétaire n'a plus accès à l'espace. Les causes ne sont volontairement pas distinguées.\n\nSans code ni `WWW-Authenticate` : la requête n'a pas d'en-tête `Authorization`, ou il porte un autre schéma que `Bearer` (`Basic`, par exemple). La route cherche alors une session de l'application et n'en trouve pas.":
    '`INVALID_API_KEY`, con la cabecera `WWW-Authenticate: Bearer`: la cabecera `Authorization` lleva el esquema `Bearer`, pero la clave está vacía, es desconocida, ha caducado o se ha revocado, o su propietario ya no tiene acceso al espacio de trabajo. Las causas no se distinguen, de forma deliberada.\n\nSin código ni `WWW-Authenticate`: la solicitud no tiene cabecera `Authorization`, o esta lleva un esquema distinto de `Bearer` (`Basic`, por ejemplo). La ruta busca entonces una sesión de la aplicación y no la encuentra.',
  'Seulement avec `INVALID_API_KEY`, et vaut alors `Bearer`.':
    'Solo con `INVALID_API_KEY`, y en ese caso vale `Bearer`.',
  'Clé invalide, expirée ou révoquée': 'Clave no válida, caducada o revocada',
  'Aucune clé dans la requête': 'Ninguna clave en la solicitud',
  "`RATE_LIMITED` : la clé a dépassé sa limite de {{rateLimit}} requêtes par minute. La requête n'a pas été traitée.\n\nSans code, avec les champs `statusCode` et `message` : la limite générale par adresse IP, qui s'applique en plus, est dépassée.":
    '`RATE_LIMITED`: la clave ha superado su límite de {{rateLimit}} solicitudes por minuto. La solicitud no se ha procesado.\n\nSin código, con los campos `statusCode` y `message`: se ha superado el límite general por dirección IP, que se aplica además del de la clave.',
  'Nombre de secondes à attendre avant de réessayer.':
    'Número de segundos que hay que esperar antes de volver a intentarlo.',
  'Limite de la clé': 'Límite de la clave',
  "Limite de l'adresse IP": 'Límite de la dirección IP',
  "`RATE_LIMITED` : la clé a dépassé sa limite de {{rateLimit}} requêtes par minute. La requête n'a pas été traitée.\n\nSans code, avec les champs `statusCode` et `message` : la limite générale par adresse IP, qui s'applique en plus, est dépassée.\n\nSans code : plus de 20 invitations créées ou renvoyées en une heure par l'utilisateur, toutes routes confondues.":
    '`RATE_LIMITED`: la clave ha superado su límite de {{rateLimit}} solicitudes por minuto. La solicitud no se ha procesado.\n\nSin código, con los campos `statusCode` y `message`: se ha superado el límite general por dirección IP, que se aplica además del de la clave.\n\nSin código: el usuario ha creado o reenviado más de 20 invitaciones en una hora, sumando todas las rutas.',
  "Trop d'invitations": 'Demasiadas invitaciones',
  "`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.":
    '`TERMS_ACCEPTANCE_REQUIRED`: la instancia ha publicado unas nuevas condiciones de uso que el propietario de la clave aún no ha aceptado. Debe iniciar sesión en la aplicación para aceptarlas.',
  "Conditions d'utilisation à accepter": 'Condiciones de uso por aceptar',
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.":
    '`INSUFFICIENT_SCOPE`: la clave no tiene los permisos de la ruta, o ya no tiene el rol que los permite (un usuario que pasa a ser simple miembro pierde `workspace:manage`). El campo `required` enumera los permisos exigidos.\n\n`TERMS_ACCEPTANCE_REQUIRED`: la instancia ha publicado unas nuevas condiciones de uso que el propietario de la clave aún no ha aceptado. Debe iniciar sesión en la aplicación para aceptarlas.',
  'Permission manquante': 'Falta un permiso',
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.\n\nSans code, avant même la lecture de la clé : la requête porte un en-tête `Origin` étranger à l'instance, ou, sans `Origin`, un en-tête `Sec-Fetch-Site` qui vaut `cross-site` ou `same-site`. Un script n'envoie pas ces en-têtes ; un navigateur, si.":
    '`INSUFFICIENT_SCOPE`: la clave no tiene los permisos de la ruta, o ya no tiene el rol que los permite (un usuario que pasa a ser simple miembro pierde `workspace:manage`). El campo `required` enumera los permisos exigidos.\n\n`TERMS_ACCEPTANCE_REQUIRED`: la instancia ha publicado unas nuevas condiciones de uso que el propietario de la clave aún no ha aceptado. Debe iniciar sesión en la aplicación para aceptarlas.\n\nSin código, incluso antes de leer la clave: la solicitud lleva una cabecera `Origin` ajena a la instancia o, sin `Origin`, una cabecera `Sec-Fetch-Site` con el valor `cross-site` o `same-site`. Un script no envía estas cabeceras; un navegador, sí.',
  'Origine non autorisée': 'Origen no autorizado',
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.\n\nSans code : l'en-tête facultatif `x-tenant-id` désigne un autre espace que celui de la clé.":
    '`INSUFFICIENT_SCOPE`: la clave no tiene los permisos de la ruta, o ya no tiene el rol que los permite (un usuario que pasa a ser simple miembro pierde `workspace:manage`). El campo `required` enumera los permisos exigidos.\n\n`TERMS_ACCEPTANCE_REQUIRED`: la instancia ha publicado unas nuevas condiciones de uso que el propietario de la clave aún no ha aceptado. Debe iniciar sesión en la aplicación para aceptarlas.\n\nSin código: la cabecera opcional `x-tenant-id` designa un espacio de trabajo distinto del de la clave.',
  'Autre espace': 'Otro espacio de trabajo',
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.\n\nSans code : l'en-tête facultatif `x-tenant-id` désigne un autre espace que celui de la clé.\n\nSans code, avant même la lecture de la clé : la requête porte un en-tête `Origin` étranger à l'instance, ou, sans `Origin`, un en-tête `Sec-Fetch-Site` qui vaut `cross-site` ou `same-site`. Un script n'envoie pas ces en-têtes ; un navigateur, si.":
    '`INSUFFICIENT_SCOPE`: la clave no tiene los permisos de la ruta, o ya no tiene el rol que los permite (un usuario que pasa a ser simple miembro pierde `workspace:manage`). El campo `required` enumera los permisos exigidos.\n\n`TERMS_ACCEPTANCE_REQUIRED`: la instancia ha publicado unas nuevas condiciones de uso que el propietario de la clave aún no ha aceptado. Debe iniciar sesión en la aplicación para aceptarlas.\n\nSin código: la cabecera opcional `x-tenant-id` designa un espacio de trabajo distinto del de la clave.\n\nSin código, incluso antes de leer la clave: la solicitud lleva una cabecera `Origin` ajena a la instancia o, sin `Origin`, una cabecera `Sec-Fetch-Site` con el valor `cross-site` o `same-site`. Un script no envía estas cabeceras; un navegador, sí.',
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.\n\nSans code : l'en-tête facultatif `x-tenant-id` désigne un autre espace que celui de la clé.\n\n`email_unverified_quiz_limit` : sur une instance à plusieurs espaces qui envoie des e-mails, comme le service hébergé, un compte à l'adresse non confirmée ne possède qu'un quiz actif. Il doit confirmer son adresse pour en créer d'autres.\n\n`workspace_quiz_limit` : l'espace compte déjà {{quizMax}} quiz, archivés compris, le maximum de cette instance. Supprimez des quiz pour en créer d'autres.\n\nSans code, avant même la lecture de la clé : la requête porte un en-tête `Origin` étranger à l'instance, ou, sans `Origin`, un en-tête `Sec-Fetch-Site` qui vaut `cross-site` ou `same-site`. Un script n'envoie pas ces en-têtes ; un navigateur, si.":
    '`INSUFFICIENT_SCOPE`: la clave no tiene los permisos de la ruta, o ya no tiene el rol que los permite (un usuario que pasa a ser simple miembro pierde `workspace:manage`). El campo `required` enumera los permisos exigidos.\n\n`TERMS_ACCEPTANCE_REQUIRED`: la instancia ha publicado unas nuevas condiciones de uso que el propietario de la clave aún no ha aceptado. Debe iniciar sesión en la aplicación para aceptarlas.\n\nSin código: la cabecera opcional `x-tenant-id` designa un espacio de trabajo distinto del de la clave.\n\n`email_unverified_quiz_limit`: en una instancia con varios espacios de trabajo que envía correos electrónicos, como el servicio alojado, una cuenta con el correo electrónico sin confirmar solo puede tener un quiz activo. Debe confirmar su correo electrónico para crear más.\n\n`workspace_quiz_limit`: el espacio de trabajo ya tiene {{quizMax}} quiz, incluidos los archivados, el máximo de esta instancia. Elimina algunos quiz para crear otros.\n\nSin código, incluso antes de leer la clave: la solicitud lleva una cabecera `Origin` ajena a la instancia o, sin `Origin`, una cabecera `Sec-Fetch-Site` con el valor `cross-site` o `same-site`. Un script no envía estas cabeceras; un navegador, sí.',
  'Adresse non confirmée': 'Correo electrónico sin confirmar',
  "Plafond de l'espace": 'Límite del espacio de trabajo',
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.\n\nSans code : l'en-tête facultatif `x-tenant-id` désigne un autre espace que celui de la clé.\n\n`email_unverified_quiz_limit` : sur une instance à plusieurs espaces qui envoie des e-mails, comme le service hébergé, un compte à l'adresse non confirmée ne possède qu'un quiz actif. Il doit confirmer son adresse pour en créer d'autres.\n\nSans code, avant même la lecture de la clé : la requête porte un en-tête `Origin` étranger à l'instance, ou, sans `Origin`, un en-tête `Sec-Fetch-Site` qui vaut `cross-site` ou `same-site`. Un script n'envoie pas ces en-têtes ; un navigateur, si.":
    '`INSUFFICIENT_SCOPE`: la clave no tiene los permisos de la ruta, o ya no tiene el rol que los permite (un usuario que pasa a ser simple miembro pierde `workspace:manage`). El campo `required` enumera los permisos exigidos.\n\n`TERMS_ACCEPTANCE_REQUIRED`: la instancia ha publicado unas nuevas condiciones de uso que el propietario de la clave aún no ha aceptado. Debe iniciar sesión en la aplicación para aceptarlas.\n\nSin código: la cabecera opcional `x-tenant-id` designa un espacio de trabajo distinto del de la clave.\n\n`email_unverified_quiz_limit`: en una instancia con varios espacios de trabajo que envía correos electrónicos, como el servicio alojado, una cuenta con el correo electrónico sin confirmar solo puede tener un quiz activo. Debe confirmar su correo electrónico para crear más.\n\nSin código, incluso antes de leer la clave: la solicitud lleva una cabecera `Origin` ajena a la instancia o, sin `Origin`, una cabecera `Sec-Fetch-Site` con el valor `cross-site` o `same-site`. Un script no envía estas cabeceras; un navegador, sí.',
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.\n\nSans code : l'en-tête facultatif `x-tenant-id` désigne un autre espace que celui de la clé.\n\nSans code : l'espace d'images de l'espace de travail est plein ou compte déjà 1000 images, ou, pour un compte à l'adresse non confirmée, son espace réduit est plein. Ce plafond ne s'applique que sur une instance à plusieurs espaces, comme le service hébergé.\n\nSans code, avant même la lecture de la clé : la requête porte un en-tête `Origin` étranger à l'instance, ou, sans `Origin`, un en-tête `Sec-Fetch-Site` qui vaut `cross-site` ou `same-site`. Un script n'envoie pas ces en-têtes ; un navigateur, si.":
    '`INSUFFICIENT_SCOPE`: la clave no tiene los permisos de la ruta, o ya no tiene el rol que los permite (un usuario que pasa a ser simple miembro pierde `workspace:manage`). El campo `required` enumera los permisos exigidos.\n\n`TERMS_ACCEPTANCE_REQUIRED`: la instancia ha publicado unas nuevas condiciones de uso que el propietario de la clave aún no ha aceptado. Debe iniciar sesión en la aplicación para aceptarlas.\n\nSin código: la cabecera opcional `x-tenant-id` designa un espacio de trabajo distinto del de la clave.\n\nSin código: el espacio de imágenes del espacio de trabajo está lleno o ya contiene 1000 imágenes, o bien, en una cuenta con el correo electrónico sin confirmar, su espacio reducido está lleno. Este límite solo se aplica en una instancia con varios espacios de trabajo, como el servicio alojado.\n\nSin código, incluso antes de leer la clave: la solicitud lleva una cabecera `Origin` ajena a la instancia o, sin `Origin`, una cabecera `Sec-Fetch-Site` con el valor `cross-site` o `same-site`. Un script no envía estas cabeceras; un navegador, sí.',
  'Espace plein': 'Espacio de imágenes lleno',
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.\n\nSans code : le paramètre `tenantId` désigne un autre espace que celui de la clé.":
    '`INSUFFICIENT_SCOPE`: la clave no tiene los permisos de la ruta, o ya no tiene el rol que los permite (un usuario que pasa a ser simple miembro pierde `workspace:manage`). El campo `required` enumera los permisos exigidos.\n\n`TERMS_ACCEPTANCE_REQUIRED`: la instancia ha publicado unas nuevas condiciones de uso que el propietario de la clave aún no ha aceptado. Debe iniciar sesión en la aplicación para aceptarlas.\n\nSin código: el parámetro `tenantId` designa un espacio de trabajo distinto del de la clave.',
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.\n\nSans code : le paramètre `tenantId` désigne un autre espace que celui de la clé.\n\nSans code, avant même la lecture de la clé : la requête porte un en-tête `Origin` étranger à l'instance, ou, sans `Origin`, un en-tête `Sec-Fetch-Site` qui vaut `cross-site` ou `same-site`. Un script n'envoie pas ces en-têtes ; un navigateur, si.":
    '`INSUFFICIENT_SCOPE`: la clave no tiene los permisos de la ruta, o ya no tiene el rol que los permite (un usuario que pasa a ser simple miembro pierde `workspace:manage`). El campo `required` enumera los permisos exigidos.\n\n`TERMS_ACCEPTANCE_REQUIRED`: la instancia ha publicado unas nuevas condiciones de uso que el propietario de la clave aún no ha aceptado. Debe iniciar sesión en la aplicación para aceptarlas.\n\nSin código: el parámetro `tenantId` designa un espacio de trabajo distinto del de la clave.\n\nSin código, incluso antes de leer la clave: la solicitud lleva una cabecera `Origin` ajena a la instancia o, sin `Origin`, una cabecera `Sec-Fetch-Site` con el valor `cross-site` o `same-site`. Un script no envía estas cabeceras; un navegador, sí.',
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.\n\nSans code : le paramètre `tenantId` désigne un autre espace que celui de la clé.\n\nSans code : seul un propriétaire peut nommer un propriétaire ou changer le rôle d'un propriétaire. Un administrateur reçoit ce refus.\n\nSans code, avant même la lecture de la clé : la requête porte un en-tête `Origin` étranger à l'instance, ou, sans `Origin`, un en-tête `Sec-Fetch-Site` qui vaut `cross-site` ou `same-site`. Un script n'envoie pas ces en-têtes ; un navigateur, si.":
    '`INSUFFICIENT_SCOPE`: la clave no tiene los permisos de la ruta, o ya no tiene el rol que los permite (un usuario que pasa a ser simple miembro pierde `workspace:manage`). El campo `required` enumera los permisos exigidos.\n\n`TERMS_ACCEPTANCE_REQUIRED`: la instancia ha publicado unas nuevas condiciones de uso que el propietario de la clave aún no ha aceptado. Debe iniciar sesión en la aplicación para aceptarlas.\n\nSin código: el parámetro `tenantId` designa un espacio de trabajo distinto del de la clave.\n\nSin código: solo un propietario puede nombrar a un propietario o cambiar el rol de un propietario. Un administrador recibe este rechazo.\n\nSin código, incluso antes de leer la clave: la solicitud lleva una cabecera `Origin` ajena a la instancia o, sin `Origin`, una cabecera `Sec-Fetch-Site` con el valor `cross-site` o `same-site`. Un script no envía estas cabeceras; un navegador, sí.',
  'Réservé aux propriétaires': 'Reservado a los propietarios',
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées.\n\n`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter.\n\nSans code : le paramètre `tenantId` désigne un autre espace que celui de la clé.\n\nSans code : seul un propriétaire peut retirer un propriétaire. Un administrateur reçoit ce refus.\n\nSans code, avant même la lecture de la clé : la requête porte un en-tête `Origin` étranger à l'instance, ou, sans `Origin`, un en-tête `Sec-Fetch-Site` qui vaut `cross-site` ou `same-site`. Un script n'envoie pas ces en-têtes ; un navigateur, si.":
    '`INSUFFICIENT_SCOPE`: la clave no tiene los permisos de la ruta, o ya no tiene el rol que los permite (un usuario que pasa a ser simple miembro pierde `workspace:manage`). El campo `required` enumera los permisos exigidos.\n\n`TERMS_ACCEPTANCE_REQUIRED`: la instancia ha publicado unas nuevas condiciones de uso que el propietario de la clave aún no ha aceptado. Debe iniciar sesión en la aplicación para aceptarlas.\n\nSin código: el parámetro `tenantId` designa un espacio de trabajo distinto del de la clave.\n\nSin código: solo un propietario puede quitar a un propietario. Un administrador recibe este rechazo.\n\nSin código, incluso antes de leer la clave: la solicitud lleva una cabecera `Origin` ajena a la instancia o, sin `Origin`, una cabecera `Sec-Fetch-Site` con el valor `cross-site` o `same-site`. Un script no envía estas cabeceras; un navegador, sí.',
  'Lire vos quiz et leurs questions': 'Leer tus quiz y sus preguntas',
  'Créer, modifier et supprimer des quiz': 'Crear, editar y eliminar quiz',
  'Consulter la bibliothèque de questions': 'Consultar la biblioteca de preguntas',
  'Envoyer des images': 'Subir imágenes',
  'Lire les rapports de partie': 'Leer los informes de partida',
  'Gérer les membres et les invitations': 'Gestionar los miembros y las invitaciones',
}
