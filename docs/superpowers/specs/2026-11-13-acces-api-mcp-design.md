# Accès par API et par MCP

Date : 2026-11-13. Statut : approuvée par l'utilisateur le 2026-11-13 et mise en œuvre sur la branche `feat/acces-api-mcp`. Le plan `docs/superpowers/plans/2026-11-13-acces-api-mcp.md` consigne les écarts constatés à la lecture des paquets, les ajouts de la revue finale et les résultats des essais. Il consigne aussi les suites du 15 novembre 2026 : points repris de la revue finale, refonte de l'écran « Accès API et IA », description OpenAPI et page de documentation. Le 16 novembre 2026, la branche a été recalée sur `main` et ses textes traduits en anglais et en espagnol (écrans, messages du serveur, description OpenAPI, courriel), avec une version du contrat d'API distincte de celle de l'application.

## Intention

Aujourd'hui, l'API REST de Pengou n'est joignable qu'avec le cookie de session d'un navigateur : `requireUser` ne connaît que la session Better Auth. Un script ne peut pas créer un quiz, et un assistant IA non plus. Le produit ne contient aucune brique MCP.

L'utilisateur veut qu'un hôte puisse brancher son propre assistant IA (par MCP) et ses propres scripts (par l'API) sur Pengou, pour créer des quiz et des questions, utiliser la bibliothèque, envoyer des médias, lire les rapports de partie et gérer son espace de travail, le tout derrière une authentification robuste.

Pengou n'embarque aucun modèle : l'IA est celle de l'hôte, qui se connecte à Pengou. La fonction s'adresse à tous les hôtes, sur app.pengou.fr comme sur une instance auto-hébergée, et une instance auto-hébergée l'obtient sans rien installer de plus.

## Objectifs

1. Un modèle d'accès unique, le « principal » : qui agit, dans quel espace de travail, avec quelles permissions, par quel moyen (session, clé API ou jeton OAuth). Les routes REST et les outils MCP en dépendent tous.
2. Des clés API personnelles, créées et révoquées depuis l'application, limitées à un espace, à des permissions choisies et à une durée.
3. L'API REST existante ouverte aux clés sur un périmètre déclaré route par route, et documentée.
4. Un serveur d'autorisation OAuth 2.1, fourni par Better Auth, conforme au profil d'autorisation MCP du 28 juillet 2026, avec écran de consentement et choix de l'espace.
5. Un serveur MCP sur `/mcp`, dans le serveur Fastify existant, qui expose le périmètre sous forme d'outils.
6. Un écran « Accès API et IA » pour gérer ses clés et ses applications connectées, et copier l'adresse du serveur MCP.
7. Les limites de débit, les journaux, les tests et la documentation qui vont avec.

## Non-objectifs

- Pilotage d'une partie en direct (événements `host:*` de `game-gateway.ts`). Décision de l'utilisateur.
- Modèle d'IA embarqué, génération de quiz côté serveur, clé de fournisseur d'IA dans la configuration.
- Envoi d'image par MCP dans cette version. Décision de l'utilisateur. L'envoi par l'API REST est dans le périmètre.
- Par clé ou par jeton : créer un espace de travail, accepter une invitation, gérer le compte, créer d'autres clés, lancer la partie de démonstration.
- Enregistrement dynamique de clients OAuth activé par défaut, comptes de service (`client_credentials`), parcours par code d'appareil, « Se connecter avec Pengou » pour des sites tiers.
- Webhooks, bibliothèque cliente, génération OpenAPI, préfixe `/api/v1`.
- Vue d'ensemble, pour le propriétaire d'un espace ou l'exploitant d'une instance, des clés des autres utilisateurs.
- Ressources et invites MCP : cette version n'expose que des outils.

## Anti-objectifs

- Qu'une clé ou un jeton permette plus que ce que son utilisateur peut faire dans l'application à cet instant.
- Qu'une route ou un outil devienne joignable par clé ou par jeton sans déclaration explicite.
- Qu'une clé ou un jeton d'un espace atteigne les données d'un autre espace.
- Qu'un secret (clé, jeton, code d'autorisation) apparaisse dans un journal ou dans une URL, ou reste lisible après sa création.
- Qu'une révocation tarde à prendre effet.
- Qu'un compte invité de la démonstration, ou un compte qui doit accepter les CGU, obtienne ou garde un accès.
- Que `/mcp` accepte autre chose qu'un jeton émis pour lui, ou que `/api` accepte un jeton émis pour `/mcp`.
- Qu'une instance auto-hébergée sans HTTPS refuse de démarrer ou expose un OAuth à moitié fonctionnel.
- Changer le comportement de l'application web : le parcours par cookie de session reste identique.

## Décisions de l'utilisateur

Périmètre. Création de quiz et de questions, utilisation de la bibliothèque, médias, rapports de partie, espace de travail avec une permission dédiée. Le pilotage d'une partie en direct est hors périmètre.

Authentification. Elle doit s'appuyer sur un système robuste. Approche retenue : OAuth 2.1 pour le MCP, clés API pour les scripts (approche A ci-dessous).

Livraison. Les deux phases (socle, clés et API, puis OAuth et MCP) font partie du même projet et sont engagées directement.

Base de travail. Le chantier s'empile sur la branche `feat/demo-sans-compte`, qui introduit les comptes invités. Le refus des comptes invités est donc construit dès le départ, et les migrations se numérotent à la suite de celles de la démonstration.

Réinitialisation du mot de passe. Elle révoque toutes les clés API et toutes les applications connectées de l'utilisateur, comme elle coupe déjà ses sessions. Les scripts légitimes sont à reconfigurer ensuite, c'est accepté.

Images par MCP. Pas dans cette version : les images passent par l'API et par l'application. Un modèle ne peut pas transmettre un fichier dans un appel d'outil, il faudrait que le serveur télécharge une URL, ce qui ouvre une surface d'attaque (requêtes vers le réseau interne) à traiter dans un chantier à part. La permission `media:write` existe déjà pour l'accueillir.

## Approches

Trois façons de construire l'authentification ont été présentées.

Approche A, retenue : OAuth 2.1 pour le MCP et clés API pour les scripts. Les deux aboutissent à la même identité interne et aux mêmes gardes. L'IA se connecte par le parcours standard (l'hôte s'identifie dans son navigateur, voit les permissions demandées et accepte), sans secret collé dans un outil d'IA. Un script utilise une clé créée dans les réglages, limitée et révocable. C'est le plus gros chantier : deux types d'identifiants, les tables OAuth et de clés, un écran de consentement et un écran de gestion.

Approche B, écartée : OAuth seul. Modèle unique et le plus strict, mais un script ou une tâche planifiée devrait dérouler un parcours OAuth, ce qui est pénible pour un simple `curl`.

Approche C, écartée : clés API seules. Les connecteurs des applications grand public exigent OAuth, un secret longue durée collé dans la configuration d'un outil d'IA est le maillon faible, et la spec MCP demande qu'un serveur protégé n'accepte que les jetons de son serveur d'autorisation.

Pour le partage de la logique entre REST et MCP, deux voies existaient : faire appeler les routes par les outils via l'injection HTTP de Fastify, ou extraire la logique des routes dans des fonctions communes. La première demande un moyen de transmettre l'identité en interne, ce qui crée un en-tête de confiance à protéger. La seconde est retenue (choix de Claude) : voir « Opérations partagées ».

## Choix de Claude, à relire

Ces points n'ont pas été tranchés par l'utilisateur. Chacun est un choix de Claude, avec sa raison, et peut être renversé à la relecture.

1. Une clé ou une autorisation OAuth est liée à un seul espace de travail, choisi à sa création. Raison : moindre privilège, et une fuite ne touche qu'un espace.
2. Six permissions (liste plus bas). Raison : assez fines pour un consentement lisible, sans multiplier les cases.
3. Les clés servent sur les routes `/api` existantes, sans préfixe `/api/v1`. Raison : pas de duplication de routes ; les routes du périmètre deviennent un contrat public documenté.
4. La clé voyage dans `Authorization: Bearer`, avec le préfixe `pengou_`. Raison : en-tête déjà masqué dans les journaux, et préfixe reconnaissable par les outils de détection de secrets.
5. Une clé expire toujours : 30, 90 (défaut) ou 365 jours. Raison : pas de secret éternel.
6. Jeton d'accès OAuth de 10 minutes, jeton de rafraîchissement tournant de 30 jours, et vérification de l'autorisation à chaque requête. Raison : un jeton d'accès JWT ne se révoque pas, il faut donc une vérification côté serveur pour qu'une révocation soit immédiate.
7. Enregistrement des clients OAuth par document de métadonnées (CIMD) uniquement, l'enregistrement dynamique restant désactivé sauf réglage explicite. Raison : la spec MCP le déprécie et il laisse n'importe qui enregistrer un client.
8. Tout membre peut créer des clés et autoriser des applications pour lui-même. Raison : un identifiant ne donne jamais plus que le rôle de son utilisateur.
9. Adresse e-mail confirmée exigée pour créer une clé ou autoriser une application, quand l'envoi d'e-mails est actif. Raison : même logique anti-abus que la limite d'un quiz.
10. La suppression définitive d'un quiz ou d'une question est disponible par API et par MCP, annotée comme destructive. Raison : parité avec l'application ; les clients MCP demandent confirmation sur ces outils.
11. Valeurs chiffrées : 10 clés actives par utilisateur et par espace, 120 requêtes par minute par clé et par utilisateur MCP, 100 questions au plus par appel groupé.
12. Deux interrupteurs de configuration, actifs par défaut : un pour les clés API, un pour le MCP.
13. Les outils MCP d'invitation ne renvoient jamais le jeton ni le lien d'invitation, et n'existent que si l'envoi d'e-mails est actif. Raison : ce jeton est une capacité au porteur (l'acceptation ne vérifie pas l'adresse du compte), il n'a pas à transiter par la conversation d'une IA tierce. Les routes REST gardent leur réponse actuelle : une clé munie de `workspace:manage` peut de toute façon inviter l'adresse de son choix.

## Conception

### Le principal

Toute requête authentifiée produit un principal. La forme exacte est laissée au constructeur ; le contenu attendu est le suivant.

```ts
type Scope =
  | 'quizzes:read'
  | 'quizzes:write'
  | 'library:read'
  | 'media:write'
  | 'reports:read'
  | 'workspace:manage'

type Principal = {
  user: { id: string; email: string; name: string; emailVerified: boolean }
  via: 'session' | 'api-key' | 'oauth'
  /** Espace imposé par l'identifiant. Absent pour une session : l'en-tête x-tenant-id décide, comme aujourd'hui. */
  tenantId?: string
  /** Permissions accordées. Absent pour une session : tout ce que le rôle permet. */
  scopes?: ReadonlySet<Scope>
  /** Identifiant de la clé ou de l'autorisation, pour les journaux. Jamais le secret. */
  credentialId?: string
}
```

Règles communes aux clés et aux jetons :

- Les droits effectifs sont l'intersection des permissions accordées et de ce que le rôle de l'utilisateur permet dans l'espace au moment de la requête. Le rôle est relu à chaque requête, comme le fait déjà `resolveTenantContext`. Un membre ne voit donc que ses propres quiz, un utilisateur retiré de l'espace perd l'accès aussitôt, et une rétrogradation s'applique sans rien révoquer.
- L'espace est celui de l'identifiant. Un en-tête `x-tenant-id` ou un paramètre de route `:tenantId` qui désigne un autre espace est refusé (403).
- Les CGU s'appliquent : si l'utilisateur doit accepter une nouvelle version, la requête est refusée avec le code `TERMS_ACCEPTANCE_REQUIRED` existant.
- Un compte invité (utilisateur anonyme de la partie de démonstration) ne peut ni créer de clé ni autoriser d'application, et aucune clé ni aucun jeton ne fonctionne pour un tel compte.
- La réinitialisation du mot de passe révoque toutes les clés de l'utilisateur et toutes ses autorisations OAuth avec leurs jetons de rafraîchissement, dans tous ses espaces. Elle se branche là où les sessions sont déjà coupées (`revokeSessionsOnPasswordReset`, `onPasswordReset` dans `packages/auth/src/auth.ts`), et l'e-mail « mot de passe modifié » le signale.
- Les quotas existants (limite d'un quiz sans adresse confirmée, quota de médias) s'appliquent sans changement, puisqu'ils vivent dans les opérations partagées.

Une session par cookie garde exactement son comportement actuel.

### Permissions

- `quizzes:read` : lire les quiz de l'espace et leurs questions.
- `quizzes:write` : créer, modifier, archiver, restaurer et supprimer un quiz ; créer, modifier, supprimer et réordonner ses questions. Créer un quiz à partir de la bibliothèque demande aussi `library:read`.
- `library:read` : lire le catalogue (thèmes et filtres, quiz tout prêts, recherche et tirage de questions).
- `media:write` : envoyer une image (`POST /api/media`).
- `reports:read` : lister les parties, lire un rapport, exporter le CSV.
- `workspace:manage` : lister les membres, changer un rôle, retirer un membre, lister, créer, renvoyer et révoquer des invitations, dans l'espace de l'identifiant. Les gardes de rôle existantes (`members:manage`, `workspace:manage`, dernier propriétaire) restent en place. Cette permission n'est jamais cochée par défaut et l'interface la signale comme sensible.

Chaque route déclare sa permission dans sa configuration Fastify, sur le modèle de ce qui existe déjà pour `spaAsset`. La garde applique alors une règle de refus par défaut : pour une clé ou un jeton, une route sans permission déclarée répond 403. Les routes de session (`/api/auth/*`, `/api/me`, `/api/legal/*`, création d'espace, acceptation d'invitation, quiz d'exemple, gestion des clés) ne déclarent rien et restent donc hors d'atteinte.

Une route d'identité, sans permission requise, renvoie à l'appelant ce qu'il est : utilisateur, espace et rôle, permissions, moyen d'accès, date d'expiration.

Un test dresse l'inventaire de toutes les routes `/api` et le compare à une liste attendue (route, permission ou « session seulement »). Ajouter une route sans mettre à jour cette liste fait échouer le test.

### Clés API

Les clés reposent sur le paquet `@better-auth/api-key`. Elles sont stockées hachées et le secret n'est montré qu'une fois, à la création.

- Format : préfixe `pengou_` suivi de 64 caractères. Les premiers caractères sont conservés pour l'affichage.
- Transport : en-tête `Authorization: Bearer pengou_…` uniquement, jamais dans l'URL. L'option du paquet qui fabrique une session à partir d'une clé reste désactivée (sa documentation la déconseille) : la garde vérifie la clé explicitement.
- Contenu : un nom (1 à 80 caractères), un propriétaire, un espace, des permissions, une date d'expiration.
- Limites : 10 clés actives par utilisateur et par espace ; 120 requêtes par minute par clé, avec une réponse 429 et un en-tête `Retry-After`.
- Gestion : lister ses clés de l'espace actif, en créer une, en révoquer une. Ces routes n'acceptent que la session.
- Une clé cesse de fonctionner dès qu'elle est expirée ou révoquée, que son utilisateur est retiré de l'espace ou supprimé, qu'il réinitialise son mot de passe, ou qu'il doit accepter les CGU.
- La date de dernier usage est enregistrée et affichée, avec une précision grossière pour ne pas écrire en base à chaque requête.

### API REST ouverte aux clés

Les routes du périmètre sont les routes existantes de `apps/server/src/routes/` (quiz, questions, bibliothèque, médias, rapports, membres, invitations). Leur forme de requête et de réponse ne change pas.

- Erreurs : même forme `{ error, code? }`. Nouveaux codes : `INVALID_API_KEY` (401, avec `WWW-Authenticate: Bearer`), `INSUFFICIENT_SCOPE` (403), `RATE_LIMITED` (429).
- La garde d'origine reste telle quelle : une clé n'est pas faite pour un navigateur et aucun CORS n'est ouvert.
- Un jeton OAuth présenté sur `/api` est refusé (401), une clé présentée sur `/mcp` aussi.
- Les routes du périmètre deviennent un contrat public : `docs/api.md` les décrit, et un changement incompatible doit y être annoncé.

### Serveur d'autorisation OAuth

Il repose sur `@better-auth/mcp` (lui-même bâti sur le fournisseur OAuth 2.1 de Better Auth), avec le plugin `jwt` pour la clé de signature et le point `/jwks`, et `@better-auth/cimd` pour les documents de métadonnées de client. Better Auth 1.7.18 est déjà dans le projet.

- Ressource protégée : `<BETTER_AUTH_URL>/mcp`. Les jetons d'accès sont des JWT dont l'audience est cette ressource.
- Points d'entrée : sous `/api/auth/oauth2/*`. Les documents de découverte (RFC 8414 pour le serveur d'autorisation, RFC 9728 pour la ressource) sont servis aux chemins `/.well-known/…` attendus. Attention : `static.ts` répond aujourd'hui 404 à tout `/.well-known/*`.
- Clients : identifiés par leur document de métadonnées (CIMD). L'enregistrement dynamique est désactivé, sauf réglage explicite documenté avec son risque. PKCE (S256) est obligatoire.
- Permissions proposées : les six ci-dessus, plus `offline_access` pour le jeton de rafraîchissement. Pengou ne joue pas le rôle de fournisseur OpenID ; si le paquet impose `openid`, seul l'identifiant de l'utilisateur est exposé.
- Durées : jeton d'accès 10 minutes ; jeton de rafraîchissement 30 jours, tournant, sans fenêtre de réutilisation.
- Connexion : l'écran `/login` existant, qui reprend le parcours après authentification.
- Choix de l'espace et consentement : un écran de l'application (voir « Écrans »). L'autorisation est enregistrée par utilisateur, client et espace, et l'identifiant de l'espace est inscrit dans le jeton. Le paquet prévoit pour cela une étape après connexion (`postLogin`, `consentReferenceId`) et un crochet de revendications (`customAccessTokenClaims`).
- L'utilisateur peut décocher des permissions demandées : seules celles qu'il laisse cochées sont accordées. `workspace:manage` est décochée par défaut, et n'est proposée qu'à un propriétaire ou un administrateur.
- Conditions pour autoriser : être connecté, ne pas être un compte invité, avoir accepté les CGU, avoir confirmé son adresse si l'envoi d'e-mails est actif. Sinon l'écran explique quoi faire.
- Révocation : depuis l'écran « Accès API et IA ». Elle supprime l'autorisation et ses jetons de rafraîchissement. Comme un jeton d'accès JWT ne se révoque pas, le serveur MCP vérifie à chaque requête que l'autorisation existe encore pour cet utilisateur, ce client et cet espace, et qu'elle couvre les permissions du jeton. La durée de 10 minutes est la seconde ligne de défense.
- Sans HTTPS : la spec n'admet une ressource en HTTP que sur une adresse de bouclage. Si `BETTER_AUTH_URL` est en HTTP sur une autre adresse (démarrage rapide en réseau local), OAuth et MCP sont désactivés au démarrage avec une ligne de journal, les clés API restent utilisables et le serveur démarre normalement.

### Serveur MCP

Une route `POST /mcp` dans le serveur Fastify, avec le SDK TypeScript MCP v2 (`@modelcontextprotocol/server`) et son adaptateur Fastify, en mode sans état comme le prévoit la spec du 28 juillet 2026.

Authentification. Le serveur vérifie le jeton (signature, émetteur, audience, expiration, présence de l'espace), charge l'utilisateur, relit son rôle et vérifie l'autorisation, puis construit le principal. Sans jeton valide, il répond 401 avec l'en-tête `WWW-Authenticate` qui pointe vers les métadonnées de la ressource. La liste d'outils ne contient que ceux que les permissions du jeton autorisent.

Outils. Noms en anglais, descriptions en français.

- Sans permission : `get_context` (espace, rôle, permissions, types de question disponibles avec la forme attendue de leur contenu, limites de longueur).
- `quizzes:read` : `list_quizzes`, `get_quiz` (le quiz et ses questions).
- `quizzes:write` : `create_quiz` (titre, description, et en option la liste complète des questions en un seul appel), `update_quiz`, `archive_quiz`, `restore_quiz`, `delete_quiz`, `add_questions`, `update_question`, `delete_question`, `reorder_questions`.
- `library:read` : `get_library_filters`, `list_library_quizzes`, `get_library_quiz`, `search_library_questions`, `draw_library_questions`.
- `library:read` et `quizzes:write` : `copy_library_quiz`, `create_quiz_from_library`.
- `reports:read` : `list_sessions`, `get_session_report`.
- `workspace:manage` : `list_members`, `set_member_role`, `remove_member`, `list_invitations`, `invite_member`, `resend_invitation`, `revoke_invitation`.

Règles des outils :

- Les schémas d'entrée viennent des schémas zod de `packages/quiz`, pour que le modèle connaisse la forme exacte de chaque type de question.
- Un appel groupé (`create_quiz` avec questions, `add_questions`) est atomique : tout est créé ou rien, et l'erreur désigne la question et le champ en cause. 100 questions au plus par appel.
- Les outils portent les annotations MCP adaptées : lecture seule, destructif, idempotent.
- Les erreurs reprennent les messages de l'API REST.
- Le champ `media` d'une question n'accepte qu'une image déjà envoyée dans l'espace, selon la règle `isUploadedMedia` existante.
- `invite_member` et `resend_invitation` déclenchent l'e-mail d'invitation et renvoient l'invitation sans son jeton, comme le fait déjà la liste des invitations. Sans envoi d'e-mails actif, ces deux outils ne sont pas proposés.
- Les pseudos des joueurs, les réponses libres et les mots d'un nuage sont du texte saisi par des inconnus et renvoyé à une IA. Ils ne figurent que dans des champs de données des résultats, jamais dans une description d'outil ni dans un texte présenté comme une consigne.

Limite : 120 requêtes par minute et par utilisateur, en plus de la limite globale par adresse IP.

### Opérations partagées

Aujourd'hui, la validation, les quotas et l'appel en base vivent dans les gestionnaires de route. Ils sont extraits dans des fonctions communes, une par action, qui reçoivent le principal (avec son contexte d'espace) et des données déjà décodées, et qui renvoient un résultat ou une erreur typée. Les gestionnaires REST et les outils MCP deviennent de minces adaptateurs autour de ces fonctions.

Les tests de route existants (`routes-*.test.ts` et les tests de bout en bout) servent de filet : ils doivent passer sans modification de leurs attentes.

### Écrans

Un nouvel écran « Accès API et IA », protégé, disponible dans les deux modes de tenancy (l'écran `/workspace` actuel n'existe qu'en mode multi), accessible depuis le menu.

```
Accès API et IA                                   Espace : Mon espace

Connecter un assistant IA
  Adresse du serveur MCP    https://app.pengou.fr/mcp        [Copier]
  Ajoutez cette adresse comme connecteur dans votre assistant. Il vous
  demandera de vous connecter à Pengou et d'approuver ses permissions.

Applications connectées
  Claude              Lire les quiz, Créer et modifier les quiz
  claude.ai           autorisée le 13/11/2026                [Révoquer]

Clés API                                              [Nouvelle clé]
  Import hebdo        pengou_a1b2…    Lire les rapports
                      créée le 13/11/2026, expire le 11/02/2027,
                      jamais utilisée                        [Révoquer]
```

La création d'une clé demande un nom, des permissions à cocher et une durée, puis affiche le secret une seule fois avec un bouton de copie et un avertissement.

L'écran de consentement :

```
Claude souhaite accéder à votre espace Pengou
claude.ai

Espace de travail    [Mon espace v]

Cette application pourra :
  [x] Lire vos quiz et leurs questions
  [x] Créer, modifier et supprimer des quiz
  [x] Consulter la bibliothèque de questions
  [ ] Gérer les membres et les invitations (sensible)

Vous pourrez retirer cet accès à tout moment dans « Accès API et IA ».

[Refuser]                                            [Autoriser]
```

Il affiche le nom du client et l'hôte de son adresse de retour, un logo seulement s'il est servi en HTTPS, et le choix de l'espace seulement si l'utilisateur en a plusieurs. Les deux écrans suivent le système de design existant (`apps/web/src/ui`) et restent conformes au RGAA. Les sections « Connecter un assistant IA » et « Applications connectées » sont masquées quand le MCP est désactivé, la section « Clés API » quand les clés le sont.

### Données et migrations

Les paquets ajoutent leurs tables : `apikey` pour les clés ; `oauthClient`, `oauthAccessToken`, `oauthRefreshToken`, `oauthConsent`, `oauthClientAssertion`, `oauthResource`, `oauthClientResource` pour OAuth ; la table de clés de signature du plugin `jwt`. Elles sont déclarées dans le schéma Drizzle (`packages/db/src/schema.ts`), avec des migrations numérotées à la suite de celles de la démonstration (0027 au 2026-11-13, à revérifier avant publication).

Comme les autres tables d'authentification, elles sont lues par la connexion privilégiée, hors RLS, et le rôle applicatif n'y reçoit aucun droit. La suppression d'un utilisateur emporte ses clés, ses autorisations et ses jetons.

### Configuration

Quatre variables, lues par `packages/shared/src/config.ts` et documentées dans `.env.example` : l'interrupteur des clés API (actif par défaut), l'interrupteur du MCP (actif par défaut, coupé d'office sans HTTPS hors bouclage), l'enregistrement dynamique de clients (désactivé par défaut), la limite de requêtes par minute (120 par défaut).

La route publique `/api/auth-features` indique en plus si les clés et le MCP sont actifs, pour que le web masque ce qui ne l'est pas.

### Journaux

- L'en-tête `Authorization` est déjà masqué dans les journaux de requête ; un test le vérifie pour une clé et pour un jeton.
- Chaque requête authentifiée par clé ou par jeton journalise le moyen d'accès et l'identifiant de la clé ou de l'autorisation.
- Sont journalisés comme événements de sécurité : création et révocation d'une clé, autorisation et révocation d'une application, clé ou jeton refusé. Jamais le secret.

### Tests

- Unitaires : construction du principal, matrice permissions et rôles.
- Inventaire des routes (voir « Permissions »).
- Bout en bout avec base réelle, sur le modèle des tests existants : cycle de vie d'une clé ; chaque permission ouvre ses routes et rien d'autre ; isolation entre espaces ; révocation immédiate ; retrait d'un membre ; réinitialisation du mot de passe ; CGU à accepter ; compte invité ; limite de débit ; absence de secret dans les journaux.
- OAuth et MCP de bout en bout avec le client du SDK MCP : parcours complet avec PKCE, appel d'outil, rafraîchissement, révocation suivie d'un refus, jeton d'une autre audience, jeton expiré, jeton altéré, jeton sur `/api`, clé sur `/mcp`.
- Outils : mêmes refus de validation que les routes REST, atomicité des appels groupés.
- Web : tests des deux écrans, sur le modèle des tests d'écran existants.
- Essai manuel avec de vrais clients (Claude Code et claude.ai au minimum) sur une instance locale.
- Revue de sécurité en fin de chantier.

### Documentation

- `docs/api.md` : authentification par clé, permissions, routes du périmètre avec exemples `curl`, limites, engagement de stabilité.
- `docs/mcp.md` : brancher un assistant, permissions, liste des outils, limites connues.
- `README.md` (fonctionnalités, architecture), `.env.example`, `docs/devops.md` (le reverse proxy doit laisser passer `/mcp` et `/.well-known/`).

## Découpage

Un seul plan, deux phases sur la même branche. Cette branche part de `feat/demo-sans-compte` : elle ne peut être publiée qu'après la fusion de la démonstration sur `main`, et se recale sur `main` à ce moment-là.

Phase 1 : principal, permissions et refus par défaut, opérations partagées, clés API, ouverture de l'API REST, section « Clés API » de l'écran, `docs/api.md`.

Phase 2 : serveur d'autorisation OAuth, écran de consentement, serveur MCP et outils, sections « Connecter un assistant IA » et « Applications connectées », `docs/mcp.md`.

La phase 2 commence par un essai court : le serveur d'autorisation, le seul outil `get_context` et une connexion réussie depuis Claude Code. Il lève les risques listés plus bas avant d'écrire tous les outils.

## Hors de ce dépôt

- `splootlabs-ops` : le reverse proxy de app.pengou.fr doit transmettre `/mcp` et `/.well-known/`.
- Site vitrine et textes légaux : présenter la fonction, et décider si les CGU ou la politique de confidentialité doivent mentionner l'accès par des applications tierces autorisées par l'hôte. Un changement de date des CGU impose de monter `LEGAL_TERMS_VERSION`.

## Risques à lever tôt

- Compatibilité des clients réels avec l'enregistrement par CIMD seul. Le réglage d'enregistrement dynamique sert d'issue de secours.
- Intégration de `@better-auth/mcp` dans Fastify : ses fonctions attendent des objets `Request` standard, alors que le serveur monte aujourd'hui Better Auth par `toNodeHandler`.
- Chemins `/.well-known/` quand l'émetteur porte le chemin `/api/auth`.
- Faisabilité de la vérification de l'autorisation à chaque requête avec les tables du paquet.
- Les faits sur les paquets viennent de leur documentation en ligne lue le 2026-11-13 ; à confronter aux versions réellement installées.

## Laissé au constructeur

- Les noms exacts des routes, fichiers, fonctions et variables d'environnement, et la forme des opérations partagées.
- Le mécanisme précis du lien entre autorisation et espace, tant qu'une autorisation porte un seul espace et que le jeton le contient.
- Le stockage du lien entre clé et espace (métadonnées du paquet ou colonne).
- La mise en œuvre des limites de débit par clé et par utilisateur.
- Les versions exactes des paquets ajoutés, compatibles avec Better Auth 1.7.18.
- La rédaction des descriptions d'outils et des libellés d'écran, dans le ton de l'application.

## Vérification finale

`pnpm lint`, `pnpm typecheck`, `pnpm test` et `pnpm build` passent. Une clé créée dans l'écran permet de créer un quiz avec `curl` et rien au-delà de ses permissions. Claude Code se connecte à `/mcp`, passe par l'écran de consentement, crée un quiz de plusieurs questions en un appel, et perd l'accès dès que l'application est révoquée.
