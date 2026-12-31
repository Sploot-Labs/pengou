# DevOps : réglages du dépôt et auto-hébergement

Ce document consigne les réglages à appliquer par un humain sur GitHub. Ils ne peuvent pas être versionnés dans le dépôt. Les commandes `gh` supposent un dépôt `Sploot-Labs/pengou` (adapter `OWNER/REPO` si besoin) et une session authentifiée avec des droits d'administration.

```sh
export REPO=Sploot-Labs/pengou
```

## 1. Séquencement

Fusionner d'abord la branche `chore/upgrade-stack-node-lts`, qui fixe la version de Node LTS dans `.github/workflows/ci.yml`. À défaut, rebaser `chore/cicd-devops` dessus. Sans cela, un conflit sur `node-version` est probable.

## 2. Visibilité du dépôt

CodeQL, le secret scanning et la push protection sont gratuits sur un dépôt public. Si le dépôt est encore privé, décider de la visibilité en premier, car la suite en dépend.

```sh
gh repo edit $REPO --visibility public --accept-visibility-change-consequences
```

## 3. Protection de la branche main

Réglages à appliquer : check de statut `quality` exigé (nom exact du job dans `ci.yml`), au moins une revue approuvée avec revue des CODEOWNERS, résolution des conversations, branche à jour avant merge, push forcé interdit.

```sh
gh api -X PUT repos/$REPO/branches/main/protection --input - <<'EOF'
{
  "required_status_checks": { "strict": true, "contexts": ["quality"] },
  "enforce_admins": false,
  "required_pull_request_reviews": {
    "required_approving_review_count": 1,
    "require_code_owner_reviews": true,
    "dismiss_stale_reviews": true
  },
  "restrictions": null,
  "required_conversation_resolution": true,
  "allow_force_pushes": false,
  "allow_deletions": false
}
EOF
```

Optionnel : exiger aussi CodeQL en ajoutant `"Analyze (javascript-typescript)"` au tableau `contexts`. Ce check n'existe qu'une fois le workflow exécuté au moins une fois sur le dépôt.

Le workflow `release.yml` ne se déclenche que sur des tags. Son check ne peut donc pas être exigé sur une PR.

Avec un seul mainteneur, la revue obligatoire bloque ses propres PR. Soit ajouter un second relecteur, soit passer `required_approving_review_count` à 0 et garder les autres règles, soit utiliser le contournement administrateur (`enforce_admins` à `false`, comme ci-dessus).

## 4. CODEOWNERS

Dans `.github/CODEOWNERS`, remplacer le placeholder `@OWNER-A-DEFINIR` par le login GitHub réel du mainteneur ou par une équipe `@Sploot-Labs/<equipe>`. Tant que le placeholder reste, GitHub signale un owner invalide et la revue n'est pas assignée automatiquement. Cette modification se fait par une PR ordinaire, et il faut la fusionner avant d'activer l'exigence de revue des CODEOWNERS, sous peine de bloquer toute PR.

## 5. Déploiement de l'instance officielle

L'instance officielle est déployée depuis un dépôt d'exploitation séparé. Aucun environnement `production` ni secret de déploiement n'est nécessaire dans ce dépôt, et il ne contient plus de workflow de déploiement. Si un environnement `production` et ses secrets de déploiement ont été créés auparavant, les supprimer dans Settings, Environments, puis Settings, Secrets and variables, Actions.

## 6. Auto-hébergement

Le fichier `docker-compose.prod.yml` permet de faire tourner Pengou sur n'importe quel hôte Docker, à partir de l'image publiée sur GHCR par `release.yml`. Dans le répertoire qui contient ce fichier, créer un fichier `.env` non versionné contenant :

```sh
POSTGRES_PASSWORD=<mot de passe sans @ / :>
SESSION_SECRET=<openssl rand -base64 32>
BETTER_AUTH_SECRET=<openssl rand -base64 32>   # 32 caractères minimum
APP_DB_PASSWORD=<openssl rand -base64 24>       # mot de passe du rôle app_role
BETTER_AUTH_URL=https://pengou.example.com      # https obligatoire
TRUSTED_PROXIES=172.16.0.0/12                   # IP ou CIDR du reverse proxy vu depuis le conteneur
```

Avant le prochain déploiement : `APP_DB_PASSWORD` et `TRUSTED_PROXIES` sont désormais obligatoires. Le compose de production refuse de démarrer tant qu'elles ne figurent pas dans le `.env`.

Points d'attention :

`TRUSTED_PROXIES` liste les proxys dont le serveur croit l'en-tête `X-Forwarded-For` (IP, CIDR ou mots-clés `loopback`, `uniquelocal`). Il sert à retrouver l'IP réelle des clients pour les limites de débit. Derrière un reverse proxy installé sur l'hôte, qui joint l'app par `127.0.0.1:3000`, le conteneur ne voit pas `127.0.0.1` mais la passerelle du réseau Docker : relever son adresse avec `docker network inspect <réseau>` (champ `Gateway`), ou indiquer la plage `172.16.0.0/12` qui couvre les réseaux Docker par défaut. Avec une valeur fausse, tous les clients partagent la même IP pour les limites de débit, et le serveur le signale une fois dans ses journaux.

Le service app n'écoute que sur `127.0.0.1:3000`. Un reverse proxy TLS (Caddy, nginx ou Traefik) doit donc être installé devant, et c'est lui qui porte le nom de domaine de `BETTER_AUTH_URL`.

`POSTGRES_PASSWORD` est interpolé dans `DATABASE_URL`. Choisir un mot de passe sans caractères problématiques pour une URL (`@`, `/`, `:`), ou l'URL-encoder. Un mot de passe alphanumérique généré avec `openssl rand -hex 24` convient.

Le volume `db-data` fige le mot de passe de la base au premier démarrage. Changer `POSTGRES_PASSWORD` ensuite dans `.env` ne modifie pas la base existante : il faut soit changer le mot de passe dans PostgreSQL, soit supprimer le volume (perte de données).

Le volume `media-data` contient les images envoyées depuis l'éditeur (montées dans `/app/data/media`). Il est à sauvegarder avec la base, par exemple : `docker run --rm -v <projet>_media-data:/data -v "$PWD":/backup alpine tar czf /backup/media.tgz -C /data .`. Les fichiers orphelins (image remplacée, question ou quiz supprimé) ne sont pas nettoyés automatiquement et comptent dans le quota de `MEDIA_QUOTA_MB` (100 Mo par workspace par défaut, en mode multi-tenant).

Supprimer un compte (« Mon compte ») efface aussi, dans ce volume, le dossier d'images `<tenantId>` de chaque espace supprimé ou vidé avec lui. Si cet effacement échoue, le compte est supprimé quand même et le serveur journalise l'erreur `account.media-cleanup-failed` : le dossier est alors à supprimer à la main, et le `tenantId` du journal est la seule trace qui permet de le retrouver. En mode single, `DISABLE_SIGNUP=true` bloque la suppression du compte du dernier membre, car plus personne ne pourrait ouvrir l'instance.

`QUIZ_MAX_PER_WORKSPACE` (1000 par défaut) plafonne le nombre de quiz d'un espace de travail, archivés compris, quel que soit leur auteur et le chemin de création : éditeur, quiz d'exemple, bibliothèque, clé d'API ou MCP. Au-delà, la création répond 403 avec le code `workspace_quiz_limit` ; supprimer des quiz libère de la place, archiver non. `0` désactive le plafond. C'est un plafond souple : des créations simultanées peuvent le dépasser de quelques quiz. La partie de démonstration n'est pas concernée, son espace jetable ne reçoit qu'un quiz.

Tant que le paquet GHCR est privé, l'hôte doit s'authentifier (`docker login ghcr.io`) avec un jeton disposant du scope `read:packages` pour tirer l'image.

### Moteurs de recherche

Par défaut, une instance demande à ne pas être indexée : le serveur envoie `X-Robots-Tag: noindex` sur toutes ses réponses et `index.html` porte `<meta name="robots" content="noindex">`. Une instance publique qui veut apparaître dans les résultats met `ROBOTS_NOINDEX=false` : l'en-tête disparaît et la balise est retirée de la page servie.

`robots.txt` autorise volontairement l'exploration (`Allow: /`). Un moteur qui n'a pas le droit d'explorer une page ne lit jamais son en-tête noindex et peut la garder indéfiniment dans son index : interdire l'exploration avant la désindexation produit l'inverse de l'effet voulu.

Note de déploiement pour app.pengou.fr. La sortie de l'index se constate dans la Search Console (rapport « Pages » de la propriété de domaine pengou.fr, filtré sur app.pengou.fr : les URL passent dans « Exclue par la balise noindex »). Elle prend de quelques jours à quelques semaines ; l'outil « Suppressions », avec le préfixe `https://app.pengou.fr/`, masque les résultats tout de suite en attendant. Une fois qu'aucune URL de l'application n'est plus indexée, on peut fermer l'exploration avec `Disallow: /`, à deux conditions.

La première : le faire dans le reverse proxy de l'instance, pas dans `apps/web/public/robots.txt`, qui est livré à toutes les instances auto-hébergées. Avec Caddy, dans le bloc du site, avant `reverse_proxy` :

```
handle /robots.txt {
	header Content-Type "text/plain; charset=utf-8"
	respond <<TXT
		User-agent: *
		Disallow: /
		TXT 200
}
```

La seconde : s'assurer qu'aucune page publique ne fait de lien vers l'application. Tant que le site vitrine renvoie vers `/signup` et `/join`, un moteur qui ne peut plus lire le noindex peut réindexer ces adresses d'après les seuls liens (statut « Indexée malgré le blocage par robots.txt »). Dans ce cas, garder `Allow: /` et le noindex est le bon réglage durable : l'exploration d'une quinzaine de routes ne coûte rien, et les moteurs espacent d'eux-mêmes leurs visites sur des pages en noindex.

Seules les routes de l'application, listées dans `packages/shared/src/spa-routes.ts`, reçoivent la page de l'application. Un autre chemin répond 404 : avec la page comme corps s'il n'a pas d'extension (elle affiche « page introuvable »), avec un simple texte pour un fichier absent (`/sitemap.xml`, ancien bundle) ou sous `/.well-known/`. Une nouvelle route de `apps/web/src/routes.tsx` doit être ajoutée à cette liste, ce que vérifie un test.

### Provenance des inscriptions

Les liens du site vitrine vers `/signup` portent `?from=<slug-de-page>`. Le formulaire transmet cette valeur avec l'inscription et le serveur l'enregistre, normalisée, dans la colonne `user.signup_source` (null pour une inscription directe). Aucun cookie ni traceur n'est utilisé. Une valeur qui n'est pas un slug court (lettres minuscules, chiffres et tirets, 64 caractères au plus) est ignorée.

Pour obtenir le nombre d'inscriptions par semaine (semaines ISO, du lundi, en UTC) et par provenance, au format CSV :

```sh
docker compose exec app node apps/server/dist/signups-report.js > inscriptions.csv
```

En développement, après `pnpm build` : `pnpm --filter @splootlabs/server inscriptions:provenance`. La requête équivalente en SQL :

```sql
SELECT to_char(date_trunc('week', created_at), 'YYYY-MM-DD') AS semaine,
       coalesce(signup_source, '(aucune)') AS provenance,
       count(*) AS inscriptions
FROM "user"
GROUP BY 1, 2
ORDER BY 1 DESC, 3 DESC;
```

La provenance est rattachée au compte : c'est une donnée personnelle, à mentionner dans la politique de confidentialité de l'instance qui l'exploite.

### Démonstration sans compte

L'écran `/demo` laisse un visiteur lancer une vraie partie du quiz d'exemple sans s'inscrire. Le serveur crée pour lui un hôte invité : un compte sans adresse réelle, avec son espace et son quiz, qui ne peut rien faire d'autre qu'animer cette partie. La fonction est éteinte par défaut et demande `TENANCY_MODE=multi` ; le serveur refuse de démarrer avec `DEMO_ENABLED=true` en mode single.

Quatre variables la règlent : `DEMO_ENABLED` (`false` par défaut), `DEMO_MAX_PLAYERS` (30 joueurs par démonstration), `DEMO_MAX_CONCURRENT` (20 démonstrations vivantes en même temps sur l'instance) et `DEMO_PER_IP_PER_HOUR` (5 démonstrations lancées par adresse IP et par heure ; une IPv6 compte pour son préfixe /64). Le budget par IP suppose que `TRUSTED_PROXIES` est réglé : sans lui, tous les visiteurs partagent l'adresse du reverse proxy.

Une démonstration s'arrête au bout d'une heure, ou après la durée d'inactivité commune à toutes les parties. Un hôte invité est supprimé entre 24 et 25 heures après sa création, avec son espace, son quiz, sa partie, les pseudos et les réponses : la purge tourne au démarrage du serveur puis toutes les heures, et elle attend la fin de la partie qu'un invité anime encore. Elle tourne même quand la fonction est éteinte, pour faire le ménage après une désactivation.

Ce qui est conservé au-delà : un compteur quotidien sans donnée personnelle (jour, provenance, démonstrations lancées, parties démarrées avec au moins un joueur). Pendant la vie de l'invité, le serveur garde son compte sans adresse, sa session (avec l'adresse IP et le navigateur qui l'ont ouverte, comme pour tout compte), la version des conditions d'utilisation qu'il a acceptée et la provenance du lancement. Le budget par IP ne vit qu'en mémoire. À mentionner dans la politique de confidentialité et les conditions d'utilisation de l'instance qui active la fonction.

Pour lire le compteur, au format CSV :

```sh
docker compose exec app node apps/server/dist/demo-report.js > demonstrations.csv
```

En développement, après `pnpm build` : `pnpm --filter @splootlabs/server demos:rapport`. La requête équivalente en SQL :

```sql
SELECT day AS jour, source AS provenance, launched AS lancees, started AS demarrees
FROM demo_daily
ORDER BY day DESC, source;
```

Les avis des utilisateurs (note, commentaire, langue, origine, nom et e-mail de l'auteur) s'extraient de la même façon, en lecture seule :

```sh
docker compose exec app node apps/server/dist/feedback-report.js > avis.csv
```

En développement, après `pnpm build` : `pnpm -s --filter @splootlabs/server avis:rapport > avis.csv` (`-s` empêche pnpm d'écrire son bandeau en tête du CSV). Le fichier contient des données personnelles : ne le conservez pas plus que nécessaire.

Sur le site, le bouton « Essayer sans compte » pointe vers `/demo?from=<slug-de-page>`. La provenance d'un visiteur arrivé sans ce paramètre est comptée `direct`. Une inscription faite après une démonstration arrive avec la provenance `demo` et sort dans l'export des inscriptions.

Avant d'activer la fonction, jouez le scénario de charge `demo` (vingt parties de 30 joueurs, voir `docs/charge/README.md`).

### Accès par API et par MCP

Un hôte peut créer des clés API dans l'écran « Accès API et IA » de son espace et s'en servir pour appeler les routes de l'application depuis un script. Les routes ouvertes, les permissions et les erreurs sont décrites dans [`docs/api.md`](api.md). L'instance sert aussi sa référence, sans connexion : la page `/docs/api` de l'application et la description OpenAPI `GET /api/openapi.json`. Les adresses qui y figurent sont celles de `BETTER_AUTH_URL`. Avec `API_KEYS_ENABLED=false`, la description n'est plus servie (404) et la page le signale.

Deux variables règlent cette fonction. `API_KEYS_ENABLED` (`true` par défaut) l'active : à `false`, les routes de clés répondent 404, la section de gestion de l'écran « Accès API et IA » n'est plus proposée et toute clé est refusée par un 401. `API_RATE_LIMIT_PER_MINUTE` (120 par défaut) fixe le nombre de requêtes par minute et par clé. La limite générale par adresse IP (`RATE_LIMIT_MAX`) s'applique en plus ; derrière un reverse proxy, `TRUSTED_PROXIES` doit être réglé pour qu'elle voie l'adresse du client.

Une clé est stockée sous forme d'empreinte et n'apparaît en clair qu'à sa création. Les clés d'un utilisateur sont toutes révoquées quand il réinitialise ou change son mot de passe (y compris par `POST /api/auth/change-password`, qui fonctionne sans envoi d'e-mails).

Le même écran permet de connecter un assistant IA par MCP : l'assistant ajoute l'adresse `<instance>/mcp` comme connecteur, l'hôte s'authentifie dans Pengou et approuve des permissions. Le parcours, les outils et les limites sont décrits dans [`docs/mcp.md`](mcp.md). Côté exploitation, quatre points comptent.

Le reverse proxy doit transmettre `/mcp` et `/.well-known/` au serveur, comme le reste de l'application (les assistants découvrent le serveur d'autorisation par `/.well-known/`). Il ne doit pas mettre en tampon les réponses de `/mcp`, qui peuvent être des flux d'événements serveur (`text/event-stream`) : avec nginx, `proxy_buffering off` sur cette route. Il ne doit pas non plus ajouter son propre en-tête `Authorization: Bearer` (une authentification devant l'application, par exemple) : un en-tête Bearer passe avant le cookie de session, si bien que toutes les requêtes du navigateur échoueraient en 401.

`MCP_ENABLED` (`true` par défaut) active le serveur MCP et la connexion OAuth qui l'accompagne. Les clients OAuth sont identifiés par le document de métadonnées qu'ils publient, ce qui suffit à la plupart des assistants. N'importe qui peut publier un tel document et y choisir le nom affiché sur l'écran de consentement ; Pengou filtre ce nom, le borne à 80 caractères et montre à côté l'hôte de l'adresse du document. `OAUTH_DYNAMIC_CLIENT_REGISTRATION` (`false` par défaut) ouvre en plus l'enregistrement dynamique des clients : à `true`, n'importe qui peut enregistrer un client auprès de votre instance sans compte ni document, avec un nom tout aussi libre. Ne l'activez que pour un client qui l'exige. `API_RATE_LIMIT_PER_MINUTE` limite aussi `/mcp`, par utilisateur.

Le serveur doit pouvoir joindre en HTTPS sortant l'adresse du document de métadonnées de chaque client : il la lit à la première demande d'autorisation, puis la relit périodiquement (au plus une heure de cache). Un pare-feu qui bloque ces sorties empêche toute connexion d'assistant. Un client ainsi enregistré qui n'a ni autorisation ni jeton, et dont rien n'a montré d'activité depuis un jour (relecture de son document, affichage de l'écran de consentement), est purgé par la tâche horaire du serveur ; il est enregistré de nouveau à sa prochaine demande.

OAuth et MCP exigent HTTPS, sauf sur une adresse de bouclage. Quand `BETTER_AUTH_URL` est en HTTP ailleurs, le serveur démarre quand même, coupe OAuth et MCP et journalise au démarrage l'avertissement « BETTER_AUTH_URL est en HTTP hors adresse de bouclage : OAuth et MCP sont désactivés, les clés API restent utilisables. » Les clés API continuent de fonctionner.

### Envoi d'e-mails

Pengou envoie des e-mails transactionnels : réinitialisation du mot de passe et avis de modification une fois celle-ci faite, confirmation d'adresse à l'inscription et invitations à un espace de travail. Il envoie aussi, de sa propre initiative, une demande d'avis le lendemain de la deuxième partie d'un hôte, et prévient l'exploitant de chaque avis reçu (voir « Avis des utilisateurs » ci-dessous). Tout est optionnel. Sans transport configuré, l'application reste complète, simplement sans envoi.

Les variables, lues par `packages/shared/src/config.ts`, sont les suivantes. Une valeur vide compte comme une valeur absente.

`MAIL_TRANSPORT` vaut `smtp` ou `brevo`, ou reste absente. `MAIL_FROM` est obligatoire dès qu'un transport est choisi, au format `Nom <adresse>` ou adresse seule. `MAIL_REPLY_TO` est facultative. Pour `smtp`, `SMTP_HOST` est obligatoire, `SMTP_PORT` vaut 587 par défaut, et `SMTP_USER` et `SMTP_PASSWORD` vont ensemble (les deux ou aucun). Pour `brevo`, `BREVO_API_KEY` est obligatoire. Une combinaison incohérente fait échouer le démarrage avec un message qui nomme la variable fautive, jamais sa valeur.

`EMAIL_DOMAIN_CHECK` pilote le contrôle DNS du domaine des adresses saisies à l'inscription et à l'invitation : `auto` (défaut) l'active seulement si un transport est configuré, `true` le force, `false` le coupe. Le coupe-circuit sert derrière un DNS d'intranet qui ne résout pas l'extérieur, sinon toutes les inscriptions seraient refusées. La liste des domaines jetables reste active dans tous les cas, et un DNS lent ou en panne ne bloque jamais une inscription.

Avec `docker-compose.prod.yml`, ces variables sont transmises depuis le `.env` du serveur.

#### Transport SMTP

Le port 465 utilise TLS implicite, tout autre port exige STARTTLS (`SMTP_REQUIRE_TLS`, `true` par défaut ; ne mettre `false` que pour un relais local comme Mailpit, le serveur journalise un avertissement en production). Les délais de connexion et d'envoi sont de 10 secondes. C'est le transport à privilégier pour un auto-hébergement :

```sh
MAIL_TRANSPORT=smtp
MAIL_FROM=Pengou <noreply@exemple.org>
SMTP_HOST=smtp.exemple.org
SMTP_PORT=587
SMTP_USER=noreply@exemple.org
SMTP_PASSWORD=<mot de passe SMTP>
```

#### Brevo

L'instance officielle utilise l'API transactionnelle de Brevo : le serveur appelle `POST https://api.brevo.com/v3/smtp/email` avec l'en-tête `api-key`, sans SDK, avec un délai de 10 secondes.

```sh
MAIL_TRANSPORT=brevo
MAIL_FROM=Pengou <contact@pengou.fr>
MAIL_REPLY_TO=contact@pengou.fr
BREVO_API_KEY=<clé API Brevo>
```

La clé se génère dans Brevo, Paramètres, SMTP et API, onglet Clés API, « Générer une nouvelle clé ». Brevo propose aussi un relais SMTP, utilisable avec le transport `smtp` : `SMTP_HOST=smtp-relay.brevo.com`, `SMTP_PORT=587`, `SMTP_USER` égal à l'identifiant SMTP Brevo (de la forme `…@smtp-brevo.com`) et `SMTP_PASSWORD` égal à la clé SMTP (distincte de la clé API).

Le réglage de sécurité « IP autorisées » de Brevo (Sécurité, Adresses IP autorisées) peut bloquer les appels API venant d'une IP inconnue : si les envois échouent avec une erreur d'autorisation, ajouter l'IP sortante du serveur ou désactiver la restriction.

Le domaine `pengou.fr` est authentifié dans Brevo (DKIM, DMARC) et l'expéditeur est `Pengou <contact@pengou.fr>`. Ne jamais utiliser `mail.pengou.fr` comme expéditeur : ce sous-domaine de marque est réservé aux liens de suivi et au return-path de Brevo. Après un changement de configuration, envoyer une invitation vers une adresse Gmail et vérifier dans « Afficher l'original » que SPF, DKIM et DMARC sont à PASS.

#### Sans transport

Si `MAIL_TRANSPORT` est absente, le serveur démarre normalement et journalise un avertissement unique en production. La réinitialisation du mot de passe, la confirmation d'adresse et l'envoi des invitations sont désactivés : le lien « Mot de passe oublié » est masqué, le lien d'invitation reste copiable depuis l'écran de l'espace de travail, et la limite d'un quiz ne s'applique pas (le plafond `QUIZ_MAX_PER_WORKSPACE` reste actif). Hors production, les messages qui auraient été envoyés sont écrits dans le journal, avec les tokens tronqués.

#### Comportements à connaître

En mode `TENANCY_MODE=multi` et seulement si l'envoi est configuré, un compte dont l'adresse n'est pas confirmée ne peut posséder qu'un seul quiz actif (non archivé) ; désarchiver est soumis à la même règle. En mode `single`, ou sans envoi, cette limite ne s'applique pas ; le plafond de quiz par espace (`QUIZ_MAX_PER_WORKSPACE`) s'applique dans tous les cas.

Accepter une invitation par le lien reçu dans l'e-mail confirme l'adresse du compte, à condition que ce soit celle de l'invitation. Le lien copié à la main, qui ne porte pas la preuve `?v=` ajoutée à l'e-mail, ne confirme rien.

Les limites de débit sont de 3 requêtes par 10 minutes et par IP sur `/api/auth/request-password-reset` et `/api/auth/send-verification-email`, et de 20 créations ou renvois d'invitation par heure et par utilisateur. Elles dépendent de `TRUSTED_PROXIES` pour retrouver l'IP réelle des clients.

Les liens des e-mails sont bâtis sur `BETTER_AUTH_URL`, jamais sur l'en-tête `Host`. Le logo des e-mails est servi par l'application à `/email/logo.png`. Les journaux contiennent le type de message, le transport, le domaine du destinataire et le résultat, jamais un token, un lien d'action, une clé ou un mot de passe.

#### Avis des utilisateurs

`FEEDBACK_EMAIL`, facultative, est l'adresse de l'exploitant qui reçoit une notification en français à chaque avis enregistré : note, commentaire, langue, origine, date, nom et adresse du compte pour pouvoir recontacter l'auteur. Une adresse invalide fait échouer le démarrage. Vide ou absente, ou sans `MAIL_TRANSPORT`, les avis sont seulement enregistrés en base et s'extraient avec `avis:rapport` (voir plus haut).

Le lendemain matin de sa deuxième partie qui compte (partie terminée, animée par le compte, avec au moins un joueur), l'hôte reçoit un e-mail qui lui propose de noter Pengou d'un clic sur l'une de cinq étoiles, dans la langue enregistrée de son compte (français à défaut). La tâche horaire du serveur l'envoie entre 9 h et midi à l'heure de l'hôte, quand la deuxième partie s'est terminée la veille dans son fuseau. Sans fuseau enregistré, ou avec un fuseau devenu invalide, c'est l'heure de Paris qui compte. L'e-mail part une seule fois par compte, et seulement si l'adresse est vérifiée, si le compte n'est pas anonyme, si l'hôte n'a ni donné d'avis ni refusé l'encart de l'accueil, s'il ne s'est pas désinscrit et si `MAIL_TRANSPORT` est configuré. Passé midi, l'occasion est perdue : il n'y a aucun rattrapage, ni après un serveur arrêté toute la matinée, ni pour les comptes qui avaient déjà leurs deux parties avant la mise en production. Un envoi en échec n'est pas retenté, un e-mail manqué valant mieux qu'un doublon, et deux passages simultanés de la tâche n'envoient jamais deux fois. Les étoiles portent un jeton à usage unique valable 30 jours, et la page qu'elles ouvrent demande de valider la note : un robot d'analyse de liens n'enregistre aucun avis.

La désinscription se fait en un clic. Le pied de l'e-mail mène à la page `/desinscription/…`, et le message porte les en-têtes `List-Unsubscribe` et `List-Unsubscribe-Post` (RFC 8058) : les messageries qui proposent leur propre bouton de désinscription appellent `POST /api/emails/unsubscribe`, seule route dispensée de la vérification d'origine. La désinscription couvre les messages que Pengou envoie de sa propre initiative, pas les e-mails transactionnels (mot de passe, confirmation d'adresse, invitations). Son lien n'expire pas. Il est signé avec `BETTER_AUTH_SECRET` (à défaut `SESSION_SECRET`) : changer ce secret invalide les liens déjà envoyés. Les journaux de la tâche donnent le type `feedback-request`, le transport et le domaine du destinataire, jamais l'adresse, le nom ni le jeton.

#### Mailpit en développement

`docker compose up` démarre aussi Mailpit et configure l'app pour lui envoyer tous les e-mails. Ouvrir http://localhost:8025 pour les lire : rien ne quitte la machine. Pour `pnpm dev` hors conteneur, lancer `docker compose up mailpit` puis `MAIL_TRANSPORT=smtp`, `SMTP_HOST=localhost`, `SMTP_PORT=1025` et `SMTP_REQUIRE_TLS=false` dans le `.env` (le SMTP de Mailpit est interne à Compose : ajouter `ports: ["1025:1025"]` au service `mailpit` dans un `docker-compose.override.yml` local).

### Contenu de bibliothèque propre à l'instance

La bibliothèque de questions contient un catalogue livré avec l'image. Un auto-hébergeur peut y ajouter ses propres quiz et questions, sans reconstruire l'image, en pointant la variable `LIBRARY_EXTRA_DIR` vers un dossier. Le serveur lit ce dossier à chaque démarrage, en plus du catalogue livré, et synchronise la base.

Chaque fichier `*.json` du dossier (sous-dossiers compris, hors `themes.json`) est un pack :

```json
{
  "source": { "name": "Mon club", "license": "CC0", "url": "https://example.org" },
  "questions": [
    {
      "id": "club-001",
      "type": "mcq",
      "prompt": "Quelle est la capitale de la France ?",
      "payload": { "options": [{ "label": "Paris", "correct": true }, { "label": "Lyon", "correct": false }] },
      "theme": "geographie",
      "difficulty": "facile",
      "language": "fr",
      "audience": "tous",
      "timeLimit": 20,
      "readingTime": 6
    }
  ],
  "quizzes": [
    {
      "id": "club-quiz-1",
      "title": "Géographie pour débuter",
      "description": "Optionnel.",
      "theme": "geographie",
      "difficulty": "facile",
      "language": "fr",
      "audience": "tous",
      "questionIds": ["club-001"]
    }
  ]
}
```

Les champs `source`, `questions` et `quizzes` sont obligatoires (les deux listes peuvent être vides). La source (`name`, `license`, `url` facultatif) s'applique à tout le pack et s'affiche dans la bibliothèque et l'éditeur. Les identifiants de questions et de quiz doivent être uniques dans tout le catalogue, livré compris : préfixer les siens évite les collisions. Le `payload` suit le format de l'éditeur pour le type choisi (`mcq`, `truefalse`, `text` ou `slider`) et il est validé comme pour une question créée à la main. `timeLimit` (20 par défaut) et `readingTime` (6 par défaut) sont facultatifs, ainsi que `description`. Les critères prennent leurs valeurs dans des listes fixes : `difficulty` vaut `facile`, `moyen` ou `difficile`, `audience` vaut `enfants`, `adultes` ou `tous`, `language` est un code ISO 639-1 en minuscules (`fr`, `en`) et `theme` est l'identifiant d'un thème existant. Un quiz ne référence que des questions du même pack. Il n'y a pas de média dans le catalogue.

Un fichier `themes.json` à la racine du dossier ajuste la liste des thèmes :

```json
{
  "add": [{ "id": "geographie", "label": "Géographie" }],
  "relabel": { "cinema": "Cinéma et séries" },
  "hide": ["sport"]
}
```

`add` crée des thèmes (identifiant en minuscules, chiffres et tirets), `relabel` change le libellé d'un thème existant et `hide` le masque. Un thème masqué retire ses questions et ses quiz de toutes les réponses de l'API. Un thème ne se supprime pas : pour le retirer, on le masque. Les entrées de `relabel` ou `hide` qui visent un thème inconnu sont ignorées et journalisées.

Un fichier invalide (JSON mal formé, champ hors format, payload refusé, identifiant déjà pris, thème ou question inconnus) est écarté en entier : l'erreur est journalisée au démarrage avec le nom du fichier et la raison, les lignes que ce fichier avait déjà fournies restent en base dans leur version précédente, et le serveur démarre normalement. C'est valable aussi pour un `themes.json` invalide. Un dossier absent ou illisible est journalisé et ignoré : seul le catalogue livré est utilisé. Une question ou un quiz qui disparaît d'un fichier valide est supprimé de la base au démarrage suivant.

Le contenu ajouté relève de la responsabilité de l'hébergeur : il doit avoir le droit de le diffuser et indiquer la licence exacte dans `source.license`. Les copies faites par les utilisateurs conservent cette attribution. La licence `CC BY-SA 4.0` est reconnue par l'interface, qui y ajoute un lien vers son texte.

Avec Docker, monter le dossier en lecture seule dans le conteneur et le rendre lisible par l'utilisateur `node` (l'image ne tourne pas en root). Dans `docker-compose.prod.yml`, décommenter le volume et la variable d'environnement du service `app` :

```yaml
    environment:
      LIBRARY_EXTRA_DIR: /data/library
    volumes:
      - ./library:/data/library:ro
```

Sur l'hôte, `chmod -R a+rX ./library` suffit si le dossier n'appartient pas à l'utilisateur d'uid 1000 (celui de `node`).

## 7. Fonctions de sécurité

À activer dans Settings, Code security (valable pour un dépôt public).

```sh
gh api -X PATCH repos/$REPO --input - <<'EOF'
{
  "security_and_analysis": {
    "secret_scanning": { "status": "enabled" },
    "secret_scanning_push_protection": { "status": "enabled" }
  }
}
EOF

gh api -X PUT repos/$REPO/vulnerability-alerts          # alertes Dependabot
gh api -X PUT repos/$REPO/private-vulnerability-reporting   # signalement privé
```

Le fichier `SECURITY.md` existe déjà et décrit la procédure de signalement. Interface seulement : vérifier dans Settings, Actions, General, "Fork pull request workflows from outside collaborators" que l'approbation d'un mainteneur reste requise pour les primo-contributeurs (activé par défaut, ne pas le désactiver).

## 8. Vérifications à faire en conditions réelles

Ces vérifications n'ont pas pu être exécutées depuis le worktree.

- [ ] Pousser la branche, ouvrir une PR, confirmer que le check `quality` passe au vert.
- [ ] Créer un tag de test `v0.0.1-test` (`git tag v0.0.1-test && git push origin v0.0.1-test`), confirmer que l'image apparaît dans GHCR (privée), puis supprimer le tag de test (`git push origin :refs/tags/v0.0.1-test`, `git tag -d v0.0.1-test`) et la version de paquet correspondante.
- [ ] Sur un hôte de test, lancer `docker compose -f docker-compose.prod.yml up -d` avec un `.env` valide et confirmer que `/health` répond.
- [ ] Sur une branche jetable, tenter de committer une fausse valeur ressemblant à un secret et confirmer que la push protection bloque l'envoi.
- [ ] Quand souhaité, passer le paquet GHCR en public (Package settings, Danger zone, Change visibility). Le `docker login` côté hôte devient alors inutile.

Rappel : une release se déclenche par `git tag vX.Y.Z && git push origin vX.Y.Z`.
