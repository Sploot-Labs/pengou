import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { signIn, useSession } from '../api/auth'
import { useAuthFeatures } from '../api/features'
import { ApiError } from '../api/client'
import { LanguageSelect } from '../i18n/LanguageSelect'
import { useT } from '../i18n/useT'
import { hasOAuthQuery, oauthResumeUrl } from '../api/oauth'
import { normalizeSignupSource } from '@splootlabs/shared/signup-source'
import { safeNextPath, nextQuery } from '../nextPath'
import { Button, Logo, Mascot } from '../ui'

interface FieldErrors {
  email?: string
  password?: string
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function Login() {
  const { t } = useT()
  const navigate = useNavigate()
  const location = useLocation()
  const { mailEnabled } = useAuthFeatures()
  const passwordReset = (location.state as { passwordReset?: boolean } | null)?.passwordReset === true
  const { refresh, user, loading } = useSession()
  const [searchParams] = useSearchParams()
  const returnTo = safeNextPath(searchParams.get('next'))
  // Arrivée depuis « Mon compte », après la suppression du compte.
  const accountDeleted = searchParams.get('compte-supprime') === '1'
  // Provenance d'inscription (voir Signup) : conservée sur le lien « Créer un compte ».
  const from = normalizeSignupSource(searchParams.get('from'))
  // Demande d'autorisation OAuth signée (assistant IA) : la connexion la reprend au lieu d'aller à `/`.
  const oauthSearch = hasOAuthQuery(location.search) ? location.search : null
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const formErrorRef = useRef<HTMLParagraphElement>(null)
  // La reprise de l'autorisation est une navigation complète : elle ne part qu'une fois, que ce soit
  // le gestionnaire du formulaire ou l'effet de session qui la déclenche en premier.
  const resumedRef = useRef(false)

  const resumeAuthorization = useCallback((search: string) => {
    if (resumedRef.current) return
    resumedRef.current = true
    window.location.assign(oauthResumeUrl(search))
  }, [])

  // WCAG 2.4.3 / 3.3.1: when the server rejects the submission, move focus to
  // the error summary so keyboard/screen-reader users land on it directly
  // instead of staying on the (already-focused, now-disabled) submit button.
  useEffect(() => {
    if (formError) formErrorRef.current?.focus()
  }, [formError])

  // Session déjà ouverte : inutile de se reconnecter, on reprend directement l'autorisation.
  useEffect(() => {
    if (oauthSearch && !loading && user && user.isAnonymous !== true) {
      resumeAuthorization(oauthSearch)
    }
  }, [oauthSearch, loading, user, resumeAuthorization])

  function validate(): FieldErrors {
    const next: FieldErrors = {}
    if (!EMAIL_RE.test(email.trim())) {
      next.email = t('Adresse e-mail invalide.')
    }
    if (password.length === 0) {
      next.password = t('Mot de passe requis.')
    }
    return next
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setFormError(null)

    // Validate both fields at once, focus the first invalid one — no
    // sequential back-and-forth.
    const next = validate()
    setErrors(next)
    if (next.email) {
      emailRef.current?.focus()
      return
    }
    if (next.password) {
      passwordRef.current?.focus()
      return
    }

    setPending(true)
    try {
      await signIn({ email: email.trim(), password })
      // Update the shared session context BEFORE navigating: <RequireAuth>
      // on `/` reads this same context, and without the refresh it would
      // still see the pre-login (logged-out) state and bounce straight
      // back to /login.
      await refresh()
      if (oauthSearch) {
        // Navigation complète : le fournisseur OAuth est servi par le serveur, pas par le routeur.
        resumeAuthorization(oauthSearch)
        return
      }
      navigate(returnTo ?? '/', { replace: true })
    } catch (err) {
      setPending(false)
      setFormError(
        err instanceof ApiError ? err.message : t('Connexion impossible. Vérifiez votre connexion et réessayez.'),
      )
    }
  }

  return (
    <main className="join-screen" id="contenu-principal" tabIndex={-1}>
      <Logo />

      <Mascot size={180} />
      <form className="join-card" onSubmit={handleSubmit} noValidate>
        <h1>{t('Connexion')}</h1>
        {!accountDeleted && (
          <p className="join-subtitle">{t('Content de vous revoir : vos parties vous attendent.')}</p>
        )}

        {passwordReset && (
          <p className="join-status" role="status">
            {t('Mot de passe modifié. Vous pouvez vous connecter.')}
          </p>
        )}

        {accountDeleted && (
          <p className="join-status" role="status">
            {t('Votre compte a été supprimé.')}
          </p>
        )}

        {formError && (
          <p className="join-error" role="alert" tabIndex={-1} ref={formErrorRef}>
            {formError}
          </p>
        )}

        <div className="join-field">
          <label htmlFor="login-email">{t('E-mail')}</label>
          <input
            id="login-email"
            ref={emailRef}
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value)
              if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }))
            }}
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? 'login-email-error' : undefined}
          />
          {errors.email && (
            <p className="join-error" id="login-email-error" role="alert">
              {errors.email}
            </p>
          )}
        </div>

        <div className="join-field">
          <label htmlFor="login-password">{t('Mot de passe')}</label>
          <input
            id="login-password"
            ref={passwordRef}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value)
              if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }))
            }}
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={errors.password ? 'login-password-error' : undefined}
          />
          {errors.password && (
            <p className="join-error" id="login-password-error" role="alert">
              {errors.password}
            </p>
          )}
        </div>

        {mailEnabled && (
          <p className="join-reassure">
            <Link to="/forgot-password">{t('Mot de passe oublié ?')}</Link>
          </p>
        )}

        <Button variant="primary" type="submit" disabled={pending}>
          {pending ? t('Connexion…') : t('Se connecter')}
        </Button>

        <p className="join-reassure">
          {t('Pas encore de compte ?')}{' '}
          <Link to={`/signup${oauthSearch ?? nextQuery(returnTo, from)}`}>{t('Créer un compte')}</Link>
        </p>
      </form>
      <LanguageSelect className="join-lang" />
    </main>
  )
}
