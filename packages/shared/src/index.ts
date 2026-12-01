export const PACKAGE_NAME = '@splootlabs/shared'
export { loadConfig, isOAuthCapableUrl } from './config.js'
export type { AppConfig, LegalConfig, MailConfig } from './config.js'
export { hasPermission, ROLE_CAPABILITIES } from './authz.js'
export type { Role, Capability } from './authz.js'
export { suggestEmailDomain } from './email-suggest.js'
export { isSpaRoute, SPA_ROUTES } from './spa-routes.js'
export { isTimeZone } from './time-zone.js'
export { normalizeSignupSource, SIGNUP_SOURCE_MAX } from './signup-source.js'
export {
  SCOPES,
  isScope,
  parseScopes,
  scopesAllowedForRole,
  effectiveScopes,
  SCOPE_LABELS,
  SENSITIVE_SCOPES,
  API_KEY_PREFIX,
  API_KEY_DURATIONS_DAYS,
  API_KEY_DEFAULT_DURATION_DAYS,
  API_KEY_MAX_ACTIVE,
  API_KEY_NAME_MAX,
  BULK_QUESTIONS_MAX,
} from './access.js'
export type { Scope } from './access.js'
