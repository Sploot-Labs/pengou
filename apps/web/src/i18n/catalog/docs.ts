import { defineCatalog } from './define'

/**
 * Zone « documentation » : page publique `/docs/api`. Seuls les textes écrits dans le web y figurent ;
 * les textes de la description OpenAPI sont traduits par le serveur (`GET /api/openapi.json?lang=`).
 * La page reprend sans les redéfinir des clés d'autres zones : « Réessayer » (commun), « ou » (hôte),
 * et de la zone « accès » le nom de l'écran « Accès API et IA », « Permissions » et les trois textes
 * de la copie d'une commande.
 */
export const docs = defineCatalog({
  en: {
    // Page et états de chargement
    "Documentation de l'API": 'API documentation',
    'Créez et modifiez vos quiz, lisez vos rapports de partie depuis vos scripts.':
      'Create and edit your quizzes and read your game reports from your scripts.',
    'Gérer mes clés API': 'Manage my API keys',
    'Chargement de la documentation…': 'Loading the documentation…',
    "L'accès par clé API n'est pas activé sur cette instance. Son administrateur peut l'activer dans la configuration du serveur.":
      'API key access is not enabled on this instance. Its administrator can enable it in the server configuration.',
    "La documentation n'a pas pu être chargée.": 'The documentation could not be loaded.',

    // Sommaire et titres des sections
    'Sommaire de la documentation': 'Documentation contents',
    'Premiers pas': 'Getting started',
    Authentification: 'Authentication',
    'Erreurs partagées': 'Shared errors',

    // Premiers pas (phrases coupées par un lien ou par du code)
    "Créez une clé sur l'écran": 'Create a key on the',
    ", avec les permissions utiles à votre script. Elle n'est affichée qu'une fois : gardez-la dans une variable d'environnement, ici":
      ' screen, with the permissions your script needs. It is shown only once: keep it in an environment variable, here',
    "Vérifiez-la avec un premier appel, qui rend votre compte, l'espace de la clé et ses permissions :":
      "Check it with a first call, which returns your account, the key's workspace and its permissions:",
    'Commande curl : premier appel': 'curl command: first call',
    "Parcourez les rubriques ci-dessous : chaque route donne ses permissions, ses champs, un exemple d'appel et ses réponses.":
      'Browse the sections below: each route lists its permissions, its fields, an example call and its responses.',
    "Les commandes sont écrites pour un terminal de type bash ou zsh. Sous Windows, lancez-les dans Git Bash ou WSL ; dans PowerShell, la commande s'appelle":
      'The commands are written for a bash or zsh terminal. On Windows, run them in Git Bash or WSL; in PowerShell, the command is called',
    ", la variable s'écrit": ', the variable is written',
    'et une ligne se poursuit par un accent grave.': 'and a line continues with a backtick.',
    'Adresse de base :': 'Base URL:',
    'La description complète est aussi disponible au format OpenAPI {version}, à importer dans Postman, Insomnia, Bruno ou un générateur de client :':
      'The full description is also available in OpenAPI {version} format, to import into Postman, Insomnia, Bruno or a client generator:',
    'Télécharger la description OpenAPI': 'Download the OpenAPI description',

    // Authentification (texte de repli, quand le document ne décrit pas son schéma de sécurité)
    "Chaque requête porte la clé dans l'en-tête `Authorization`, avec le schéma `Bearer`. La clé ne se transmet jamais dans l'adresse.":
      'Every request carries the key in the `Authorization` header, with the `Bearer` scheme. The key is never sent in the URL.',

    // Erreurs partagées
    "Ces erreurs reviennent d'une route à l'autre. Elles sont réunies ici par statut, avec toutes leurs causes ; chaque route ne liste que celles qui la concernent. Un script doit tester le champ":
      'These errors come up from one route to the next. They are grouped here by status, with all their causes; each route lists only those that apply to it. A script should test the',
    ', stable quand il est présent, plutôt que le message.':
      ' field, which is stable when present, rather than the message.',

    // Détail d'une route. « Réponses » existe côté joueur au sens des réponses à une question
    // (« Answers ») : ici ce sont celles du serveur, d'où la clé à contexte, lue par `tc`.
    'Toute clé valide, sans permission particulière.': 'Any valid key, with no particular permission.',
    Paramètres: 'Parameters',
    'Corps de la requête': 'Request body',
    "Exemple d'appel": 'Example call',
    Exemple: 'Example',
    'Réponses#http': 'Responses',
    'Commande curl : {summary}': 'curl command: {summary}',
    'Type de contenu :': 'Content type:',
    'En-tête': 'Header',
    'Exemple de réponse {status}': 'Example {status} response',
    'Exemple de réponse {status} : {label}': 'Example {status} response: {label}',
    "Exemple d'erreur {status}": 'Example {status} error',
    "Exemple d'erreur {status} : {label}": 'Example {status} error: {label}',
    ' : ': ': ',
    ' ; ': '; ',

    // Champs d'un schéma et emplacement d'un paramètre
    'Forme {n}': 'Shape {n}',
    obligatoire: 'required',
    "dans l'adresse": 'in the path',
    'paramètre de requête': 'query parameter',
    'en-tête': 'header',

    // Lecture du document (api/openapi.ts) : rubrique de repli, types, formats, contraintes
    Autres: 'Other',
    texte: 'text',
    entier: 'integer',
    nombre: 'number',
    booléen: 'boolean',
    objet: 'object',
    liste: 'list',
    'date et heure (ISO 8601)': 'date and time (ISO 8601)',
    'date (ISO 8601)': 'date (ISO 8601)',
    'identifiant (UUID)': 'identifier (UUID)',
    'adresse e-mail': 'email address',
    'adresse (URL)': 'address (URL)',
    fichier: 'file',
    'liste de textes': 'list of texts',
    "liste d'entiers": 'list of integers',
    'liste de nombres': 'list of numbers',
    'liste de booléens': 'list of booleans',
    "liste d'objets": 'list of objects',
    'liste ({type})': 'list ({type})',
    valeur: 'value',
    'valeur fixe {value}': 'fixed value {value}',
    '{type} ou null': '{type} or null',
    'une forme parmi {n}': 'one of {n} shapes',
    'valeurs admises : {values}': 'allowed values: {values}',
    'de {min} à {max} caractères': 'from {min} to {max} characters',
    '{count} caractère au plus': 'at most {count} character',
    '{count} caractères au plus': 'at most {count} characters',
    '{count} caractère au moins': 'at least {count} character',
    '{count} caractères au moins': 'at least {count} characters',
    'de {min} à {max}': 'from {min} to {max}',
    '{max} au plus': 'at most {max}',
    '{min} au moins': 'at least {min}',
    'supérieur à {value}': 'greater than {value}',
    'inférieur à {value}': 'less than {value}',
    'de {min} à {max} éléments': 'from {min} to {max} items',
    '{count} élément au plus': 'at most {count} item',
    '{count} éléments au plus': 'at most {count} items',
    '{count} élément au moins': 'at least {count} item',
    '{count} éléments au moins': 'at least {count} items',
    'par défaut : {value}': 'default: {value}',
  },
  es: {
    // Page et états de chargement
    "Documentation de l'API": 'Documentación de la API',
    'Créez et modifiez vos quiz, lisez vos rapports de partie depuis vos scripts.':
      'Crea y edita tus quiz y lee tus informes de partida desde tus scripts.',
    'Gérer mes clés API': 'Gestionar mis claves de API',
    'Chargement de la documentation…': 'Cargando la documentación…',
    "L'accès par clé API n'est pas activé sur cette instance. Son administrateur peut l'activer dans la configuration du serveur.":
      'El acceso por clave de API no está activado en esta instancia. Su administrador puede activarlo en la configuración del servidor.',
    "La documentation n'a pas pu être chargée.": 'No se ha podido cargar la documentación.',

    // Sommaire et titres des sections
    'Sommaire de la documentation': 'Índice de la documentación',
    'Premiers pas': 'Primeros pasos',
    Authentification: 'Autenticación',
    'Erreurs partagées': 'Errores compartidos',

    // Premiers pas (phrases coupées par un lien ou par du code)
    "Créez une clé sur l'écran": 'Crea una clave en la pantalla',
    ", avec les permissions utiles à votre script. Elle n'est affichée qu'une fois : gardez-la dans une variable d'environnement, ici":
      ', con los permisos que necesite tu script. Solo se muestra una vez: guárdala en una variable de entorno, aquí',
    "Vérifiez-la avec un premier appel, qui rend votre compte, l'espace de la clé et ses permissions :":
      'Compruébala con una primera llamada, que devuelve tu cuenta, el espacio de trabajo de la clave y sus permisos:',
    'Commande curl : premier appel': 'Comando curl: primera llamada',
    "Parcourez les rubriques ci-dessous : chaque route donne ses permissions, ses champs, un exemple d'appel et ses réponses.":
      'Recorre las secciones siguientes: cada ruta indica sus permisos, sus campos, un ejemplo de llamada y sus respuestas.',
    "Les commandes sont écrites pour un terminal de type bash ou zsh. Sous Windows, lancez-les dans Git Bash ou WSL ; dans PowerShell, la commande s'appelle":
      'Los comandos están escritos para un terminal de tipo bash o zsh. En Windows, ejecútalos en Git Bash o WSL; en PowerShell, el comando se llama',
    ", la variable s'écrit": ', la variable se escribe',
    'et une ligne se poursuit par un accent grave.': 'y una línea continúa con un acento grave.',
    'Adresse de base :': 'URL base:',
    'La description complète est aussi disponible au format OpenAPI {version}, à importer dans Postman, Insomnia, Bruno ou un générateur de client :':
      'La descripción completa también está disponible en formato OpenAPI {version}, para importarla en Postman, Insomnia, Bruno o un generador de clientes:',
    'Télécharger la description OpenAPI': 'Descargar la descripción OpenAPI',

    // Authentification (texte de repli, quand le document ne décrit pas son schéma de sécurité)
    "Chaque requête porte la clé dans l'en-tête `Authorization`, avec le schéma `Bearer`. La clé ne se transmet jamais dans l'adresse.":
      'Cada solicitud lleva la clave en la cabecera `Authorization`, con el esquema `Bearer`. La clave nunca se transmite en la URL.',

    // Erreurs partagées
    "Ces erreurs reviennent d'une route à l'autre. Elles sont réunies ici par statut, avec toutes leurs causes ; chaque route ne liste que celles qui la concernent. Un script doit tester le champ":
      'Estos errores se repiten de una ruta a otra. Aquí se agrupan por estado, con todas sus causas; cada ruta solo enumera los que le afectan. Un script debe comprobar el campo',
    ', stable quand il est présent, plutôt que le message.': ', estable cuando está presente, en lugar del mensaje.',

    // Détail d'une route
    'Toute clé valide, sans permission particulière.': 'Cualquier clave válida, sin ningún permiso en particular.',
    Paramètres: 'Parámetros',
    'Corps de la requête': 'Cuerpo de la solicitud',
    "Exemple d'appel": 'Ejemplo de llamada',
    Exemple: 'Ejemplo',
    'Réponses#http': 'Respuestas',
    'Commande curl : {summary}': 'Comando curl: {summary}',
    'Type de contenu :': 'Tipo de contenido:',
    'En-tête': 'Cabecera',
    'Exemple de réponse {status}': 'Ejemplo de respuesta {status}',
    'Exemple de réponse {status} : {label}': 'Ejemplo de respuesta {status}: {label}',
    "Exemple d'erreur {status}": 'Ejemplo de error {status}',
    "Exemple d'erreur {status} : {label}": 'Ejemplo de error {status}: {label}',
    ' : ': ': ',
    ' ; ': '; ',

    // Champs d'un schéma et emplacement d'un paramètre
    'Forme {n}': 'Forma {n}',
    obligatoire: 'obligatorio',
    "dans l'adresse": 'en la ruta',
    'paramètre de requête': 'parámetro de consulta',
    'en-tête': 'cabecera',

    // Lecture du document (api/openapi.ts) : rubrique de repli, types, formats, contraintes
    Autres: 'Otros',
    texte: 'texto',
    entier: 'entero',
    nombre: 'número',
    booléen: 'booleano',
    objet: 'objeto',
    liste: 'lista',
    'date et heure (ISO 8601)': 'fecha y hora (ISO 8601)',
    'date (ISO 8601)': 'fecha (ISO 8601)',
    'identifiant (UUID)': 'identificador (UUID)',
    'adresse e-mail': 'correo electrónico',
    'adresse (URL)': 'dirección (URL)',
    fichier: 'archivo',
    'liste de textes': 'lista de textos',
    "liste d'entiers": 'lista de enteros',
    'liste de nombres': 'lista de números',
    'liste de booléens': 'lista de booleanos',
    "liste d'objets": 'lista de objetos',
    'liste ({type})': 'lista ({type})',
    valeur: 'valor',
    'valeur fixe {value}': 'valor fijo {value}',
    '{type} ou null': '{type} o null',
    'une forme parmi {n}': 'una de {n} formas',
    'valeurs admises : {values}': 'valores admitidos: {values}',
    'de {min} à {max} caractères': 'de {min} a {max} caracteres',
    '{count} caractère au plus': 'como máximo {count} carácter',
    '{count} caractères au plus': 'como máximo {count} caracteres',
    '{count} caractère au moins': 'como mínimo {count} carácter',
    '{count} caractères au moins': 'como mínimo {count} caracteres',
    'de {min} à {max}': 'de {min} a {max}',
    '{max} au plus': 'como máximo {max}',
    '{min} au moins': 'como mínimo {min}',
    'supérieur à {value}': 'mayor que {value}',
    'inférieur à {value}': 'menor que {value}',
    'de {min} à {max} éléments': 'de {min} a {max} elementos',
    '{count} élément au plus': 'como máximo {count} elemento',
    '{count} éléments au plus': 'como máximo {count} elementos',
    '{count} élément au moins': 'como mínimo {count} elemento',
    '{count} éléments au moins': 'como mínimo {count} elementos',
    'par défaut : {value}': 'por defecto: {value}',
  },
})
