import { defineCatalog } from './define'

/**
 * Zone « accès » : écran « Accès API et IA » (clés API, assistant IA, applications connectées),
 * consentement OAuth et reprise après connexion. Les six premières clés sont les libellés des
 * permissions de `@splootlabs/shared/access` (`SCOPE_LABELS`), affichés par `t(SCOPE_LABELS[scope])`.
 *
 * Un nom choisi par un tiers (application, clé) est isolé dans un élément `bdi` : la phrase est alors
 * coupée autour de lui, d'où les clés qui commencent ou finissent par un guillemet. Les exemples de
 * demandes gardent leurs espaces insécables (`\u00a0`), comme le texte français affiché.
 */
export const access = defineCatalog({
  en: {
    // Permissions
    'Lire vos quiz et leurs questions': 'Read your quizzes and their questions',
    'Créer, modifier et supprimer des quiz': 'Create, edit and delete quizzes',
    'Consulter la bibliothèque de questions': 'Browse the question library',
    'Envoyer des images': 'Upload images',
    'Lire les rapports de partie': 'Read game reports',
    'Gérer les membres et les invitations': 'Manage members and invitations',
    '{label} (sensible)': '{label} (sensitive)',
    'Pour illustrer vos questions, 2 Mo au plus par image.': 'To illustrate your questions, 2 MB at most per image.',
    'Scores, réponses et pseudos des joueurs.': "Players' scores, answers and nicknames.",
    'Inviter et retirer des membres, changer leur rôle. À réserver à un outil de confiance.':
      'Invite and remove members, change their role. Only for a tool you trust.',

    // Écran « Accès API et IA » : en-tête et état de l'instance
    'Accès API et IA': 'API and AI access',
    'Espace :': 'Workspace:',
    "Le serveur n'a pas pu être joint. Vos accès ne sont pas modifiés.":
      "The server couldn't be reached. Your access settings haven't changed.",
    'Deux façons de laisser un outil préparer vos quiz et lire vos rapports dans cet espace : un assistant IA à qui vous parlez, ou une clé pour vos propres scripts.':
      'Two ways to let a tool prepare your quizzes and read your reports in this workspace: an AI assistant you talk to, or a key for your own scripts.',
    'Laissez un assistant IA préparer vos quiz et lire vos rapports dans cet espace.':
      'Let an AI assistant prepare your quizzes and read your reports in this workspace.',
    'Laissez vos propres scripts préparer vos quiz et lire vos rapports dans cet espace.':
      'Let your own scripts prepare your quizzes and read your reports in this workspace.',
    "L'accès par assistant IA et par clé API n'est pas activé sur cette instance. Son administrateur peut l'activer dans la configuration du serveur.":
      'Access by AI assistant and by API key is not enabled on this instance. Its administrator can enable it in the server configuration.',

    // Volet « assistant IA » : adresse du connecteur et étapes par assistant
    'Connecter un assistant IA': 'Connect an AI assistant',
    "Votre assistant crée et modifie vos quiz, pioche dans la bibliothèque et lit vos rapports de partie, à votre demande. Il n'agit que dans l'espace que vous choisissez en l'autorisant, avec les permissions que vous lui accordez.":
      'Your assistant creates and edits your quizzes, picks questions from the library and reads your game reports, at your request. It only acts in the workspace you choose when you authorize it, with the permissions you grant it.',
    'Adresse du connecteur': 'Connector address',
    "Copier l'adresse": 'Copy the address',
    'Adresse copiée': 'Address copied',
    "Copie impossible, sélectionnez et copiez l'adresse manuellement.":
      "Couldn't copy. Select and copy the address manually.",
    "Cette adresse est locale : seul un assistant installé sur cet ordinateur peut s'y connecter.":
      'This address is local: only an assistant installed on this computer can connect to it.',
    "Comment l'ajouter": 'How to add it',
    'Autre assistant': 'Other assistant',
    'Dans un terminal, lancez cette commande :': 'In a terminal, run this command:',
    'Copier la commande': 'Copy the command',
    'Commande copiée': 'Command copied',
    'Copie impossible, sélectionnez et copiez la commande manuellement.':
      "Couldn't copy. Select and copy the command manually.",
    'Dans Claude Code, tapez': 'In Claude Code, type',
    ', choisissez': ', choose',
    ", puis lancez l'authentification.": ', then start authentication.',
    'Dans les paramètres de Claude, ouvrez « Connecteurs » et ajoutez un connecteur personnalisé.':
      'In Claude\'s settings, open "Connectors" and add a custom connector.',
    "Nommez-le Pengou et collez l'adresse ci-dessus. Aucun identifiant n'est à saisir.":
      'Name it Pengou and paste the address above. There are no credentials to enter.',
    'Dans les réglages de votre assistant, cherchez les connecteurs ou les serveurs MCP, et ajoutez un serveur distant.':
      "In your assistant's settings, look for connectors or MCP servers, and add a remote server.",
    "Collez l'adresse ci-dessus. Aucun identifiant n'est à saisir.":
      'Paste the address above. There are no credentials to enter.',
    "Pengou s'ouvre dans votre navigateur : connectez-vous, puis choisissez les permissions à accorder, et l'espace de travail si vous en avez plusieurs.":
      'Pengou opens in your browser: sign in, then choose the permissions to grant, and the workspace if you have several.',
    "Si l'ajout échoue avant même cette étape, votre assistant a peut-être besoin d'enregistrer lui-même son application : l'administrateur de l'instance peut l'autoriser (enregistrement dynamique des clients).":
      'If adding it fails even before this step, your assistant may need to register its app itself: the instance administrator can allow this (dynamic client registration).',
    'Exemples de demandes': 'Example requests',
    '«\u00a0Crée un quiz de dix questions sur le système solaire pour des élèves de CM2.\u00a0»':
      '"Create a ten-question quiz about the solar system for fifth graders."',
    "«\u00a0Ajoute au quiz Culture générale cinq questions d'histoire tirées de la bibliothèque.\u00a0»":
      '"Add five history questions from the library to the General knowledge quiz."',
    '«\u00a0Quelles questions ont posé le plus de difficultés lors de ma dernière partie\u00a0?\u00a0»':
      '"Which questions were the hardest in my last game?"',

    // Applications connectées
    'Applications connectées': 'Connected apps',
    'Chargement des applications…': 'Loading apps…',
    'Aucune application connectée à cet espace. Une fois votre accord donné, votre assistant apparaîtra ici, et vous pourrez lui retirer son accès à tout moment.':
      'No app is connected to this workspace. Once you have given your consent, your assistant will appear here, and you can remove its access at any time.',
    '« ': '"',
    ' »': '"',
    "Révoquer l'application « {name} »": 'Revoke the app "{name}"',
    'Autorisée le {date}': 'Authorized on {date}',
    'Révoquer cette application ?': 'Revoke this app?',
    "L'application « {name} » perdra immédiatement son accès à cet espace. Cette action est définitive.":
      'The app "{name}" will immediately lose its access to this workspace. This action is permanent.',
    'Révocation…': 'Revoking…',

    // Volet « clés API » : liste
    'Clés API': 'API keys',
    "Pour vos scripts et vos outils d'automatisation. Une clé agit en votre nom dans cet espace, avec les seules permissions que vous cochez.":
      'For your scripts and automation tools. A key acts on your behalf in this workspace, with only the permissions you check.',
    "Lire la documentation de l'API": 'Read the API documentation',
    'Vos clés': 'Your keys',
    'Créer une clé': 'Create a key',
    'Confirmez votre adresse e-mail pour créer une clé API.': 'Confirm your email address to create an API key.',
    'Vous avez {max} clés actives dans cet espace, le maximum. Révoquez-en une pour en créer une autre.':
      'You have {max} active keys in this workspace, the maximum. Revoke one to create another.',
    'Chargement des clés…': 'Loading keys…',
    "Aucune clé API pour le moment. Créez-en une pour appeler l'API depuis un script.":
      'No API keys yet. Create one to call the API from a script.',
    'Révoquer la clé {name}': 'Revoke the key {name}',
    'Créée le {date}': 'Created on {date}',
    'Expire le {date}': 'Expires on {date}',
    "Expire aujourd'hui": 'Expires today',
    'Expire demain': 'Expires tomorrow',
    'Expire dans {n} jours': 'Expires in {n} days',
    'Dernière utilisation le {date}': 'Last used on {date}',
    'Jamais utilisée': 'Never used',
    'Révoquer cette clé ?': 'Revoke this key?',
    'La clé « {name} » cessera immédiatement de fonctionner. Cette action est définitive.':
      'The key "{name}" will stop working immediately. This action is permanent.',

    // Clé créée : secret affiché une seule fois
    'Clé « ': 'Key "',
    ' » créée': '" created',
    'Cette clé ne sera plus affichée. Copiez-la maintenant.': 'This key will not be shown again. Copy it now.',
    'Copier la clé': 'Copy the key',
    'Clé copiée': 'Key copied',
    'Copie impossible, sélectionnez et copiez la clé manuellement.': "Couldn't copy. Select and copy the key manually.",
    'Premier essai': 'First test',
    "Placez la clé dans la variable d'environnement": 'Put the key in the',
    "de votre terminal, puis lancez cette commande. Elle affiche votre compte, l'espace de la clé et ses permissions.":
      "environment variable of your terminal, then run this command. It shows your account, the key's workspace and its permissions.",
    "Copier la commande d'essai": 'Copy the test command',
    'La suite est dans la': 'The next steps are in the',
    "documentation de l'API (nouvel onglet)": 'API documentation (new tab)',
    "J'ai copié la clé": "I've copied the key",

    // Formulaire de création d'une clé
    'Nouvelle clé': 'New key',
    'Nom de la clé': 'Key name',
    'Ex. Script de rapports': 'E.g. Reports script',
    'Donnez un nom à la clé.': 'Give the key a name.',
    Permissions: 'Permissions',
    'Sélection rapide': 'Quick selection',
    'Lecture seule': 'Read-only',
    'Création de quiz': 'Quiz creation',
    'Cochez au moins une permission.': 'Check at least one permission.',
    'Durée de validité': 'Validity period',
    '30 jours': '30 days',
    '90 jours': '90 days',
    '1 an': '1 year',
    'La clé expirera le {date}.': 'The key will expire on {date}.',
    'Créer la clé': 'Create the key',

    // Consentement OAuth
    ' » souhaite accéder à votre espace Pengou': '" wants to access your Pengou workspace',
    'Application identifiée par {host}': 'App identified by {host}',
    'Retour vers {host}': 'Returns to {host}',
    'Retour vers une application installée sur votre appareil (schéma « ':
      'Returns to an app installed on your device (scheme "',
    ' »)': '")',
    'Autoriser une application': 'Authorize an app',
    "Cette demande d'autorisation a expiré. Relancez la connexion depuis votre assistant.":
      'This authorization request has expired. Start the connection again from your assistant.',
    'Chargement de la demande…': 'Loading the request…',
    'Confirmez votre adresse e-mail pour autoriser une application.': 'Confirm your email address to authorize an app.',
    "Renvoyer l'e-mail de confirmation": 'Resend the confirmation email',
    "Aucun de vos espaces ne permet d'accorder les permissions demandées.":
      'None of your workspaces allows you to grant the requested permissions.',
    'Espace de travail': 'Workspace',
    "Cet espace ne permet pas d'accorder les permissions demandées.":
      'This workspace does not allow you to grant the requested permissions.',
    'Cette application pourra :': 'This app will be able to:',
    'Vous pourrez retirer cet accès à tout moment dans « Accès API et IA ».':
      'You can remove this access at any time in "API and AI access".',
    Autoriser: 'Authorize',
    Refuser: 'Deny',
  },
  es: {
    // Permissions
    'Lire vos quiz et leurs questions': 'Leer tus quiz y sus preguntas',
    'Créer, modifier et supprimer des quiz': 'Crear, editar y eliminar quiz',
    'Consulter la bibliothèque de questions': 'Consultar la biblioteca de preguntas',
    'Envoyer des images': 'Subir imágenes',
    'Lire les rapports de partie': 'Leer los informes de partida',
    'Gérer les membres et les invitations': 'Gestionar los miembros y las invitaciones',
    '{label} (sensible)': '{label} (sensible)',
    'Pour illustrer vos questions, 2 Mo au plus par image.':
      'Para ilustrar tus preguntas, 2 MB como máximo por imagen.',
    'Scores, réponses et pseudos des joueurs.': 'Puntuaciones, respuestas y apodos de los jugadores.',
    'Inviter et retirer des membres, changer leur rôle. À réserver à un outil de confiance.':
      'Invitar y quitar miembros, cambiar su rol. Resérvalo para una herramienta de confianza.',

    // Écran « Accès API et IA » : en-tête et état de l'instance
    'Accès API et IA': 'Acceso por API e IA',
    'Espace :': 'Espacio de trabajo:',
    "Le serveur n'a pas pu être joint. Vos accès ne sont pas modifiés.":
      'No se ha podido contactar con el servidor. Tus accesos no han cambiado.',
    'Deux façons de laisser un outil préparer vos quiz et lire vos rapports dans cet espace : un assistant IA à qui vous parlez, ou une clé pour vos propres scripts.':
      'Dos formas de dejar que una herramienta prepare tus quiz y lea tus informes en este espacio de trabajo: un asistente de IA con el que hablas o una clave para tus propios scripts.',
    'Laissez un assistant IA préparer vos quiz et lire vos rapports dans cet espace.':
      'Deja que un asistente de IA prepare tus quiz y lea tus informes en este espacio de trabajo.',
    'Laissez vos propres scripts préparer vos quiz et lire vos rapports dans cet espace.':
      'Deja que tus propios scripts preparen tus quiz y lean tus informes en este espacio de trabajo.',
    "L'accès par assistant IA et par clé API n'est pas activé sur cette instance. Son administrateur peut l'activer dans la configuration du serveur.":
      'El acceso por asistente de IA y por clave de API no está activado en esta instancia. Su administrador puede activarlo en la configuración del servidor.',

    // Volet « assistant IA » : adresse du connecteur et étapes par assistant
    'Connecter un assistant IA': 'Conectar un asistente de IA',
    "Votre assistant crée et modifie vos quiz, pioche dans la bibliothèque et lit vos rapports de partie, à votre demande. Il n'agit que dans l'espace que vous choisissez en l'autorisant, avec les permissions que vous lui accordez.":
      'Tu asistente crea y edita tus quiz, toma preguntas de la biblioteca y lee tus informes de partida, cuando se lo pides. Solo actúa en el espacio de trabajo que eliges al autorizarlo, con los permisos que le concedes.',
    'Adresse du connecteur': 'Dirección del conector',
    "Copier l'adresse": 'Copiar la dirección',
    'Adresse copiée': 'Dirección copiada',
    "Copie impossible, sélectionnez et copiez l'adresse manuellement.":
      'No se pudo copiar. Selecciona y copia la dirección manualmente.',
    "Cette adresse est locale : seul un assistant installé sur cet ordinateur peut s'y connecter.":
      'Esta dirección es local: solo un asistente instalado en este ordenador puede conectarse a ella.',
    "Comment l'ajouter": 'Cómo añadirlo',
    'Autre assistant': 'Otro asistente',
    'Dans un terminal, lancez cette commande :': 'En un terminal, ejecuta este comando:',
    'Copier la commande': 'Copiar el comando',
    'Commande copiée': 'Comando copiado',
    'Copie impossible, sélectionnez et copiez la commande manuellement.':
      'No se pudo copiar. Selecciona y copia el comando manualmente.',
    'Dans Claude Code, tapez': 'En Claude Code, escribe',
    ', choisissez': ', elige',
    ", puis lancez l'authentification.": ' y luego inicia la autenticación.',
    'Dans les paramètres de Claude, ouvrez « Connecteurs » et ajoutez un connecteur personnalisé.':
      'En la configuración de Claude, abre «Conectores» y añade un conector personalizado.',
    "Nommez-le Pengou et collez l'adresse ci-dessus. Aucun identifiant n'est à saisir.":
      'Ponle el nombre Pengou y pega la dirección de arriba. No hay que introducir ninguna credencial.',
    'Dans les réglages de votre assistant, cherchez les connecteurs ou les serveurs MCP, et ajoutez un serveur distant.':
      'En los ajustes de tu asistente, busca los conectores o los servidores MCP y añade un servidor remoto.',
    "Collez l'adresse ci-dessus. Aucun identifiant n'est à saisir.":
      'Pega la dirección de arriba. No hay que introducir ninguna credencial.',
    "Pengou s'ouvre dans votre navigateur : connectez-vous, puis choisissez les permissions à accorder, et l'espace de travail si vous en avez plusieurs.":
      'Pengou se abre en tu navegador: inicia sesión y luego elige los permisos que quieres conceder, y el espacio de trabajo si tienes varios.',
    "Si l'ajout échoue avant même cette étape, votre assistant a peut-être besoin d'enregistrer lui-même son application : l'administrateur de l'instance peut l'autoriser (enregistrement dynamique des clients).":
      'Si no se puede añadir, antes incluso de llegar a este paso, puede que tu asistente necesite registrar él mismo su aplicación: el administrador de la instancia puede permitirlo (registro dinámico de clientes).',
    'Exemples de demandes': 'Ejemplos de peticiones',
    '«\u00a0Crée un quiz de dix questions sur le système solaire pour des élèves de CM2.\u00a0»':
      '«Crea un quiz de diez preguntas sobre el sistema solar para alumnos de 5.º de primaria.»',
    "«\u00a0Ajoute au quiz Culture générale cinq questions d'histoire tirées de la bibliothèque.\u00a0»":
      '«Añade al quiz Cultura general cinco preguntas de historia sacadas de la biblioteca.»',
    '«\u00a0Quelles questions ont posé le plus de difficultés lors de ma dernière partie\u00a0?\u00a0»':
      '«¿Qué preguntas resultaron más difíciles en mi última partida?»',

    // Applications connectées
    'Applications connectées': 'Aplicaciones conectadas',
    'Chargement des applications…': 'Cargando las aplicaciones…',
    'Aucune application connectée à cet espace. Une fois votre accord donné, votre assistant apparaîtra ici, et vous pourrez lui retirer son accès à tout moment.':
      'No hay ninguna aplicación conectada a este espacio de trabajo. Cuando hayas dado tu consentimiento, tu asistente aparecerá aquí y podrás retirarle el acceso en cualquier momento.',
    '« ': '«',
    ' »': '»',
    "Révoquer l'application « {name} »": 'Revocar la aplicación «{name}»',
    'Autorisée le {date}': 'Autorizada el {date}',
    'Révoquer cette application ?': '¿Revocar esta aplicación?',
    "L'application « {name} » perdra immédiatement son accès à cet espace. Cette action est définitive.":
      'La aplicación «{name}» perderá inmediatamente su acceso a este espacio de trabajo. Esta acción es definitiva.',
    'Révocation…': 'Revocando…',

    // Volet « clés API » : liste
    'Clés API': 'Claves de API',
    "Pour vos scripts et vos outils d'automatisation. Une clé agit en votre nom dans cet espace, avec les seules permissions que vous cochez.":
      'Para tus scripts y tus herramientas de automatización. Una clave actúa en tu nombre en este espacio de trabajo, solo con los permisos que marcas.',
    "Lire la documentation de l'API": 'Leer la documentación de la API',
    'Vos clés': 'Tus claves',
    'Créer une clé': 'Crear una clave',
    'Confirmez votre adresse e-mail pour créer une clé API.':
      'Confirma tu correo electrónico para crear una clave de API.',
    'Vous avez {max} clés actives dans cet espace, le maximum. Révoquez-en une pour en créer une autre.':
      'Tienes {max} claves activas en este espacio de trabajo, el máximo. Revoca una para crear otra.',
    'Chargement des clés…': 'Cargando las claves…',
    "Aucune clé API pour le moment. Créez-en une pour appeler l'API depuis un script.":
      'Todavía no hay ninguna clave de API. Crea una para llamar a la API desde un script.',
    'Révoquer la clé {name}': 'Revocar la clave {name}',
    'Créée le {date}': 'Creada el {date}',
    'Expire le {date}': 'Caduca el {date}',
    "Expire aujourd'hui": 'Caduca hoy',
    'Expire demain': 'Caduca mañana',
    'Expire dans {n} jours': 'Caduca en {n} días',
    'Dernière utilisation le {date}': 'Último uso el {date}',
    'Jamais utilisée': 'Nunca utilizada',
    'Révoquer cette clé ?': '¿Revocar esta clave?',
    'La clé « {name} » cessera immédiatement de fonctionner. Cette action est définitive.':
      'La clave «{name}» dejará de funcionar inmediatamente. Esta acción es definitiva.',

    // Clé créée : secret affiché une seule fois
    'Clé « ': 'Clave «',
    ' » créée': '» creada',
    'Cette clé ne sera plus affichée. Copiez-la maintenant.': 'Esta clave no se volverá a mostrar. Cópiala ahora.',
    'Copier la clé': 'Copiar la clave',
    'Clé copiée': 'Clave copiada',
    'Copie impossible, sélectionnez et copiez la clé manuellement.':
      'No se pudo copiar. Selecciona y copia la clave manualmente.',
    'Premier essai': 'Primera prueba',
    "Placez la clé dans la variable d'environnement": 'Guarda la clave en la variable de entorno',
    "de votre terminal, puis lancez cette commande. Elle affiche votre compte, l'espace de la clé et ses permissions.":
      'de tu terminal y luego ejecuta este comando. Muestra tu cuenta, el espacio de trabajo de la clave y sus permisos.',
    "Copier la commande d'essai": 'Copiar el comando de prueba',
    'La suite est dans la': 'Los pasos siguientes están en la',
    "documentation de l'API (nouvel onglet)": 'documentación de la API (pestaña nueva)',
    "J'ai copié la clé": 'He copiado la clave',

    // Formulaire de création d'une clé
    'Nouvelle clé': 'Nueva clave',
    'Nom de la clé': 'Nombre de la clave',
    'Ex. Script de rapports': 'Ej. Script de informes',
    'Donnez un nom à la clé.': 'Ponle un nombre a la clave.',
    Permissions: 'Permisos',
    'Sélection rapide': 'Selección rápida',
    'Lecture seule': 'Solo lectura',
    'Création de quiz': 'Creación de quiz',
    'Cochez au moins une permission.': 'Marca al menos un permiso.',
    'Durée de validité': 'Periodo de validez',
    '30 jours': '30 días',
    '90 jours': '90 días',
    '1 an': '1 año',
    'La clé expirera le {date}.': 'La clave caducará el {date}.',
    'Créer la clé': 'Crear la clave',

    // Consentement OAuth
    ' » souhaite accéder à votre espace Pengou': '» quiere acceder a tu espacio de trabajo de Pengou',
    'Application identifiée par {host}': 'Aplicación identificada por {host}',
    'Retour vers {host}': 'Regreso a {host}',
    'Retour vers une application installée sur votre appareil (schéma « ':
      'Regreso a una aplicación instalada en tu dispositivo (esquema «',
    ' »)': '»)',
    'Autoriser une application': 'Autorizar una aplicación',
    "Cette demande d'autorisation a expiré. Relancez la connexion depuis votre assistant.":
      'Esta solicitud de autorización ha caducado. Vuelve a iniciar la conexión desde tu asistente.',
    'Chargement de la demande…': 'Cargando la solicitud…',
    'Confirmez votre adresse e-mail pour autoriser une application.':
      'Confirma tu correo electrónico para autorizar una aplicación.',
    "Renvoyer l'e-mail de confirmation": 'Reenviar el correo de confirmación',
    "Aucun de vos espaces ne permet d'accorder les permissions demandées.":
      'Ninguno de tus espacios de trabajo permite conceder los permisos solicitados.',
    'Espace de travail': 'Espacio de trabajo',
    "Cet espace ne permet pas d'accorder les permissions demandées.":
      'Este espacio de trabajo no permite conceder los permisos solicitados.',
    'Cette application pourra :': 'Esta aplicación podrá:',
    'Vous pourrez retirer cet accès à tout moment dans « Accès API et IA ».':
      'Podrás retirar este acceso en cualquier momento en «Acceso por API e IA».',
    Autoriser: 'Autorizar',
    Refuser: 'Rechazar',
  },
})
