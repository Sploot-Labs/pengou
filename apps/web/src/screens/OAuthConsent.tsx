import { useEffect, useMemo, useRef, useState } from 'react'
import { SCOPE_LABELS, SENSITIVE_SCOPES, type Scope } from '@splootlabs/shared/access'
import { ApiError } from '../api/client'
import { fetchConsentRequest, submitConsent, type ConsentRequest } from '../api/oauth'
import type { WebKey } from '../i18n/catalog'
import { t } from '../i18n/t'
import { useT } from '../i18n/useT'
import { Button, Logo } from '../ui'
import { useResendVerification } from '../ui/useResendVerification'

const EXPIRED_MESSAGE: WebKey = "Cette demande d'autorisation a expiré. Relancez la connexion depuis votre assistant."

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : t('Une erreur réseau est survenue.')
}

/** Libellé traduit d'une permission ; une permission sensible est signalée à la suite. */
function scopeLabel(scope: Scope): string {
  const label = t(SCOPE_LABELS[scope])
  return SENSITIVE_SCOPES.includes(scope) ? t('{label} (sensible)', { label }) : label
}

/** Permissions demandées que l'espace permet d'accorder (son rôle compris), dans l'ordre de la demande. */
function offeredScopes(request: ConsentRequest, tenantId: string): Scope[] {
  const workspace = request.workspaces.find((w) => w.tenantId === tenantId)
  return workspace ? request.requestedScopes.filter((s) => workspace.grantableScopes.includes(s)) : []
}

/** Permissions cochées d'avance : toutes celles proposées, sauf les sensibles. */
function defaultChecked(offered: Scope[]): Set<Scope> {
  return new Set(offered.filter((scope) => !SENSITIVE_SCOPES.includes(scope)))
}

/**
 * Écran de consentement OAuth : ce qu'une application externe (assistant IA) demande, l'espace
 * concerné et les permissions que l'hôte accorde. Le nom et l'hôte du client sont du texte choisi
 * par un tiers : ils ne sont rendus qu'en texte brut. Le nom, déjà filtré et borné par le serveur, est
 * mis entre guillemets et isolé (`bdi`) pour ne jamais se confondre avec les mots fixes du titre ni en
 * réordonner la lecture. Les phrases qui le contiennent sont donc traduites en deux morceaux, autour de lui.
 * La requête signée est transmise au serveur telle qu'elle est reçue.
 */
export function OAuthConsent() {
  useT()
  const signedQuery = window.location.search.slice(1)
  const [request, setRequest] = useState<ConsentRequest | null>(null)
  const [tenantId, setTenantId] = useState('')
  const [checked, setChecked] = useState<Set<Scope>>(new Set())
  const [expired, setExpired] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const errorRef = useRef<HTMLParagraphElement>(null)
  const resend = useResendVerification()

  useEffect(() => {
    let cancelled = false
    fetchConsentRequest(signedQuery)
      .then((loaded) => {
        if (cancelled) return
        const first = loaded.workspaces[0]?.tenantId ?? ''
        setRequest(loaded)
        setTenantId(first)
        setChecked(defaultChecked(offeredScopes(loaded, first)))
      })
      .catch((err: unknown) => {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 400) setExpired(true)
        else setError(errorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [signedQuery])

  // Annonce l'erreur aux lecteurs d'écran et y place le focus (comme les écrans de connexion).
  useEffect(() => {
    if (error || expired) errorRef.current?.focus()
  }, [error, expired])

  const offered = useMemo<Scope[]>(() => (request ? offeredScopes(request, tenantId) : []), [request, tenantId])

  function chooseWorkspace(nextId: string) {
    setTenantId(nextId)
    if (request) setChecked(defaultChecked(offeredScopes(request, nextId)))
  }

  function toggle(scope: Scope, on: boolean) {
    setChecked((prev) => {
      const next = new Set(prev)
      if (on) next.add(scope)
      else next.delete(scope)
      return next
    })
  }

  async function answer(accept: boolean) {
    setPending(true)
    setError(null)
    try {
      const { url } = await submitConsent({
        oauthQuery: signedQuery,
        accept,
        ...(accept ? { tenantId, scopes: offered.filter((scope) => checked.has(scope)) } : {}),
      })
      // Les boutons restent inactifs : la page quitte Pengou pour l'application du client.
      window.location.assign(url)
    } catch (err) {
      setPending(false)
      setError(errorMessage(err))
    }
  }

  const blockedByEmail = request?.blocked === 'email-unverified'
  // Le message « aucun espace » ne vaut que si aucun des espaces ne convient : sinon le sélecteur reste.
  const anyGrantable = !!request && request.workspaces.some((w) => offeredScopes(request, w.tenantId).length > 0)
  const canChoose = !!request && !blockedByEmail && anyGrantable
  const nothingGrantable = !!request && !blockedByEmail && !anyGrantable

  return (
    <main className="join-screen" id="contenu-principal" tabIndex={-1}>
      <Logo />
      <div className="join-card consent-card">
        {request ? (
          <>
            {request.client.logoUrl && (
              <img
                className="consent-logo"
                src={request.client.logoUrl}
                alt=""
                referrerPolicy="no-referrer"
                width={56}
                height={56}
              />
            )}
            <h1 className="consent-wrap">
              {t('« ')}
              <bdi>{request.client.name}</bdi>
              {t(' » souhaite accéder à votre espace Pengou')}
            </h1>
            {request.client.idHost && (
              <p className="join-subtitle consent-wrap">
                {t('Application identifiée par {host}', { host: request.client.idHost })}
              </p>
            )}
            {request.client.host ? (
              <p className="join-subtitle consent-wrap">{t('Retour vers {host}', { host: request.client.host })}</p>
            ) : (
              // Un schéma privé n'est pas une destination vérifiable : il est nommé comme tel.
              <p className="join-subtitle consent-wrap">
                {t('Retour vers une application installée sur votre appareil (schéma « ')}
                <bdi>{request.client.appScheme}</bdi>
                {t(' »)')}
              </p>
            )}
          </>
        ) : (
          (error || expired) && <h1>{t('Autoriser une application')}</h1>
        )}
        {expired && (
          <p className="join-error" role="alert" tabIndex={-1} ref={errorRef}>
            {t(EXPIRED_MESSAGE)}
          </p>
        )}
        {error && (
          <p className="join-error" role="alert" tabIndex={-1} ref={errorRef}>
            {error}
          </p>
        )}
        {!request && !error && !expired && <p role="status">{t('Chargement de la demande…')}</p>}
        {blockedByEmail && (
          <>
            <p>{t('Confirmez votre adresse e-mail pour autoriser une application.')}</p>
            <Button
              variant="ghost"
              type="button"
              disabled={resend.state === 'sending'}
              onClick={() => void resend.resend()}
            >
              {t("Renvoyer l'e-mail de confirmation")}
            </Button>
            <span role="status">{resend.state === 'sent' ? t('E-mail envoyé') : ''}</span>
            {resend.error && (
              <p className="join-error" role="alert">
                {resend.error}
              </p>
            )}
          </>
        )}
        {nothingGrantable && (
          <>
            <p>{t("Aucun de vos espaces ne permet d'accorder les permissions demandées.")}</p>
            <Button variant="ghost" type="button" disabled={pending} onClick={() => void answer(false)}>
              {t('Refuser')}
            </Button>
          </>
        )}
        {canChoose && request && (
          <>
            {request.workspaces.length > 1 && (
              <div className="join-field">
                <label htmlFor="consent-workspace">{t('Espace de travail')}</label>
                <select id="consent-workspace" value={tenantId} onChange={(e) => chooseWorkspace(e.target.value)}>
                  {request.workspaces.map((w) => (
                    <option key={w.tenantId} value={w.tenantId}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {offered.length === 0 && <p>{t("Cet espace ne permet pas d'accorder les permissions demandées.")}</p>}
            {offered.length > 0 && (
              <fieldset className="host-field">
                <legend>{t('Cette application pourra :')}</legend>
                {offered.map((scope) => (
                  <div className="join-check" key={scope}>
                    <input
                      id={`consent-scope-${scope}`}
                      type="checkbox"
                      checked={checked.has(scope)}
                      onChange={(e) => toggle(scope, e.target.checked)}
                    />
                    <label htmlFor={`consent-scope-${scope}`}>{scopeLabel(scope)}</label>
                  </div>
                ))}
              </fieldset>
            )}
            <p className="join-legal">{t('Vous pourrez retirer cet accès à tout moment dans « Accès API et IA ».')}</p>
            <Button
              variant="primary"
              type="button"
              disabled={pending || checked.size === 0}
              onClick={() => void answer(true)}
            >
              {t('Autoriser')}
            </Button>
            <Button variant="ghost" type="button" disabled={pending} onClick={() => void answer(false)}>
              {t('Refuser')}
            </Button>
          </>
        )}
      </div>
    </main>
  )
}
