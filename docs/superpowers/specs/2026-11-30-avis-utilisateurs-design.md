# Avis des utilisateurs

Date : 2026-11-30. Statut : approuvée le 1er décembre 2026. Plan d'implémentation : `docs/superpowers/plans/2026-12-01-avis-utilisateurs.md`.

## Intention

Pengou n'a aujourd'hui aucun moyen de savoir ce que ses hôtes pensent de lui. L'exploitant veut recueillir une note et un commentaire, surtout depuis l'accueil connecté (`apps/web/src/screens/Home.tsx`), pour les lire lui-même. Il ne s'agit ni d'afficher des témoignages sur pengou.fr, ni de piloter un indicateur de satisfaction : les avis servent à comprendre et à corriger.

La demande ne doit pas tomber sur quelqu'un qui découvre l'application. Elle n'apparaît qu'une fois que l'hôte a réellement utilisé Pengou, et elle doit se laisser écarter sans insister. Pour les hôtes qui ne reviennent pas sur l'accueil, un e-mail unique, le lendemain matin, leur propose de noter Pengou d'un clic.

Ce chantier est le premier de trois. Il absorbe la langue de l'utilisateur enregistrée en base (avec son fuseau horaire), dont l'e-mail du lendemain a besoin. Le troisième, les e-mails après l'inscription, réutilisera la langue, le fuseau, la désinscription et l'en-tête de désinscription posés ici. Un compte exploitant viendra plus tard ; ce document s'en passe volontairement (voir « Approches »).

## Objectifs, non-objectifs, anti-objectifs

Objectifs : un hôte qui a terminé deux vraies parties se voit proposer, sur l'accueil, de noter Pengou de 1 à 5 et d'ajouter un commentaire facultatif. S'il ne répond ni ne refuse dans la journée, il reçoit le lendemain matin, dans sa langue et vers 9 h à son heure, un e-mail avec cinq étoiles cliquables. Chaque avis est enregistré en base et envoyé immédiatement par e-mail à l'exploitant, qui peut aussi tout extraire en CSV depuis le serveur. Un lien permanent permet de donner un avis à tout moment.

Non-objectifs : pas d'écran d'administration, pas de compte exploitant, pas de publication des avis, pas de récapitulatif périodique, pas de suivi statistique dans l'application, pas de relance au-delà d'un e-mail par compte. Les e-mails existants (vérification, réinitialisation, mot de passe changé, invitation) gardent leur choix de langue actuel ; les faire passer à la langue enregistrée est hors de ce chantier.

Anti-objectifs, c'est-à-dire ce qui ferait échouer le chantier même s'il fonctionne : une demande qui s'affiche pendant une partie ou sur un écran projeté devant la salle ; une demande qui revient sans cesse après un refus ; un e-mail envoyé deux fois, la nuit, dans la mauvaise langue ou sans moyen de ne plus en recevoir ; une note enregistrée par l'antivirus d'une messagerie qui suit les liens ; un comptage qui sollicite les comptes de démonstration ou des hôtes qui n'ont jamais animé devant de vrais joueurs ; un avis perdu parce que l'envoi de l'e-mail à l'exploitant a échoué.

## Scénario

### Parties qui comptent

Une partie compte quand elle remplit trois conditions : l'utilisateur en est l'hôte (`game_session.host_id`), elle est terminée (`status = 'ended'`, posé seulement après le podium ; les parties `abandoned` ne comptent pas) et elle a eu au moins un joueur (une ligne dans `session_player`). Le comptage porte sur tous les espaces de travail de l'utilisateur. La « deuxième partie » est celle qui, par `ended_at`, porte le compte à deux.

### Sur l'accueil

Dès la deuxième partie qui compte, l'accueil affiche un encart, mais seulement quand la dernière partie terminée de l'hôte (la plus récente `ended_at`, tous espaces confondus) remonte à plus d'une heure. Le retour à l'accueil juste après un podium, souvent encore projeté devant la salle, ne montre donc jamais l'encart ; l'hôte le voit à une visite ultérieure, en préparant un quiz par exemple. Il n'apparaît jamais dans les écrans de partie (`HostLive`, `BigScreen`, `Podium`, écrans joueur).

```
┌──────────────────────────────────────────────────────────┐
│ Deux parties déjà ! Pengou vous plaît ?                  │
│ ☆ ☆ ☆ ☆ ☆                                                │
│ [ Un commentaire (facultatif)                     ]      │
│                               Plus tard   [ Envoyer ]    │
└──────────────────────────────────────────────────────────┘
```

Le libellé ci-dessus est indicatif. La note est obligatoire pour envoyer, le commentaire est facultatif.

« Plus tard » et la croix de fermeture ont le même effet : la demande est masquée pendant 14 jours et le nombre de refus augmente de un. Au deuxième refus, Pengou ne propose plus l'encart de lui-même. Après un avis envoyé, quelle que soit sa voie (encart, lien permanent ou e-mail), plus de demande automatique non plus.

Un lien « Donner mon avis », discret mais toujours présent sur l'accueil, ouvre le même formulaire, que l'encart ait été refusé, envoyé ou jamais affiché. Un utilisateur peut donc laisser plusieurs avis au fil du temps ; chacun est conservé séparément.

Les comptes de démonstration (`user.is_anonymous`) ne voient ni l'encart ni le lien, ne reçoivent pas l'e-mail, et le serveur refuse leurs envois.

L'état de la demande (refus, masquage) vit en base, pour qu'elle ne réapparaisse pas sur un autre appareil.

### E-mail du lendemain matin

L'e-mail part une seule fois par compte, quand toutes ces conditions sont réunies : le compte a ses deux parties ; la deuxième s'est terminée la veille, dans le fuseau de l'utilisateur ; depuis cette deuxième partie, l'utilisateur n'a ni donné d'avis ni cliqué sur « Plus tard » ou la croix (un refus sur l'accueil compte comme une réponse) ; il ne s'est pas désinscrit des messages de Pengou ; son adresse est vérifiée (`email_verified`), pour ne pas abîmer la réputation d'envoi ; le compte n'est pas anonyme ; `MAIL_TRANSPORT` est configuré.

Il part entre 9 h et midi à l'heure locale de l'utilisateur. La tâche horaire existante du serveur (`apps/server/src/index.ts`, `hourlyPurge`) le déclenche ; la fenêtre de trois heures absorbe un redémarrage ou un tick manqué. Passé midi le lendemain, l'occasion est perdue et l'e-mail ne part pas : on ne relance pas un hôte trois jours plus tard. Il en va de même pour les comptes qui avaient déjà leurs deux parties avant la mise en production : ils voient l'encart sur l'accueil, mais ne reçoivent pas l'e-mail, et aucun envoi de rattrapage n'est prévu (choix de l'exploitant).

L'e-mail est dans la langue enregistrée de l'utilisateur. Il présente cinq étoiles, chacune un lien vers une page de l'application, plus un lien de désinscription en pied.

```
Objet : Deux parties sur Pengou, qu'en avez-vous pensé ?

Bonjour Camille,
Vous avez animé deux parties avec Pengou. Votre avis nous aide à l'améliorer.
Quelle note lui donnez-vous ?

   ★1   ★2   ★3   ★4   ★5

Ne plus recevoir ces messages
```

Un clic sur une étoile ouvre la page `/avis/:jeton?note=N&lang=xx`, sans connexion. La page montre la note choisie déjà sélectionnée (modifiable), un champ de commentaire facultatif et un bouton « Envoyer ». La note n'est enregistrée qu'à ce clic : le simple chargement de la page, ou son exécution par un robot d'analyse de liens, n'enregistre rien. Ce second clic est le prix de la protection contre les antivirus de messagerie (décision du rédacteur, voir « Décisions du rédacteur »). Après l'envoi, un remerciement remplace le formulaire. Un jeton déjà utilisé ou expiré affiche un message clair et, pour un jeton expiré, un lien vers l'accueil pour donner son avis connecté.

## Approches

Deux façons de compter les parties ont été envisagées. La première, retenue, calcule l'éligibilité à la demande, à partir de `game_session` et `session_player`, au chargement de l'accueil et lors de la tâche horaire. Les comptes existants sont éligibles tout de suite. La seconde entretenait un compteur sur l'utilisateur, incrémenté à la fin de chaque partie : elle touche au moteur de partie, demande un rattrapage par migration et peut diverger de la réalité. Écartée.

Pour la notification à l'exploitant, un e-mail immédiat à chaque avis est retenu ; un récapitulatif quotidien reste une évolution possible si le volume grimpe.

Pour le destinataire de cette notification, un compte exploitant marqué en base (indicateur posé par une commande serveur, ou plugin `admin` de Better Auth) a été envisagé. L'exploitant a choisi une adresse en configuration pour l'instant ; le compte exploitant sera conçu à part.

Pour répondre depuis l'e-mail du lendemain, deux voies ont été envisagées : un bouton qui ouvre l'accueil, connexion requise, ou cinq étoiles cliquables portant un jeton, sans connexion. L'exploitant a choisi les étoiles : tout l'intérêt de l'e-mail est d'atteindre ceux qui ne reviennent pas sur l'accueil, souvent depuis un téléphone sans session ouverte.

## Conception

### Langue et fuseau de l'utilisateur

Deux colonnes sur `user` (`packages/db/src/auth-schema.ts`, déclarées en `additionalFields` de Better Auth comme `signupSource`) : `lang` (`fr`, `en` ou `es`, nullable) et `time_zone` (identifiant IANA comme `Europe/Paris`, nullable).

À l'inscription, le navigateur transmet la langue affichée et le fuseau donné par `Intl.DateTimeFormat().resolvedOptions().timeZone`. Ensuite, une fois connecté, le client envoie les deux valeurs au serveur au chargement de l'application quand elles diffèrent de celles que le serveur connaît, et à chaque changement de langue (`setLang` dans `apps/web/src/i18n/lang.ts`). Le serveur valide la langue avec `isLang` et le fuseau en vérifiant qu'`Intl` l'accepte ; une valeur invalide est ignorée sans erreur.

Pour les comptes existants, les colonnes restent nulles jusqu'à leur prochaine visite connectée. Un envoi à un compte sans valeur utilise le français et `Europe/Paris`.

### Données des avis

Tables hors RLS et sans droit pour `app_role`, sur le modèle de `demo_daily` et `oauth_workspace_choice`, lues et écrites par la connexion privilégiée seulement. Un avis appartient à un utilisateur, pas à un espace, et le comptage traverse les espaces : la connexion restreinte, cloisonnée par `app.tenant_id`, ne le peut pas. Toutes les requêtes sont filtrées par l'identifiant de l'utilisateur concerné.

`feedback` : identifiant, utilisateur (clé étrangère vers `user`, suppression en cascade), note (entier de 1 à 5, contrainte en base), commentaire (texte nullable, 2 000 caractères au plus), langue de l'interface au moment de l'envoi, origine (`prompt` pour l'encart, `link` pour le lien permanent, `email` pour l'e-mail du lendemain), date de création.

`feedback_prompt` : utilisateur (clé primaire, clé étrangère vers `user`, suppression en cascade), nombre de refus, date jusqu'à laquelle l'encart est masqué, date du dernier refus, date d'envoi de l'e-mail du lendemain. Une ligne n'existe qu'à la première interaction (refus ou envoi de l'e-mail). Qu'un avis ait été donné se lit directement dans `feedback`.

`feedback_email_token` : empreinte SHA-256 du jeton (clé primaire ; le jeton en clair n'est jamais stocké), utilisateur (clé étrangère, suppression en cascade), date d'expiration (envoi + 30 jours), date d'utilisation (nullable). Le jeton est une valeur aléatoire de 32 octets, la même pour les cinq étoiles.

Désinscription : une colonne `user.emails_opt_out_at` (horodatage nullable). Elle couvre tous les messages que Pengou envoie de sa propre initiative, c'est-à-dire, dans ce chantier, l'e-mail du lendemain, et demain les e-mails après l'inscription. Les e-mails transactionnels (vérification, réinitialisation, invitation) n'en tiennent pas compte.

La suppression en cascade suit la suppression d'un compte : un avis n'est pas conservé une fois son auteur parti.

### Serveur : routes connectées

Réservées à la session web (ni clé d'API ni jeton OAuth), déclarées à `null` dans `apps/server/src/testing/route-inventory.fixture.ts`, hors du contrat OpenAPI public, sans changement d'`API_VERSION`. `requireUser` refuse déjà les comptes invités tant qu'une route ne pose pas `guestAllowed`.

`GET /api/feedback/status` renvoie `{ prompt: boolean }`, vrai quand l'utilisateur n'est pas anonyme, compte au moins deux parties, a terminé sa dernière partie il y a plus d'une heure, n'a aucun avis dans `feedback`, a moins de deux refus et n'est pas dans une période de masquage.

`POST /api/feedback/dismiss` enregistre un refus : refus + 1, masquage jusqu'à maintenant + 14 jours, date du dernier refus.

`POST /api/feedback` reçoit `{ rating, comment?, lang, source }`, valide (note entière de 1 à 5 ; commentaire réduit aux espaces de bord, limité à 2 000 caractères, chaîne vide traitée comme absente ; langue parmi `LANGS` ; origine parmi `prompt` et `link`), enregistre l'avis, répond, puis notifie l'exploitant sans attendre l'envoi.

Une route de mise à jour de la langue et du fuseau, par exemple `PATCH /api/me/preferences`, sur le même régime.

Limite : cinq avis par utilisateur et par 24 heures au plus, toutes voies confondues, au-delà une erreur 429 traduite. Les messages d'erreur passent par le catalogue serveur existant (`apps/server/src/i18n`).

### Serveur : routes publiques de l'e-mail

`GET /api/feedback/email/:jeton` renvoie l'état du jeton (`valid`, `used` ou `expired`) et rien d'autre, pour que la page affiche le bon contenu. Il ne modifie rien.

`POST /api/feedback/email/:jeton` reçoit `{ rating, comment? }`, mêmes validations, et dans une seule transaction marque le jeton utilisé (seulement s'il ne l'était pas et n'a pas expiré) puis enregistre l'avis avec l'origine `email` et la langue enregistrée de l'utilisateur. Un jeton inconnu, expiré ou déjà utilisé donne une erreur sans détail sur le compte. La notification à l'exploitant part comme pour les autres avis.

La désinscription suit le RFC 8058. L'e-mail porte les en-têtes `List-Unsubscribe` (l'adresse HTTPS de désinscription) et `List-Unsubscribe-Post: List-Unsubscribe=One-Click`. `POST /api/emails/unsubscribe?token=…` pose `emails_opt_out_at`, idempotent, sans page. Le lien visible du pied d'e-mail mène à une page de l'application qui demande une confirmation par bouton, lequel appelle la même route. Le jeton de désinscription est un HMAC de l'identifiant de l'utilisateur avec une clé dérivée du secret d'authentification existant ; il n'expire pas, ce qui permet de se désinscrire depuis un vieil e-mail.

Ces routes publiques sont déclarées à `null` dans l'inventaire et limitées en débit par adresse IP. Elles ne révèlent jamais l'adresse e-mail ni le nom du compte.

`OutgoingMail` (`packages/mail/src/mailer.ts`) n'accepte pas d'en-têtes aujourd'hui : il gagne un champ facultatif d'en-têtes, transmis par les deux transports (SMTP et Brevo).

### Tâche du matin

Ajoutée à la tâche horaire existante. Elle sélectionne les comptes éligibles (voir « E-mail du lendemain matin »), avec l'heure locale calculée à partir de `time_zone`. Pour chacun, elle réserve l'envoi en posant la date d'envoi de l'e-mail dans `feedback_prompt` par une écriture conditionnelle (seulement si elle était vide), crée le jeton, puis envoie. Ainsi, deux instances (mode Redis) ou deux ticks rapprochés n'envoient jamais deux fois. Un envoi échoué n'est pas retenté : un e-mail manqué vaut mieux qu'un doublon, et le lien permanent reste disponible. Erreurs journalisées, jamais propagées, comme les autres tâches.

### E-mails

Deux nouveaux gabarits dans `packages/mail/src/templates`, sur la mise en page existante.

La demande d'avis du lendemain, en français, anglais et espagnol, choisie par `user.lang`. Les cinq étoiles sont des liens en HTML et des lignes d'adresses dans la version texte. Le `kind` journalisé est `feedback-request`.

La notification à l'exploitant, en français seulement. Objet du type « Nouvel avis Pengou : 4/5 ». Corps : note, commentaire (échappé), langue, origine, date, nom et adresse e-mail du compte pour pouvoir recontacter l'auteur. Pas de `Reply-To` vers l'utilisateur. Le `kind` journalisé est `feedback`. Elle part vers `FEEDBACK_EMAIL`, nouvelle variable facultative validée comme adresse au démarrage et ajoutée à `docker-compose.prod.yml`, qui liste chaque variable explicitement. Sans elle, ou sans `MAIL_TRANSPORT`, l'avis est seulement enregistré.

### Extraction CSV

Script `apps/server/src/feedback-report.ts`, commande `avis:rapport`, construit comme `demo-report.ts` : lecture seule sur la connexion privilégiée, CSV sur la sortie standard, du plus récent au plus ancien. Colonnes : date, note, commentaire, langue, origine, nom, e-mail. Réutilise `apps/server/src/csv.ts` pour l'échappement et la neutralisation des formules.

### Interface

Sur l'accueil, l'encart est placé au-dessus de la liste des quiz et se charge après elle, sans décaler la page brutalement. Le lien « Donner mon avis » ouvre le même formulaire dans une boîte de dialogue. Les étoiles sont un groupe de boutons radio accessible au clavier, avec un libellé par valeur (« 1 sur 5 », etc.). Après l'envoi, un remerciement bref remplace le formulaire.

Deux pages publiques, hors connexion et sans en-tête d'application connectée : `/avis/:jeton` (formulaire de l'e-mail) et la confirmation de désinscription. Leur langue vient du paramètre `lang` des liens, que `detect()` sait déjà consommer.

Textes en français, anglais et espagnol dans le catalogue web, avec les tests i18n habituels.

### Documentation

`docs/devops.md` : la variable `FEEDBACK_EMAIL`, la commande `avis:rapport`, l'e-mail du lendemain et ses conditions. La politique de confidentialité, publiée sur le site vitrine (dépôt séparé), doit mentionner ces nouveaux traitements : note et commentaire rattachés au compte, langue et fuseau horaire, e-mail de demande d'avis et moyen de s'y opposer. C'est une tâche de suivi hors de ce dépôt, à faire avant la mise en production.

## Décisions du rédacteur

Ces points n'ont pas été tranchés explicitement par l'exploitant ; ils sont proposés et peuvent être revus.

Un avis envoyé par le lien permanent arrête aussi les demandes automatiques. L'e-mail ne part qu'une fois par compte, entre 9 h et midi à l'heure locale, seulement à une adresse vérifiée, et il est perdu plutôt que décalé ou doublé. La page des étoiles demande un clic sur « Envoyer » plutôt que d'enregistrer la note à l'ouverture, pour ne pas compter les visites des robots d'analyse de liens. Le jeton dure 30 jours et sert une seule fois. La désinscription couvre tous les messages non transactionnels, pas seulement les demandes d'avis. Les comptes sans langue ni fuseau enregistrés reçoivent l'e-mail en français, à l'heure de Paris.

## Ce qui reste au choix du constructeur

Le texte exact de l'encart, de l'e-mail et des remerciements ; la place précise du lien permanent sur l'accueil ; la forme des requêtes de comptage et d'éligibilité ; le découpage entre `packages/db` et `apps/server` ; la façon de transmettre langue et fuseau à l'inscription (champ additionnel de Better Auth ou appel séparé juste après) ; le nom des fichiers de gabarit ; la dérivation exacte de la clé HMAC.
