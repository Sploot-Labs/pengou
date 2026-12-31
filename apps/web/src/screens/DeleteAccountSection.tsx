import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { pluralCategory } from '@splootlabs/shared/i18n'
import {
  deleteAccount,
  deletionBlockers,
  fetchDeletionPlan,
  PASSWORD_NOT_SET,
  WRONG_PASSWORD,
  type AccountDeletionInput,
  type AccountDeletionPlan,
  type AccountSpace,
  type ContentCount,
} from '../api/account'
import { ApiError } from '../api/client'
import { useAuthFeatures } from '../api/features'
import { useT } from '../i18n/useT'
import { Button } from '../ui'
import { ConfirmDialog } from '../ui/ConfirmDialog'

interface FieldErrors {
  /** Espaces sans nouveau propriétaire désigné. */
  successors: string[]
  password: string | null
}

const NO_ERRORS: FieldErrors = { successors: [], password: null }

const isWiped = (space: AccountSpace) => space.outcome === 'delete' || space.outcome === 'empty'

/** Choix encore valables : l'espace attend toujours un propriétaire et le membre désigné y est toujours. */
function keepValidSuccessors(chosen: Record<string, string>, plan: AccountDeletionPlan): Record<string, string> {
  return Object.fromEntries(
    plan.spaces
      .filter((space) => space.outcome === 'choose')
      .map((space) => [space.tenantId, chosen[space.tenantId]])
      .filter(([tenantId, userId]) =>
        plan.spaces.some((s) => s.tenantId === tenantId && s.candidates.some((member) => member.userId === userId)),
      ),
  )
}

/**
 * Suppression du compte (« Mon compte »). L'écran annonce ce qui part et ce qui reste d'après
 * `GET /api/account/deletion`, seule route lue ici : les autres sont fermées tant que des CGU attendent.
 * Le serveur recalcule tout et refuse d'effacer un espace que l'écran n'avait pas annoncé ; le
 * récapitulatif est alors relu, et rien ne repart sans une nouvelle confirmation.
 */
export function DeleteAccountSection() {
  const { t, tc, tp, lang } = useT()
  const { mailEnabled, loading: featuresLoading, failed: featuresFailed } = useAuthFeatures()
  const [plan, setPlan] = useState<AccountDeletionPlan | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [successors, setSuccessors] = useState<Record<string, string>>({})
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<FieldErrors>(NO_ERRORS)
  /** Refus sans champ en cause. Un objet : le même message affiché deux fois reprend le focus. */
  const [notice, setNotice] = useState<{ message: string } | null>(null)
  /** Demande figée à l'ouverture du dialogue, donc tirée du récapitulatif que la personne a lu. */
  const [request, setRequest] = useState<AccountDeletionInput | null>(null)
  const [pending, setPending] = useState(false)

  const formRef = useRef<HTMLFormElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const noticeRef = useRef<HTMLParagraphElement>(null)
  const focusInvalid = useRef(false)

  const load = useCallback(async () => {
    // L'ancien récapitulatif disparaît pendant la lecture : on ne confirme jamais sur un écran périmé.
    setPlan(null)
    setLoadError(null)
    try {
      const next = await fetchDeletionPlan()
      setSuccessors((chosen) => keepValidSuccessors(chosen, next))
      setPlan(next)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        window.location.replace('/login')
        return
      }
      setLoadError(err instanceof ApiError ? err.message : t('Une erreur réseau est survenue. Réessayez.'))
    }
  }, [t])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (notice) noticeRef.current?.focus()
  }, [notice])

  // Après l'affichage des erreurs, et après que le dialogue fermé a rendu le focus au bouton.
  useEffect(() => {
    if (!focusInvalid.current) return
    focusInvalid.current = false
    if (errors !== NO_ERRORS) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [errors])

  function refuseFields(next: FieldErrors) {
    focusInvalid.current = true
    setErrors(next)
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!plan) return
    setNotice(null)
    const missing = plan.spaces.filter((s) => s.outcome === 'choose' && !successors[s.tenantId]).map((s) => s.tenantId)
    if (missing.length > 0 || password === '') {
      refuseFields({ successors: missing, password: password === '' ? t('Mot de passe requis.') : null })
      return
    }
    setErrors(NO_ERRORS)
    setRequest({ password, confirmedWipes: plan.spaces.filter(isWiped).map((s) => s.tenantId), successors })
  }

  function handleRetry() {
    // Le bouton disparaît pendant la lecture : sans cela, le focus se perdrait.
    headingRef.current?.focus()
    void load()
  }

  /**
   * Quitte la page une fois le compte ou la session disparus, sans garder le mot de passe en mémoire ni
   * cette page dans l'historique. Le dialogue reste verrouillé jusqu'au rechargement complet, qui repart
   * sans session, espace ni socket.
   */
  function leaveTo(path: string) {
    setPassword('')
    setRequest((prev) => prev && { ...prev, password: '' })
    window.location.replace(path)
  }

  async function handleConfirm() {
    if (!request) return
    setPending(true)
    try {
      await deleteAccount(request)
    } catch (err) {
      const blockers = deletionBlockers(err)
      // Session finie, ou compte déjà supprimé depuis un autre onglet : plus rien à faire ici.
      if ((err instanceof ApiError && err.status === 401) || blockers?.length === 0) {
        leaveTo('/login')
        return
      }
      setPending(false)
      setRequest(null)
      if (!(err instanceof ApiError)) {
        setNotice({ message: t('Une erreur réseau est survenue. Réessayez.') })
        return
      }
      setPassword('')
      if (err.code === WRONG_PASSWORD) {
        refuseFields({ successors: [], password: err.message })
        return
      }
      setNotice({
        message: blockers?.includes('plan-changed')
          ? t('Vos espaces ont changé. Relisez le récapitulatif avant de confirmer.')
          : err.message,
      })
      if (blockers || err.code === PASSWORD_NOT_SET) void load()
      return
    }
    leaveTo('/login?compte-supprime=1')
  }

  /** « 12 quiz, 30 parties ». « quiz » est invariable en français, pas en anglais, d'où le contexte. */
  function contentOf({ quizzes: n, sessions }: ContentCount): string {
    const quizzes = pluralCategory(lang, n) === 'one' ? tc('{n} quiz', 'one', { n }) : t('{n} quiz', { n })
    return `${quizzes}, ${tp(sessions, '{n} partie', '{n} parties')}`
  }

  const contentOfSpace = (space: AccountSpace) => contentOf({ quizzes: space.quizCount, sessions: space.sessionCount })
  const isEmpty = ({ quizzes, sessions }: ContentCount) => quizzes + sessions === 0

  const wiped = plan?.spaces.filter(isWiped) ?? []
  const kept = plan?.spaces.filter((s) => !isWiped(s) && s.quizCount + s.sessionCount > 0) ?? []
  const leftKept = plan && !isEmpty(plan.leftContent.kept) ? plan.leftContent.kept : null
  const leftDeleted = plan && !isEmpty(plan.leftContent.deleted) ? plan.leftContent.deleted : null
  const toHandOver = plan?.spaces.filter((s) => s.outcome === 'choose') ?? []
  const blocked = plan !== null && (plan.liveSessions.length > 0 || plan.signupClosed)

  return (
    <section className="account-section" aria-labelledby="account-delete-heading">
      <h2 id="account-delete-heading" tabIndex={-1} ref={headingRef}>
        {t('Supprimer mon compte')}
      </h2>

      {notice && (
        <p className="join-error" role="alert" tabIndex={-1} ref={noticeRef}>
          {notice.message}
        </p>
      )}

      {!plan && !loadError && <p role="status">{t('Chargement du récapitulatif…')}</p>}
      {loadError && (
        <>
          <p className="join-error" role="alert">
            {loadError}
          </p>
          <Button variant="ghost" type="button" onClick={handleRetry}>
            {t('Réessayer')}
          </Button>
        </>
      )}

      {plan && (
        <>
          <div className="account-recap">
            <h3 id="account-removed-heading">{t('Supprimés')}</h3>
            <ul aria-labelledby="account-removed-heading">
              <li>
                {t(
                  'Votre compte, vos avis, vos clés API, vos applications connectées et les invitations que vous avez envoyées',
                )}
              </li>
              {wiped.map((space) => (
                <li key={space.tenantId}>
                  {space.outcome === 'delete'
                    ? t("L'espace « {name} » ({content}) avec tout son contenu, images comprises", {
                        name: space.name,
                        content: contentOfSpace(space),
                      })
                    : t('Tout le contenu de cet espace ({content}), images comprises', {
                        content: contentOfSpace(space),
                      })}
                </li>
              ))}
              {leftDeleted && (
                <li>
                  {t("Dans des espaces que vous avez quittés et qui n'ont plus aucun membre : {content}", {
                    content: contentOf(leftDeleted),
                  })}
                </li>
              )}
            </ul>
            {!plan.signupClosed && wiped.some((space) => space.outcome === 'empty') && (
              <p>{t("L'espace demeure, vide. La prochaine personne qui s'inscrira en deviendra propriétaire.")}</p>
            )}
          </div>

          {(kept.length > 0 || leftKept) && (
            <div className="account-recap">
              <h3 id="account-kept-heading">{t("Conservés par l'équipe")}</h3>
              <ul aria-labelledby="account-kept-heading">
                {kept.map((space) => (
                  <li key={space.tenantId}>
                    {plan.singleSpace
                      ? t('Cet espace ({content})', { content: contentOfSpace(space) })
                      : t('« {name} » ({content})', { name: space.name, content: contentOfSpace(space) })}
                  </li>
                ))}
                {leftKept && (
                  <li>{t('Dans des espaces que vous avez quittés : {content}', { content: contentOf(leftKept) })}</li>
                )}
              </ul>
              <p>
                {leftKept
                  ? t(
                      "Vos quiz et vos parties y restent, rattachés à un propriétaire de l'espace ou, à défaut, à son plus ancien membre.",
                    )
                  : t("Vos quiz et vos parties y restent, rattachés à un propriétaire de l'espace.")}
              </p>
            </div>
          )}

          {plan.liveSessions.length > 0 && (
            <div className="account-blocker">
              <p>
                {tp(
                  plan.liveSessions.length,
                  'Une partie est en salon ou en cours. Vous pourrez supprimer votre compte quand elle sera terminée.',
                  'Des parties sont en salon ou en cours. Vous pourrez supprimer votre compte quand elles seront terminées.',
                )}
              </p>
              <ul>
                {plan.liveSessions.map((session) => (
                  <li key={session.id}>
                    {session.reachable ? (
                      <Link to={`/host/${session.id}`}>{session.quizTitle}</Link>
                    ) : (
                      <>
                        {session.quizTitle}
                        <p className="account-hint">
                          {t("Cette partie se ferme d'elle-même après une période d'inactivité.")}
                        </p>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {plan.signupClosed && (
            <p className="account-blocker">
              {t(
                "Les inscriptions sont fermées sur cette instance : sans vous, plus personne ne pourrait l'ouvrir. Rouvrez les inscriptions ou nommez d'abord un autre membre.",
              )}
            </p>
          )}

          {!blocked && !plan.hasPassword && (
            <div className="account-blocker">
              <p>{t("Votre compte n'a pas de mot de passe. Il en faut un pour confirmer la suppression.")}</p>
              {mailEnabled || featuresFailed ? (
                <p>
                  {t('Pour en définir un :')} <Link to="/forgot-password">{t('Mot de passe oublié')}</Link>
                </p>
              ) : (
                !featuresLoading && (
                  <p>{t("Cette instance n'envoie pas d'e-mails. Contactez l'administrateur pour en définir un.")}</p>
                )
              )}
            </div>
          )}

          {!blocked && plan.hasPassword && (
            <form className="account-delete-form" ref={formRef} onSubmit={handleSubmit} noValidate>
              {toHandOver.map((space) => {
                const id = `account-successor-${space.tenantId}`
                const invalid = errors.successors.includes(space.tenantId)
                return (
                  <div className="host-field" key={space.tenantId}>
                    <p className="account-successor-hint" id={`${id}-hint`}>
                      {plan.singleSpace
                        ? t(
                            "Cet espace n'a que vous comme propriétaire. La personne choisie le deviendra et recevra vos quiz et vos parties.",
                          )
                        : t(
                            "« {name} » n'a que vous comme propriétaire. La personne choisie le deviendra et recevra vos quiz et vos parties.",
                            { name: space.name },
                          )}
                    </p>
                    <label htmlFor={id}>
                      {plan.singleSpace
                        ? t("Nouveau propriétaire de l'espace")
                        : t('Nouveau propriétaire de {name}', { name: space.name })}
                    </label>
                    <select
                      id={id}
                      required
                      value={successors[space.tenantId] ?? ''}
                      onChange={(e) => {
                        const userId = e.target.value
                        setSuccessors((prev) => ({ ...prev, [space.tenantId]: userId }))
                        setErrors((prev) => ({
                          ...prev,
                          successors: prev.successors.filter((tenantId) => tenantId !== space.tenantId),
                        }))
                      }}
                      aria-invalid={invalid ? true : undefined}
                      aria-describedby={invalid ? `${id}-hint ${id}-error` : `${id}-hint`}
                    >
                      <option value="">{t('Choisir un membre')}</option>
                      {space.candidates.map((member) => (
                        <option key={member.userId} value={member.userId}>
                          {member.name ? `${member.name} (${member.email})` : member.email}
                        </option>
                      ))}
                    </select>
                    {invalid && (
                      <p className="join-error" id={`${id}-error`} role="alert">
                        {t('Choisissez un membre.')}
                      </p>
                    )}
                  </div>
                )
              })}

              <div className="host-field">
                <label htmlFor="account-delete-password">{t('Mot de passe')}</label>
                <input
                  id="account-delete-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value)
                    if (errors.password) setErrors((prev) => ({ ...prev, password: null }))
                  }}
                  aria-invalid={errors.password ? true : undefined}
                  aria-describedby={errors.password ? 'account-delete-password-error' : undefined}
                />
                {errors.password && (
                  <p className="join-error" id="account-delete-password-error" role="alert">
                    {errors.password}
                  </p>
                )}
              </div>

              <Button variant="danger" type="submit">
                {t('Supprimer définitivement')}
              </Button>
            </form>
          )}
        </>
      )}

      {request && (
        <ConfirmDialog
          id="account-delete-dialog"
          title={t('Supprimer votre compte ?')}
          description={t(
            'Cette action est immédiate et ne peut pas être annulée. Téléchargez vos données avant si vous voulez les garder.',
          )}
          confirmLabel={t('Supprimer définitivement')}
          pendingLabel={t('Suppression…')}
          pending={pending}
          initialFocus="cancel"
          onConfirm={() => void handleConfirm()}
          onCancel={() => setRequest(null)}
        />
      )}
    </section>
  )
}
