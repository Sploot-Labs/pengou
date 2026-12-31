import { and, eq, isNotNull } from 'drizzle-orm'
import { schema, type Db } from '@splootlabs/db'
import type { Auth } from './auth.js'

/** Fournisseur sous lequel Better Auth range le mot de passe d'un compte. */
const CREDENTIAL_PROVIDER = 'credential'

/** Empreinte du mot de passe, `null` pour un compte qui n'en a pas (ou qui n'existe plus). */
async function readPasswordHash(db: Db, userId: string): Promise<string | null> {
  const [row] = await db
    .select({ password: schema.account.password })
    .from(schema.account)
    .where(
      and(
        eq(schema.account.userId, userId),
        eq(schema.account.providerId, CREDENTIAL_PROVIDER),
        isNotNull(schema.account.password),
      ),
    )
    .limit(1)
  return row?.password || null
}

/** Vrai si le compte peut confirmer une action par son mot de passe. */
export async function hasPassword(db: Db, userId: string): Promise<boolean> {
  return (await readPasswordHash(db, userId)) !== null
}

/**
 * Vérifie le mot de passe d'un utilisateur déjà identifié, avec le hachage configuré dans Better Auth.
 * `none` : aucun mot de passe enregistré. Sans limite d'essais : c'est à l'appelant de la poser.
 */
export async function checkUserPassword(
  auth: Auth,
  db: Db,
  userId: string,
  password: string,
): Promise<'ok' | 'wrong' | 'none'> {
  const hash = await readPasswordHash(db, userId)
  if (hash === null) return 'none'
  const context = await auth.$context
  return (await context.password.verify({ hash, password })) ? 'ok' : 'wrong'
}
