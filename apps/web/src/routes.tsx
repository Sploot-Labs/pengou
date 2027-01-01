import type { ReactNode } from 'react'
import { createBrowserRouter, Outlet } from 'react-router-dom'
import { AppShell } from './AppShell'
import { Scenery, type SceneryProps } from './motion/index.js'
import { HOST_SCENERY, JOIN_SCENERY } from './screens/gameAmbiance'
import { GameSocketProvider } from './realtime/GameSocketProvider'
import { RequireAuth } from './RequireAuth'
import { BigScreen } from './screens/BigScreen'
import { Credits } from './screens/Credits'
import { ForgotPassword } from './screens/ForgotPassword'
import { Home } from './screens/Home'
import { HostEditor } from './screens/HostEditor'
import { HostLive } from './screens/HostLive'
import { Join } from './screens/Join'
import { Library } from './screens/Library'
import { Demo } from './screens/Demo'
import { Login } from './screens/Login'
import { OAuthConsent } from './screens/OAuthConsent'
import { PlayerLive } from './screens/PlayerLive'
import { ResetPassword } from './screens/ResetPassword'
import { RouteError } from './screens/RouteError'
import { SessionReport } from './screens/SessionReport'
import { Signup } from './screens/Signup'
import { Account } from './screens/Account'
import { ApiAccess } from './screens/ApiAccess'
import { ApiDocs } from './screens/ApiDocs'
import { AcceptInvitation } from './screens/AcceptInvitation'
import { FeedbackFromEmail } from './screens/FeedbackFromEmail'
import { Unsubscribe } from './screens/Unsubscribe'
import { WorkspaceSettings } from './screens/WorkspaceSettings'
import { ThemeProvider } from './theme/ThemeProvider'

/**
 * Écrans de jeu en direct (host live, joueur, écran de rejoin) : thème
 * produit `scene`, schéma forcé `dark` — fond dark chaud énergique,
 * indépendant du thème `app` par défaut posé par `AppShell` (voir
 * `ThemeProvider`). `BigScreen` a son propre wrapper interne identique et
 * n'est pas concerné ici ; `Podium` est rendu inline par `HostLive` et
 * `BigScreen` et hérite donc de leur thème sans wrapper dédié.
 */
export function SceneRoute({ scenery, children }: { scenery?: SceneryProps; children: ReactNode }) {
  return (
    <ThemeProvider theme="scene" scheme="dark">
      {scenery && <Scenery {...scenery} />}
      {children}
    </ThemeProvider>
  )
}

/**
 * Route de layout (sans `path` propre) partagée par `/`, `/quizzes/:quizId`
 * et `/host/:sessionId` : monte UNE SEULE `<GameSocketProvider>` au-dessus
 * des trois, pour que la socket qui appelle `host:create` (HostEditor, sur
 * `/quizzes/:quizId`) soit la MÊME que celle qui appelle ensuite
 * `host:start`/`reveal`/`next`/`skip` (HostLive) — voir la doc de
 * `GameSocketProvider` pour le détail. Ne remonte pas lors d'une navigation
 * `/` → `/quizzes/:id` → `/host/:id` gérée par le routeur (seul un
 * rechargement complet de page le ferait) — un tel rechargement (ou une
 * reprise directe depuis `Home`, qui ne passe jamais par `host:create`)
 * atterrit avec une socket sans autorité hôte, que `HostLive` regagne via
 * `host:reconnect` à son montage (Task 8).
 */
function HostRealtimeLayout() {
  return (
    <GameSocketProvider>
      <Outlet />
    </GameSocketProvider>
  )
}

/**
 * Routeur réel remplaçant le sélecteur de démo du prototype.
 *
 * `/`, `/quizzes/:quizId` et `/host/:sessionId` sont protégées par
 * <RequireAuth> (redirection vers /login sans session, écran de chargement
 * pendant la résolution — pas de flash du contenu protégé). `/login`,
 * `/signup`, `/join`, `/play`, `/screen/:sessionId` et `/credits` restent publiques :
 * joueurs et grand écran sont anonymes, et il faut pouvoir atteindre
 * login/signup sans session.
 *
 * Plan 07 Task 4 : `/` héberge désormais l'accueil hôte (`Home` — liste des
 * quiz + parties récentes) et l'éditeur a déménagé sur `/quizzes/:quizId`
 * (il lit l'id du quiz depuis l'URL au lieu de son ancien état de sélection
 * interne — voir `HostEditor.tsx`). Plan 07 Task 5 : `/sessions/:sessionId`
 * (le rapport de partie) est désormais montée, protégée, en dehors de
 * `HostRealtimeLayout` (elle n'a besoin d'aucune socket partagée — voir le
 * commentaire sur sa route ci-dessous) — le lien que `Home` construisait
 * déjà vers cette route résout enfin vers un écran réel.
 *
 * Pas de route `/podium/:sessionId` : l'événement `podium` n'est diffusé
 * qu'aux sockets déjà membres de la room de session (hôte ou grand écran —
 * voir `game-gateway.ts`), et le contrat ne définit aucun rôle
 * « spectateur » capable de rejoindre cette room à froid. Un montage
 * autonome de cette route n'aurait donc aucune source de données réelle. Le
 * podium est rendu comme une phase de plus, inline, dans `HostLive` et
 * `BigScreen` (qui sont déjà dans la room et reçoivent l'événement) — voir
 * `screens/Podium.tsx`, qui exporte désormais `PodiumView`, un composant de
 * présentation réutilisé par les deux.
 */
export const router = createBrowserRouter([
  {
    element: <AppShell />,
    // Page introuvable (aucune route ne correspond) et erreur levée au rendu : écran maison
    // plutôt que la page de développement de react-router.
    errorElement: <RouteError />,
    children: [
      { path: '/login', element: <Login /> },
      { path: '/signup', element: <Signup /> },
      { path: '/forgot-password', element: <ForgotPassword /> },
      { path: '/reset-password', element: <ResetPassword /> },
      {
        element: <HostRealtimeLayout />,
        children: [
          {
            path: '/',
            element: (
              <RequireAuth>
                <Home />
              </RequireAuth>
            ),
          },
          {
            path: '/quizzes/:quizId',
            element: (
              <RequireAuth>
                <HostEditor />
              </RequireAuth>
            ),
          },
          {
            // Bibliothèque de questions : sous HostRealtimeLayout pour « Jouer maintenant », qui
            // crée la partie sur la socket partagée que `HostLive` reprend ensuite.
            path: '/library',
            element: (
              <RequireAuth>
                <Library />
              </RequireAuth>
            ),
          },
          {
            // Partie de démonstration sans compte : publique, mais sous HostRealtimeLayout, car elle
            // crée la partie sur la socket partagée que `HostLive` reprend ensuite.
            path: '/demo',
            element: <Demo />,
          },
          {
            path: '/host/:sessionId',
            element: (
              // Partie en cours : une nouvelle version des CGU ne la coupe pas (voir RequireAuth).
              // Seul écran protégé ouvert à l'hôte invité de la démonstration.
              <RequireAuth allowPendingTerms allowGuest>
                <SceneRoute scenery={HOST_SCENERY}>
                  <HostLive />
                </SceneRoute>
              </RequireAuth>
            ),
          },
        ],
      },
      {
        // Report screen (Plan 07 Task 5) does NOT need `HostRealtimeLayout`'s
        // shared socket — it's a plain REST read (`getSessionReport`), no
        // `host:*` gateway events involved — so it's mounted as its own
        // protected route rather than nested under that layout.
        path: '/sessions/:sessionId',
        element: (
          <RequireAuth>
            <SessionReport />
          </RequireAuth>
        ),
      },
      {
        // Gestion des workspaces (Slice 3c) — protégée, hors HostRealtimeLayout (aucune socket
        // partagée requise). Le switcher/la création/les membres/les invitations vivent ici.
        path: '/workspace',
        element: (
          <RequireAuth>
            <WorkspaceSettings />
          </RequireAuth>
        ),
      },
      {
        // Mon compte : reste ouvert quand de nouvelles CGU attendent, pour pouvoir partir sans les accepter.
        path: '/account',
        element: (
          <RequireAuth allowPendingTerms>
            <Account />
          </RequireAuth>
        ),
      },
      {
        // Accès API et IA : clés API (et, plus tard, connexion MCP). Protégé, sans socket partagée.
        path: '/access',
        element: (
          <RequireAuth>
            <ApiAccess />
          </RequireAuth>
        ),
      },
      {
        // Consentement d'une application d'IA (OAuth) : le fournisseur y redirige avec la requête signée.
        path: '/oauth/consent',
        element: (
          <RequireAuth>
            <OAuthConsent />
          </RequireAuth>
        ),
      },
      {
        // Acceptation d'invitation (Slice 3c) — PUBLIQUE : l'aperçu ne requiert pas de session (le
        // token est la capacité), et un invité sans compte doit pouvoir voir puis s'inscrire.
        path: '/invitations/:token',
        element: <AcceptInvitation />,
      },
      {
        // Avis laissé depuis l'e-mail du lendemain : PUBLIC, le jeton est la capacité. Pas d'en-tête connecté.
        path: '/avis/:token',
        element: <FeedbackFromEmail />,
      },
      {
        // Confirmation de désinscription des e-mails que Pengou envoie de lui-même : PUBLIQUE, rien n'est appelé avant le clic.
        path: '/desinscription/:token',
        element: <Unsubscribe />,
      },
      {
        path: '/join',
        element: (
          <SceneRoute scenery={JOIN_SCENERY}>
            <Join />
          </SceneRoute>
        ),
      },
      {
        path: '/play',
        element: (
          <SceneRoute>
            <PlayerLive />
          </SceneRoute>
        ),
      },
      { path: '/screen/:sessionId', element: <BigScreen /> },
      // Crédits des questions de la bibliothèque : publics, les mentions de l'interface y renvoient.
      { path: '/credits', element: <Credits /> },
      // Documentation de l'API : publique, pour être lue avant de créer une clé.
      { path: '/docs/api', element: <ApiDocs /> },
    ],
  },
])
