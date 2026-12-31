import { and, eq, sql } from 'drizzle-orm'
import { hasPermission, type AppConfig, type Role } from '@splootlabs/shared'
import type { Db } from './client.js'
import { schema } from './index.js'
import { revokeLeftoverCredentials } from './repos/credentials.js'

/**
 * Contexte d'accès aux données d'une requête.
 * - `tenantId` : frontière d'isolation DURE entre tenants — toujours appliquée.
 * - `ownerId` (optionnel) : frontière d'isolation intra-tenant par utilisateur.
 *   Présent = « scope utilisateur » : les lectures/écritures d'entités possédées
 *   (quiz, rapports de partie) sont RESTREINTES à ce propriétaire. Construit ainsi
 *   par `requestScope` (routes HTTP) et `host:create` (socket), à partir de
 *   l'utilisateur authentifié. Absent = « scope système » : accès à tout le tenant
 *   (réhydratation moteur au boot, tests unitaires de repo). Un scope sans `ownerId`
 *   ne doit JAMAIS être dérivé d'une entrée client — voir `requestScope`.
 */
export type TenantScope = { db: Db; tenantId: string; ownerId?: string }

/**
 * Erreur typée levée par `resolveTenantId` quand l'utilisateur authentifié n'a pas de
 * membership sur le tenant demandé (mode multi). Exportée pour que la couche HTTP
 * (`apps/server/src/require-user.ts`) puisse la reconnaître par son TYPE plutôt qu'en
 * matchant une sous-chaîne du message d'erreur (couplage fragile à une chaîne française,
 * en plus d'un couplage indésirable de `@splootlabs/server` à la formulation exacte de
 * `@splootlabs/db`).
 */
export class TenantAccessDeniedError extends Error {
  constructor(message = 'accès refusé : aucune appartenance à ce tenant') {
    super(message)
    this.name = 'TenantAccessDeniedError'
  }
}

export function tenantScope(db: Db, tenantId: string, ownerId?: string): TenantScope {
  return { db, tenantId, ownerId }
}

export const DEFAULT_TENANT_NAME = 'default'

export async function ensureDefaultTenant(db: Db): Promise<string> {
  const [existing] = await db
    .select({ id: schema.tenant.id })
    .from(schema.tenant)
    .where(eq(schema.tenant.name, DEFAULT_TENANT_NAME))
    .limit(1)
  if (existing) return existing.id
  const [created] = await db
    .insert(schema.tenant)
    .values({ name: DEFAULT_TENANT_NAME, slug: DEFAULT_TENANT_NAME })
    // `name` n'est plus unique (Slice 3) : le garde-course s'appuie désormais sur `slug` (unique),
    // dont la valeur pour le tenant par défaut est aussi `default`.
    .onConflictDoNothing({ target: schema.tenant.slug })
    .returning({ id: schema.tenant.id })
  if (created) return created.id
  // course concurrente : relire
  const [row] = await db
    .select({ id: schema.tenant.id })
    .from(schema.tenant)
    .where(eq(schema.tenant.name, DEFAULT_TENANT_NAME))
    .limit(1)
  return row.id
}

/**
 * Crée l'appartenance si elle n'existe pas. Quand elle est réellement créée, les identifiants restés à
 * l'utilisateur pour cet espace (retrait antérieur dont la révocation aurait échoué) sont supprimés dans
 * la même transaction ; une appartenance déjà présente ne touche à rien.
 */
export async function ensureMembership(db: Db, userId: string, tenantId: string, role: Role = 'owner'): Promise<void> {
  await db.transaction(async (tx) => {
    const created = await tx
      .insert(schema.membership)
      .values({ userId, tenantId, role })
      .onConflictDoNothing({ target: [schema.membership.userId, schema.membership.tenantId] })
      .returning({ id: schema.membership.id })
    if (created.length > 0) await revokeLeftoverCredentials(tx, userId, tenantId)
  })
}

/**
 * Résout le tenant applicable à la requête courante.
 * - mode single : renvoie (et crée si besoin) le tenant par défaut ; si `userId` est fourni,
 *   exige une membership sur ce tenant (sinon « accès refusé »).
 * - mode multi : exige `explicitTenantId` ET `userId`, et vérifie qu'une
 *   `membership(userId, explicitTenantId)` existe (sinon lève « accès refusé »).
 *
 * RUPTURE D'API (intra-projet, Plan 2 → Plan 3) : la signature était
 * `(db, config, explicitTenantId?: string)`. Elle devient
 * `(db, config, opts: { userId?; explicitTenantId? })` pour permettre la
 * validation du membership en mode multi. Tous les appelants ont été mis à jour.
 */
export async function resolveTenantId(
  db: Db,
  config: Pick<AppConfig, 'tenancyMode'>,
  opts: { userId?: string; explicitTenantId?: string } = {},
): Promise<string> {
  const { userId, explicitTenantId } = opts
  if (config.tenancyMode === 'single') {
    const defaultTenantId = await ensureDefaultTenant(db)
    // Appel technique sans utilisateur : inchangé. Avec un utilisateur, la membership est exigée
    // pour que le retrait d'un membre prenne effet aussi en mode single.
    if (userId && !(await getMembershipRole(db, userId, defaultTenantId))) throw new TenantAccessDeniedError()
    return defaultTenantId
  }
  if (!explicitTenantId) throw new Error('mode multi : un tenant explicite est requis')
  if (!userId) throw new Error('mode multi : utilisateur requis')
  const [m] = await db
    .select({ tenantId: schema.membership.tenantId })
    .from(schema.membership)
    .where(and(eq(schema.membership.userId, userId), eq(schema.membership.tenantId, explicitTenantId)))
    .limit(1)
  if (!m) throw new TenantAccessDeniedError()
  // La valeur de la base, jamais celle de l'en-tête : Postgres accepte plusieurs graphies d'un même
  // uuid, et cet identifiant sert aussi à nommer le dossier d'images du workspace.
  return m.tenantId
}

/** Rôle du membership (userId, tenantId), ou null si l'utilisateur n'est pas membre. */
export async function getMembershipRole(db: Db, userId: string, tenantId: string): Promise<Role | null> {
  const [m] = await db
    .select({ role: schema.membership.role })
    .from(schema.membership)
    .where(and(eq(schema.membership.userId, userId), eq(schema.membership.tenantId, tenantId)))
    .limit(1)
  return m ? (m.role as Role) : null
}

/**
 * Scope role-aware d'un utilisateur authentifié dans un tenant déjà résolu.
 * owner/admin (content:access-all) → `ownerId` absent = tout le tenant.
 * member / non-membre → `ownerId` = userId = son contenu seul (défaut restrictif).
 */
export async function scopeForUser(db: Db, tenantId: string, userId: string): Promise<TenantScope> {
  const role = (await getMembershipRole(db, userId, tenantId)) ?? 'member'
  const ownerId = hasPermission(role, 'content:access-all') ? undefined : userId
  return tenantScope(db, tenantId, ownerId)
}

/**
 * Fait entrer une nouvelle inscription dans le tenant par défaut (mode single) et rend son rôle : owner
 * si le tenant n'a encore aucun membre, member sinon. Un tenant qui a des membres mais pas de
 * propriétaire donne member : un inconnu ne devient jamais propriétaire de l'espace d'une équipe.
 * La ligne du tenant est verrouillée avant la lecture : deux premières inscriptions simultanées ne
 * donnent qu'un propriétaire, et une inscription qui croise le départ du dernier membre attend
 * l'issue de sa suppression.
 */
export async function joinDefaultTenant(db: Db, userId: string): Promise<Role> {
  const tenantId = await ensureDefaultTenant(db)
  return db.transaction(async (tx) => {
    await tx.select({ id: schema.tenant.id }).from(schema.tenant).where(eq(schema.tenant.id, tenantId)).for('update')
    const [present] = await tx
      .select({ id: schema.membership.id })
      .from(schema.membership)
      .where(eq(schema.membership.tenantId, tenantId))
      .limit(1)
    const role: Role = present ? 'member' : 'owner'
    // Imbriquée dans cette transaction, donc sous le même verrou.
    await ensureMembership(tx as unknown as Db, userId, tenantId, role)
    return (await getMembershipRole(tx as unknown as Db, userId, tenantId)) ?? role
  })
}

/**
 * Exécute `fn` dans une transaction sur `appDb` (rôle restreint, soumis au RLS) avec
 * `app.tenant_id` posé en SET LOCAL (`set_config(..., true)`) — scopé à la transaction, donc
 * AUCUNE fuite de GUC entre requêtes du pool (contrairement à un SET de session sur connexion
 * réservée). Le scope fourni porte la transaction comme `db` : les repos restent inchangés.
 */
export async function withTenantTx<T>(
  appDb: Db,
  ctx: { tenantId: string; ownerId?: string },
  fn: (scope: TenantScope) => Promise<T>,
): Promise<T> {
  return appDb.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.tenant_id', ${ctx.tenantId}, true)`)
    return fn({ db: tx as unknown as Db, tenantId: ctx.tenantId, ownerId: ctx.ownerId })
  })
}
