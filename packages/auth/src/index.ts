export {
  createAuth,
  hasOAuthProvider,
  verifyOAuthQuery,
  TENANT_CLAIM,
  type Auth,
  type AuthConfig,
} from './auth.js'
export { oauthProviderAuthServerMetadata } from '@better-auth/oauth-provider'
export { enabledSocialProviders } from './providers.js'
export { applyTermsOnUserCreate, TERMS_ACCEPTANCE_REQUIRED } from './terms.js'
export { applyUserPreferences } from './user-preferences.js'
export { checkUserPassword, hasPassword } from './password.js'
export { revokeAllCredentials, revokeWorkspaceCredentials } from './credentials.js'
export {
  createApiKeyService,
  revokeAllApiKeys,
  type ApiKeyInfo,
  type ApiKeyService,
  type VerifiedApiKey,
} from './api-keys.js'
