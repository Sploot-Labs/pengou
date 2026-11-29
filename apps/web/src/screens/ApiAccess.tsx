import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { Link } from 'react-router-dom'
import {
  API_KEY_DEFAULT_DURATION_DAYS,
  API_KEY_DURATIONS_DAYS,
  API_KEY_MAX_ACTIVE,
  API_KEY_NAME_MAX,
  SCOPE_LABELS,
  SENSITIVE_SCOPES,
  scopesAllowedForRole,
  type Scope,
} from '@splootlabs/shared/access'
import {
  createApiKey,
  fetchApiKeys,
  fetchConnectedApps,
  revokeApiKey,
  revokeConnectedApp,
  type ApiKey,
  type ConnectedApp,
} from '../api/access'
import { useSession } from '../api/auth'
import { ApiError } from '../api/client'
import { useAuthFeatures } from '../api/features'
import { useWorkspaces } from '../api/workspace-context'
import type { Role } from '../api/workspaces'
import type { WebKey } from '../i18n/catalog'
import { formatDate, t } from '../i18n/t'
import { useT } from '../i18n/useT'
import { AppHeader } from '../ui/AppHeader'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { WorkspaceSwitcher } from '../ui/WorkspaceSwitcher'
import { Button } from '../ui'

type DurationDays = (typeof API_KEY_DURATIONS_DAYS)[number]

// Les textes des constantes ci-dessous sont des clés de traduction : ils passent par `t` à l'affichage.
const DURATION_LABEL: Record<DurationDays, WebKey> = { 30: '30 jours', 90: '90 jours', 365: '1 an' }

/** Précision affichée sous une permission dont le libellé ne dit pas tout ce qu'elle ouvre. */
const SCOPE_HINTS: Partial<Record<Scope, WebKey>> = {
  'media:write': 'Pour illustrer vos questions, 2 Mo au plus par image.',
  'reports:read': 'Scores, réponses et pseudos des joueurs.',
  'workspace:manage': 'Inviter et retirer des membres, changer leur rôle. À réserver à un outil de confiance.',
}

/** Sélections rapides du formulaire : chacune remplace les cases cochées, dans la limite du rôle. */
const PRESETS: readonly { label: WebKey; scopes: readonly Scope[] }[] = [
  { label: 'Lecture seule', scopes: ['quizzes:read', 'library:read', 'reports:read'] },
  { label: 'Création de quiz', scopes: ['quizzes:read', 'quizzes:write', 'library:read', 'media:write'] },
]

/** En deçà de ce nombre de jours, l'échéance d'une clé est mise en avant. */
const EXPIRY_WARNING_DAYS = 14
const DAY_MS = 86_400_000
/** Durée d'affichage du résultat d'une copie. */
const COPY_STATUS_MS = 4000

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : t('Une erreur réseau est survenue.')
}

/** Date seule, dans le format de la langue de l'interface. */
function formatDay(instant: string | number): string {
  return formatDate(new Date(instant))
}

/** Libellé traduit d'une permission ; une permission sensible est signalée à la suite. */
function scopeLabel(scope: Scope): string {
  const label = t(SCOPE_LABELS[scope])
  return SENSITIVE_SCOPES.includes(scope) ? t('{label} (sensible)', { label }) : label
}

/** Minuit, heure locale, du jour qui contient l'instant donné. */
function dayStart(instant: number): number {
  const date = new Date(instant)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

/**
 * Échéance d'une clé : la date, ou le nombre de jours restants quand elle approche. Les jours sont ceux
 * du calendrier : une clé qui expire ce soir expire « aujourd'hui », pas « demain ». L'arrondi absorbe
 * les jours de 23 ou 25 heures des changements d'heure.
 */
function expiryLabel(expiresAt: string, now: number): { text: string; soon: boolean } {
  const days = Math.round((dayStart(new Date(expiresAt).getTime()) - dayStart(now)) / DAY_MS)
  if (days > EXPIRY_WARNING_DAYS) return { text: t('Expire le {date}', { date: formatDay(expiresAt) }), soon: false }
  if (days <= 0) return { text: t("Expire aujourd'hui"), soon: true }
  if (days === 1) return { text: t('Expire demain'), soon: true }
  // Ici `days` vaut au moins 2 : le pluriel est acquis dans les trois langues.
  return { text: t('Expire dans {n} jours', { n: days }), soon: true }
}

/** Vrai pour une adresse de bouclage : seul un assistant installé sur le même ordinateur peut la joindre. */
function isLoopback(address: string): boolean {
  try {
    const { hostname } = new URL(address)
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
  } catch {
    return false
  }
}

/**
 * Écran « Accès API et IA » : deux façons de laisser un outil agir dans l'espace actif. Un assistant IA
 * se connecte par MCP (adresse à copier, étapes par assistant, applications déjà autorisées) ; un script
 * utilise une clé API (liste, création, révocation).
 * Les droits réels restent décidés par le serveur à chaque requête ; l'écran se contente de ne pas
 * proposer ce que le rôle de l'utilisateur ne permettrait pas.
 */
export function ApiAccess() {
  useT()
  const { tenancyMode, workspaces, active } = useWorkspaces()
  const { apiKeysEnabled, mcpEnabled, mcpUrl, loading, failed } = useAuthFeatures()
  // En mono-espace il n'y a pas d'espace actif : on prend le rôle du seul espace connu, et à défaut
  // `member`, pour ne jamais proposer la permission sensible par erreur.
  const role: Role = (tenancyMode === 'single' ? workspaces[0]?.role : active?.role) ?? 'member'
  const spaceKey = active?.tenantId ?? 'single'

  return (
    <div className="ab-shell">
      <AppHeader actions={tenancyMode === 'multi' ? <WorkspaceSwitcher /> : undefined} />
      <main className="ab-shell__main" id="contenu-principal" tabIndex={-1}>
        <section className="home-hero access-hero">
          <div>
            <h1>{t('Accès API et IA')}</h1>
            {active && (
              <p className="home-hero__sub">
                {t('Espace :')} <strong>{active.name}</strong>
              </p>
            )}
          </div>
          <Link className="ab-button ab-button--ghost" to="/">
            {t('← Accueil')}
          </Link>
        </section>

        {/* Tant que le serveur n'a pas dit ce qu'il propose, l'écran n'affirme rien : ni que tout est
            désactivé, ni l'inverse. */}
        {loading ? (
          <p role="status">{t('Chargement…')}</p>
        ) : failed ? (
          <div className="ab-empty-state">
            <p role="alert">{t("Le serveur n'a pas pu être joint. Vos accès ne sont pas modifiés.")}</p>
            <Button variant="primary" type="button" onClick={() => window.location.reload()}>
              {t('Réessayer')}
            </Button>
          </div>
        ) : mcpEnabled || apiKeysEnabled ? (
          <>
            <p className="access-lead">
              {mcpEnabled && apiKeysEnabled
                ? t(
                    'Deux façons de laisser un outil préparer vos quiz et lire vos rapports dans cet espace : un assistant IA à qui vous parlez, ou une clé pour vos propres scripts.',
                  )
                : mcpEnabled
                  ? t('Laissez un assistant IA préparer vos quiz et lire vos rapports dans cet espace.')
                  : t('Laissez vos propres scripts préparer vos quiz et lire vos rapports dans cet espace.')}
            </p>
            <div className="access-doors">
              {/* La clé remonte chaque volet au changement d'espace : listes, formulaire et secret repartent de zéro. */}
              {mcpEnabled && <AssistantDoor key={`apps-${spaceKey}`} address={mcpUrl ?? null} />}
              {apiKeysEnabled && <ApiKeysDoor key={spaceKey} role={role} />}
            </div>
          </>
        ) : (
          <p className="ab-empty-state">
            {t(
              "L'accès par assistant IA et par clé API n'est pas activé sur cette instance. Son administrateur peut l'activer dans la configuration du serveur.",
            )}
          </p>
        )}
      </main>
    </div>
  )
}

/**
 * Valeur à copier (adresse, commande, clé) : le texte reste sélectionnable à la main, et la zone
 * d'annonce existe dès le rendu pour que le résultat de la copie soit lu par un lecteur d'écran.
 */
function CopyBlock({
  value,
  label,
  copyLabel,
  copiedLabel,
  failedLabel,
  stacked = false,
}: {
  value: string
  label?: string
  /** Valeur longue (commande, clé) : le bouton passe sous le texte au lieu de s'étirer à côté. */
  stacked?: boolean
  copyLabel: string
  copiedLabel: string
  failedLabel: string
}) {
  const [status, setStatus] = useState<string | null>(null)

  // Le résultat s'efface après quelques secondes : une copie suivante change de nouveau le contenu de
  // la zone d'annonce, et un lecteur d'écran la relit.
  useEffect(() => {
    if (!status) return
    const timer = window.setTimeout(() => setStatus(null), COPY_STATUS_MS)
    return () => window.clearTimeout(timer)
  }, [status])

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setStatus(copiedLabel)
    } catch {
      setStatus(failedLabel)
    }
  }

  return (
    <div className={stacked ? 'access-copy access-copy--stacked' : 'access-copy'}>
      {label && <p className="access-copy__label">{label}</p>}
      <div className="access-copy__row">
        <code className="access-copy__value">{value}</code>
        <Button variant="primary" type="button" onClick={() => void copy()}>
          {copyLabel}
        </Button>
      </div>
      <p className="access-copy__status" role="status">
        {status}
      </p>
    </div>
  )
}

/** Permissions d'une clé ou d'une application, avec les libellés de l'écran de consentement. */
function ScopeList({ scopes }: { scopes: Scope[] }) {
  useT()
  return (
    <ul className="access-scopes">
      {scopes.map((s) => (
        <li key={s} className={SENSITIVE_SCOPES.includes(s) ? 'access-scopes__item--sensitive' : undefined}>
          {scopeLabel(s)}
        </li>
      ))}
    </ul>
  )
}

type AssistantId = 'claude' | 'claude-code' | 'other'

/** `name` : nom propre, affiché tel quel. Sans nom, l'onglet porte le libellé traduit « Autre assistant ». */
const ASSISTANTS: readonly { id: AssistantId; name?: string }[] = [
  { id: 'claude', name: 'Claude' },
  { id: 'claude-code', name: 'Claude Code' },
  { id: 'other' },
]

const LAST_STEP: WebKey =
  "Pengou s'ouvre dans votre navigateur : connectez-vous, puis choisissez les permissions à accorder, et l'espace de travail si vous en avez plusieurs."

/** Étapes de connexion, propres à chaque assistant. La dernière est la même partout : l'accord se donne dans Pengou. */
function AssistantSteps({ assistant, address }: { assistant: AssistantId; address: string }) {
  useT()
  if (assistant === 'claude-code') {
    return (
      <ol className="access-steps">
        <li>
          {t('Dans un terminal, lancez cette commande :')}
          <CopyBlock
            value={`claude mcp add --transport http --scope user pengou ${address}`}
            copyLabel={t('Copier la commande')}
            copiedLabel={t('Commande copiée')}
            failedLabel={t('Copie impossible, sélectionnez et copiez la commande manuellement.')}
            stacked
          />
        </li>
        <li>
          {t('Dans Claude Code, tapez')} <code className="code-inline">/mcp</code>
          {t(', choisissez')} <code className="code-inline">pengou</code>
          {t(", puis lancez l'authentification.")}
        </li>
        <li>{t(LAST_STEP)}</li>
      </ol>
    )
  }
  if (assistant === 'claude') {
    return (
      <ol className="access-steps">
        <li>{t('Dans les paramètres de Claude, ouvrez « Connecteurs » et ajoutez un connecteur personnalisé.')}</li>
        <li>{t("Nommez-le Pengou et collez l'adresse ci-dessus. Aucun identifiant n'est à saisir.")}</li>
        <li>{t(LAST_STEP)}</li>
      </ol>
    )
  }
  return (
    <ol className="access-steps">
      <li>
        {t(
          'Dans les réglages de votre assistant, cherchez les connecteurs ou les serveurs MCP, et ajoutez un serveur distant.',
        )}
      </li>
      <li>{t("Collez l'adresse ci-dessus. Aucun identifiant n'est à saisir.")}</li>
      <li>{t(LAST_STEP)}</li>
      <li>
        {t(
          "Si l'ajout échoue avant même cette étape, votre assistant a peut-être besoin d'enregistrer lui-même son application : l'administrateur de l'instance peut l'autoriser (enregistrement dynamique des clients).",
        )}
      </li>
    </ol>
  )
}

/** `address` : adresse canonique annoncée par le serveur, jamais déduite de l'origine de la page. */
function AssistantDoor({ address }: { address: string | null }) {
  useT()
  const [assistant, setAssistant] = useState<AssistantId>('claude')
  const tabsId = useId()

  // Onglets : flèches, Début et Fin déplacent la sélection et le focus, comme le veut le motif ARIA.
  function onTabKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    const index = ASSISTANTS.findIndex((a) => a.id === assistant)
    const next =
      e.key === 'ArrowRight'
        ? (index + 1) % ASSISTANTS.length
        : e.key === 'ArrowLeft'
          ? (index - 1 + ASSISTANTS.length) % ASSISTANTS.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? ASSISTANTS.length - 1
              : -1
    if (next < 0) return
    e.preventDefault()
    setAssistant(ASSISTANTS[next].id)
    document.getElementById(`${tabsId}-tab-${ASSISTANTS[next].id}`)?.focus()
  }

  return (
    <section className="access-door" aria-labelledby="mcp-connect-heading">
      <header className="access-door__head">
        <h2 id="mcp-connect-heading">{t('Connecter un assistant IA')}</h2>
        <p>
          {t(
            "Votre assistant crée et modifie vos quiz, pioche dans la bibliothèque et lit vos rapports de partie, à votre demande. Il n'agit que dans l'espace que vous choisissez en l'autorisant, avec les permissions que vous lui accordez.",
          )}
        </p>
      </header>

      {address && (
        <>
          <CopyBlock
            value={address}
            label={t('Adresse du connecteur')}
            copyLabel={t("Copier l'adresse")}
            copiedLabel={t('Adresse copiée')}
            failedLabel={t("Copie impossible, sélectionnez et copiez l'adresse manuellement.")}
          />
          {isLoopback(address) && (
            <p className="access-note">
              {t("Cette adresse est locale : seul un assistant installé sur cet ordinateur peut s'y connecter.")}
            </p>
          )}

          <div className="access-block">
            <h3 id={`${tabsId}-label`}>{t("Comment l'ajouter")}</h3>
            <div role="tablist" aria-labelledby={`${tabsId}-label`} className="access-tabs">
              {ASSISTANTS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  role="tab"
                  id={`${tabsId}-tab-${a.id}`}
                  className="access-tabs__tab"
                  aria-selected={assistant === a.id}
                  aria-controls={`${tabsId}-panel`}
                  tabIndex={assistant === a.id ? 0 : -1}
                  onClick={() => setAssistant(a.id)}
                  onKeyDown={onTabKeyDown}
                >
                  {a.name ?? t('Autre assistant')}
                </button>
              ))}
            </div>
            {/* Les étapes de Claude et des autres assistants ne contiennent aucun élément focalisable : le
                panneau reçoit lui-même le focus, pour être lu à la suite des onglets. */}
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: motif des onglets, panneau focalisable. */}
            <div role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-tab-${assistant}`} tabIndex={0}>
              <AssistantSteps assistant={assistant} address={address} />
            </div>
          </div>
        </>
      )}

      <ConnectedApps />

      {address && (
        <div className="access-block">
          <h3>{t('Exemples de demandes')}</h3>
          {/* `\u00a0` : espace insécable du français, dans les guillemets et avant le point d'interrogation. */}
          <ul className="access-examples">
            <li>{t('«\u00a0Crée un quiz de dix questions sur le système solaire pour des élèves de CM2.\u00a0»')}</li>
            <li>
              {t("«\u00a0Ajoute au quiz Culture générale cinq questions d'histoire tirées de la bibliothèque.\u00a0»")}
            </li>
            <li>
              {t('«\u00a0Quelles questions ont posé le plus de difficultés lors de ma dernière partie\u00a0?\u00a0»')}
            </li>
          </ul>
        </div>
      )}
    </section>
  )
}

function ConnectedApps() {
  useT()
  const [apps, setApps] = useState<ConnectedApp[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [revokeTarget, setRevokeTarget] = useState<ConnectedApp | null>(null)
  const [revoking, setRevoking] = useState(false)
  const [revokeError, setRevokeError] = useState<string | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)

  const load = useCallback(() => {
    setLoading(true)
    setError(null)
    fetchConnectedApps()
      .then((r) => setApps(r.apps))
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function confirmRevoke() {
    if (!revokeTarget) return
    setRevoking(true)
    setRevokeError(null)
    try {
      await revokeConnectedApp(revokeTarget.id)
      setRevokeTarget(null)
      load()
      // La ligne révoquée disparaît avec son bouton : le focus va au titre de la liste, pas à la page.
      headingRef.current?.focus()
    } catch (err) {
      setRevokeError(errorMessage(err))
    } finally {
      setRevoking(false)
    }
  }

  return (
    <div className="access-block">
      <h3 id="connected-apps-heading" tabIndex={-1} ref={headingRef}>
        {t('Applications connectées')}
      </h3>

      {loading ? (
        <p role="status">{t('Chargement des applications…')}</p>
      ) : error ? (
        <div className="access-empty">
          <p role="alert">{error}</p>
          <Button variant="primary" onClick={load}>
            {t('Réessayer')}
          </Button>
        </div>
      ) : apps.length === 0 ? (
        <p className="access-empty">
          {t(
            'Aucune application connectée à cet espace. Une fois votre accord donné, votre assistant apparaîtra ici, et vous pourrez lui retirer son accès à tout moment.',
          )}
        </p>
      ) : (
        <ul className="access-items" aria-labelledby="connected-apps-heading">
          {apps.map((a) => (
            <li key={a.id} className="access-item">
              <div className="access-item__head">
                <div>
                  {/* Nom choisi par le client : entre les guillemets de la langue, isolé du sens d'écriture
                      des mots voisins. */}
                  <p className="access-item__title">
                    {t('« ')}
                    <bdi>{a.clientName}</bdi>
                    {t(' »')}
                  </p>
                  {/* Hôte de l'identifiant du client, vérifié par Pengou : jamais une adresse que le client déclare. */}
                  {a.clientHost && <p className="access-item__sub">{a.clientHost}</p>}
                </div>
                <Button
                  variant="ghost"
                  type="button"
                  aria-label={t("Révoquer l'application « {name} »", { name: a.clientName })}
                  onClick={() => {
                    setRevokeError(null)
                    setRevokeTarget(a)
                  }}
                >
                  {t('Révoquer')}
                </Button>
              </div>
              <ScopeList scopes={a.scopes} />
              <p className="access-item__meta">
                <span>{t('Autorisée le {date}', { date: formatDay(a.createdAt) })}</span>
              </p>
            </li>
          ))}
        </ul>
      )}

      {revokeTarget && (
        <ConfirmDialog
          id="connected-app-revoke"
          title={t('Révoquer cette application ?')}
          description={t(
            "L'application « {name} » perdra immédiatement son accès à cet espace. Cette action est définitive.",
            { name: revokeTarget.clientName },
          )}
          confirmLabel={t('Révoquer')}
          pendingLabel={t('Révocation…')}
          pending={revoking}
          error={revokeError}
          onConfirm={() => void confirmRevoke()}
          onCancel={() => setRevokeTarget(null)}
        />
      )}
    </div>
  )
}

function ApiKeysDoor({ role }: { role: Role }) {
  useT()
  const { user } = useSession()
  const { mailEnabled } = useAuthFeatures()
  const [keys, setKeys] = useState<ApiKey[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [created, setCreated] = useState<{ name: string; secret: string } | null>(null)
  const [revokeTarget, setRevokeTarget] = useState<ApiKey | null>(null)
  const [revoking, setRevoking] = useState(false)
  const [revokeError, setRevokeError] = useState<string | null>(null)
  const createRef = useRef<HTMLButtonElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  // Le bouton « Créer une clé » disparaît pendant la saisie et l'affichage du secret : à leur fermeture,
  // le focus lui revient au lieu de retomber en haut de la page. S'il n'est plus proposé (dix clés
  // actives), le focus va au titre de la liste.
  const [refocusCreate, setRefocusCreate] = useState(false)
  // Lu une fois au montage : le rendu doit rester pur, et l'échéance se compte en jours.
  const [now] = useState(() => Date.now())

  const load = useCallback(() => {
    setLoading(true)
    setError(null)
    fetchApiKeys()
      .then((r) => setKeys(r.keys))
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!refocusCreate) return
    ;(createRef.current ?? headingRef.current)?.focus()
    setRefocusCreate(false)
  }, [refocusCreate])

  // Le serveur exige une adresse confirmée dès que l'envoi d'e-mails est actif.
  const needsVerification = mailEnabled && user?.emailVerified === false
  const limitReached = !loading && !error && keys.length >= API_KEY_MAX_ACTIVE
  const canOpenForm = !needsVerification && !limitReached && !formOpen && !created

  async function confirmRevoke() {
    if (!revokeTarget) return
    setRevoking(true)
    setRevokeError(null)
    try {
      await revokeApiKey(revokeTarget.id)
      setRevokeTarget(null)
      load()
      // La ligne révoquée disparaît avec son bouton : le focus va au titre de la liste, pas à la page.
      headingRef.current?.focus()
    } catch (err) {
      setRevokeError(errorMessage(err))
    } finally {
      setRevoking(false)
    }
  }

  return (
    <section className="access-door" aria-labelledby="api-keys-heading">
      <header className="access-door__head">
        <h2 id="api-keys-heading">{t('Clés API')}</h2>
        <p>
          {t(
            "Pour vos scripts et vos outils d'automatisation. Une clé agit en votre nom dans cet espace, avec les seules permissions que vous cochez.",
          )}{' '}
          <Link to="/docs/api">{t("Lire la documentation de l'API")}</Link>
        </p>
      </header>

      {created && (
        <SecretPanel
          name={created.name}
          secret={created.secret}
          onClose={() => {
            setCreated(null)
            setRefocusCreate(true)
          }}
        />
      )}

      {formOpen && !needsVerification && (
        <NewKeyForm
          role={role}
          onCancel={() => {
            setFormOpen(false)
            setRefocusCreate(true)
          }}
          onCreated={(result) => {
            setFormOpen(false)
            setCreated(result)
            load()
          }}
        />
      )}

      <div className="access-block">
        <div className="access-block__head">
          <h3 id="api-keys-list-heading" tabIndex={-1} ref={headingRef}>
            {t('Vos clés')}
          </h3>
          {canOpenForm && (
            <Button variant="primary" type="button" ref={createRef} onClick={() => setFormOpen(true)}>
              {t('Créer une clé')}
            </Button>
          )}
        </div>
        {needsVerification && (
          <p className="access-note">{t('Confirmez votre adresse e-mail pour créer une clé API.')}</p>
        )}
        {limitReached && (
          <p className="access-note">
            {t('Vous avez {max} clés actives dans cet espace, le maximum. Révoquez-en une pour en créer une autre.', {
              max: API_KEY_MAX_ACTIVE,
            })}
          </p>
        )}

        {loading ? (
          <p role="status">{t('Chargement des clés…')}</p>
        ) : error ? (
          <div className="access-empty">
            <p role="alert">{error}</p>
            <Button variant="primary" onClick={load}>
              {t('Réessayer')}
            </Button>
          </div>
        ) : keys.length === 0 ? (
          <p className="access-empty">
            {t("Aucune clé API pour le moment. Créez-en une pour appeler l'API depuis un script.")}
          </p>
        ) : (
          <ul className="access-items" aria-labelledby="api-keys-list-heading">
            {keys.map((k) => {
              const expiry = expiryLabel(k.expiresAt, now)
              return (
                <li key={k.id} className="access-item">
                  <div className="access-item__head">
                    <div>
                      <p className="access-item__title">{k.name}</p>
                      <p className="access-item__sub access-item__sub--mono">{k.start}…</p>
                    </div>
                    <Button
                      variant="ghost"
                      type="button"
                      aria-label={t('Révoquer la clé {name}', { name: k.name })}
                      onClick={() => {
                        setRevokeError(null)
                        setRevokeTarget(k)
                      }}
                    >
                      {t('Révoquer')}
                    </Button>
                  </div>
                  <ScopeList scopes={k.scopes} />
                  <p className="access-item__meta">
                    <span>{t('Créée le {date}', { date: formatDay(k.createdAt) })}</span>
                    <span className={expiry.soon ? 'access-item__meta--soon' : undefined}>{expiry.text}</span>
                    <span>
                      {k.lastUsedAt
                        ? t('Dernière utilisation le {date}', { date: formatDay(k.lastUsedAt) })
                        : t('Jamais utilisée')}
                    </span>
                  </p>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {revokeTarget && (
        <ConfirmDialog
          id="api-key-revoke"
          title={t('Révoquer cette clé ?')}
          description={t('La clé « {name} » cessera immédiatement de fonctionner. Cette action est définitive.', {
            name: revokeTarget.name,
          })}
          confirmLabel={t('Révoquer')}
          pendingLabel={t('Révocation…')}
          pending={revoking}
          error={revokeError}
          onConfirm={() => void confirmRevoke()}
          onCancel={() => setRevokeTarget(null)}
        />
      )}
    </section>
  )
}

function SecretPanel({ name, secret, onClose }: { name: string; secret: string; onClose: () => void }) {
  useT()
  const warningRef = useRef<HTMLParagraphElement>(null)

  // Le formulaire vient de disparaître : sans cela, le focus tomberait sur la page. L'avertissement,
  // en alerte et focalisé, est annoncé, et la touche Tab mène ensuite au bouton de copie.
  useEffect(() => {
    warningRef.current?.focus()
  }, [])

  return (
    <div className="access-secret">
      <h3>
        {t('Clé « ')}
        <bdi>{name}</bdi>
        {t(' » créée')}
      </h3>
      <p className="access-secret__warning" role="alert" tabIndex={-1} ref={warningRef}>
        {t('Cette clé ne sera plus affichée. Copiez-la maintenant.')}
      </p>
      <CopyBlock
        value={secret}
        copyLabel={t('Copier la clé')}
        copiedLabel={t('Clé copiée')}
        failedLabel={t('Copie impossible, sélectionnez et copiez la clé manuellement.')}
        stacked
      />
      <div className="access-block">
        <h4>{t('Premier essai')}</h4>
        {/* La clé n'est pas écrite dans la commande : lancée telle quelle, elle resterait dans
            l'historique du terminal. */}
        <p>
          {t("Placez la clé dans la variable d'environnement")} <code className="code-inline">PENGOU_KEY</code>{' '}
          {t(
            "de votre terminal, puis lancez cette commande. Elle affiche votre compte, l'espace de la clé et ses permissions.",
          )}
        </p>
        <CopyBlock
          value={`curl ${window.location.origin}/api/whoami -H "Authorization: Bearer $PENGOU_KEY"`}
          copyLabel={t("Copier la commande d'essai")}
          copiedLabel={t('Commande copiée')}
          failedLabel={t('Copie impossible, sélectionnez et copiez la commande manuellement.')}
          stacked
        />
        <p>
          {/* Nouvel onglet : suivre le lien dans celui-ci fermerait ce cadre, et la clé serait perdue. */}
          {t('La suite est dans la')}{' '}
          <a href="/docs/api" target="_blank" rel="noreferrer">
            {t("documentation de l'API (nouvel onglet)")}
          </a>
          .
        </p>
      </div>
      <div className="access-actions">
        <Button variant="ghost" type="button" onClick={onClose}>
          {t("J'ai copié la clé")}
        </Button>
      </div>
    </div>
  )
}

function Field({
  label,
  htmlFor,
  error,
  children,
}: {
  label: string
  htmlFor: string
  error?: string | null
  children: ReactNode
}) {
  return (
    <div className="host-field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {error && (
        <p className="access-field-error" id={`${htmlFor}-error`}>
          {error}
        </p>
      )}
    </div>
  )
}

function NewKeyForm({
  role,
  onCancel,
  onCreated,
}: {
  role: Role
  onCancel: () => void
  onCreated: (created: { name: string; secret: string }) => void
}) {
  useT()
  const [name, setName] = useState('')
  const [scopes, setScopes] = useState<Scope[]>([])
  const [durationDays, setDurationDays] = useState<DurationDays>(API_KEY_DEFAULT_DURATION_DAYS as DurationDays)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Les oublis ne sont signalés qu'après une tentative : un formulaire qui vient de s'ouvrir n'est pas en faute.
  const [submitted, setSubmitted] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)
  const firstScopeRef = useRef<HTMLInputElement>(null)
  const [expiresOn] = useState(() => Date.now())

  // Le formulaire s'ouvre à la place du bouton qui l'a demandé : le focus va au premier champ.
  useEffect(() => {
    nameRef.current?.focus()
  }, [])

  const allowed = scopesAllowedForRole(role)
  const trimmed = name.trim()
  const nameError = submitted && trimmed.length === 0 ? t('Donnez un nom à la clé.') : null
  const scopesError = submitted && scopes.length === 0 ? t('Cochez au moins une permission.') : null

  function toggle(scope: Scope, checked: boolean) {
    setScopes((current) => (checked ? [...current, scope] : current.filter((s) => s !== scope)))
  }

  function presetScopes(preset: readonly Scope[]): Scope[] {
    return allowed.filter((s) => preset.includes(s))
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    setSubmitted(true)
    // Le bouton reste actif pour que l'oubli soit nommé : le focus va au premier champ à corriger.
    if (trimmed.length === 0) {
      nameRef.current?.focus()
      return
    }
    if (scopes.length === 0) {
      firstScopeRef.current?.focus()
      return
    }
    setPending(true)
    setError(null)
    try {
      const result = await createApiKey({ name: trimmed, scopes, durationDays })
      onCreated({ name: trimmed, secret: result.secret })
    } catch (err) {
      setError(errorMessage(err))
      setPending(false)
    }
  }

  return (
    <form
      className="access-form"
      onSubmit={(e) => void handleSubmit(e)}
      noValidate
      aria-labelledby="api-key-form-title"
    >
      <h3 id="api-key-form-title">{t('Nouvelle clé')}</h3>
      {error && (
        <p className="join-error" role="alert">
          {error}
        </p>
      )}
      <Field label={t('Nom de la clé')} htmlFor="api-key-name" error={nameError}>
        <input
          id="api-key-name"
          ref={nameRef}
          type="text"
          value={name}
          maxLength={API_KEY_NAME_MAX}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('Ex. Script de rapports')}
          aria-invalid={nameError ? true : undefined}
          aria-describedby={nameError ? 'api-key-name-error' : undefined}
        />
      </Field>

      <fieldset
        className="host-field access-form__scopes"
        aria-describedby={scopesError ? 'api-key-scopes-error' : undefined}
      >
        <legend>{t('Permissions')}</legend>
        <div className="access-presets">
          <span className="access-presets__label">{t('Sélection rapide')}</span>
          {PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="access-presets__button"
              onClick={() => setScopes(presetScopes(preset.scopes))}
            >
              {t(preset.label)}
            </button>
          ))}
        </div>
        {allowed.map((scope, index) => (
          <label key={scope} className="access-check">
            <input
              type="checkbox"
              ref={index === 0 ? firstScopeRef : undefined}
              checked={scopes.includes(scope)}
              onChange={(e) => toggle(scope, e.target.checked)}
              aria-labelledby={`api-key-scope-label-${index}`}
              // La première case reçoit le focus quand aucune permission n'est cochée : l'oubli la décrit.
              aria-describedby={
                [
                  SCOPE_HINTS[scope] ? `api-key-scope-hint-${index}` : null,
                  index === 0 && scopesError ? 'api-key-scopes-error' : null,
                ]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
            />
            <span>
              {/* Le nom accessible de la case est ce libellé seul ; la précision en est la description. */}
              <span id={`api-key-scope-label-${index}`}>{scopeLabel(scope)}</span>
              {SCOPE_HINTS[scope] && (
                <span className="access-check__hint" id={`api-key-scope-hint-${index}`}>
                  {t(SCOPE_HINTS[scope])}
                </span>
              )}
            </span>
          </label>
        ))}
        {scopesError && (
          <p className="access-field-error" id="api-key-scopes-error">
            {scopesError}
          </p>
        )}
      </fieldset>

      <fieldset className="host-field" aria-describedby="api-key-expiry-help">
        <legend>{t('Durée de validité')}</legend>
        <div className="access-durations">
          {API_KEY_DURATIONS_DAYS.map((d) => (
            <label key={d} className="access-durations__option">
              <input
                type="radio"
                name="api-key-duration"
                value={d}
                checked={durationDays === d}
                onChange={() => setDurationDays(d)}
              />
              <span>{t(DURATION_LABEL[d])}</span>
            </label>
          ))}
        </div>
        <p className="host-field__help" id="api-key-expiry-help">
          {t('La clé expirera le {date}.', { date: formatDay(expiresOn + durationDays * DAY_MS) })}
        </p>
      </fieldset>

      <div className="access-actions">
        <Button variant="primary" type="submit" disabled={pending}>
          {pending ? t('Création…') : t('Créer la clé')}
        </Button>
        <Button variant="ghost" type="button" onClick={onCancel} disabled={pending}>
          {t('Annuler')}
        </Button>
      </div>
    </form>
  )
}
