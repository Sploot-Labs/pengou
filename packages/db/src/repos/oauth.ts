import { randomUUID } from 'node:crypto'
import { and, desc, eq, gt, isNotNull, isNull, lt, lte, notExists, or, sql } from 'drizzle-orm'
import type { Db } from '../client.js'
import { oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken } from '../auth-schema.js'
import { oauthWorkspaceChoice } from '../schema.js'

// Serveur d'autorisation OAuth : lectures et révocations faites par Pengou à côté du fournisseur
// (`@better-auth/oauth-provider`), qui n'offre ni révocation par espace ni révocation globale. Toutes
// ces fonctions tournent sur la connexion privilégiée. Une autorisation est une ligne `oauthConsent`,
// liée à un espace par `referenceId` ; ses jetons portent le même trio (client, utilisateur, espace).

/** Autorisation accordée à une application, telle que l'écran « Accès API et IA » la présente. */
export type Grant = {
  id: string
  clientId: string
  clientName: string | null
  clientUri: string | null
  tenantId: string
  scopes: string[]
  createdAt: Date
}

/**
 * Revendique le choix d'espace de cette session pour un consentement, en une seule instruction :
 * insère la ligne, ou reprend une ligne existante seulement si elle a expiré. Rend le jeton de
 * propriétaire en cas de succès, `null` si un choix non expiré existe déjà (un autre consentement de
 * la session est en cours) ; dans ce cas, rien n'est écrit.
 */
export async function claimWorkspaceChoice(
  db: Db,
  sessionId: string,
  tenantId: string,
  expiresAt: Date,
  now: Date,
): Promise<string | null> {
  const owner = randomUUID()
  const [row] = await db
    .insert(oauthWorkspaceChoice)
    .values({ sessionId, tenantId, owner, expiresAt })
    .onConflictDoUpdate({
      target: oauthWorkspaceChoice.sessionId,
      set: { tenantId, owner, expiresAt },
      setWhere: lte(oauthWorkspaceChoice.expiresAt, now),
    })
    .returning({ owner: oauthWorkspaceChoice.owner })
  return row?.owner ?? null
}

/** Espace choisi pour cette session, ou `null` s'il n'y en a pas ou s'il a expiré. */
export async function getWorkspaceChoice(db: Db, sessionId: string, now: Date): Promise<string | null> {
  const [row] = await db
    .select({ tenantId: oauthWorkspaceChoice.tenantId })
    .from(oauthWorkspaceChoice)
    .where(and(eq(oauthWorkspaceChoice.sessionId, sessionId), gt(oauthWorkspaceChoice.expiresAt, now)))
    .limit(1)
  return row?.tenantId ?? null
}

/** Efface le choix d'espace s'il appartient encore à `owner` ; faux si un autre l'a repris entre-temps. */
export async function releaseWorkspaceChoice(db: Db, sessionId: string, owner: string): Promise<boolean> {
  const deleted = await db
    .delete(oauthWorkspaceChoice)
    .where(and(eq(oauthWorkspaceChoice.sessionId, sessionId), eq(oauthWorkspaceChoice.owner, owner)))
    .returning({ sessionId: oauthWorkspaceChoice.sessionId })
  return deleted.length > 0
}

/**
 * Supprime les autorisations sans espace de cet utilisateur pour ce client ; rend leur nombre. Pengou
 * n'en crée jamais : il en apparaîtrait une si le fournisseur avait lu un choix d'espace absent.
 */
export async function deleteConsentsWithoutWorkspace(db: Db, userId: string, clientId: string): Promise<number> {
  const deleted = await db
    .delete(oauthConsent)
    .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId), isNull(oauthConsent.referenceId)))
    .returning({ id: oauthConsent.id })
  return deleted.length
}

/** Données d'affichage d'un client, déclarées par lui-même (document de métadonnées) : non vérifiées. */
export async function getOAuthClient(
  db: Db,
  clientId: string,
): Promise<{ clientId: string; name: string | null; uri: string | null; icon: string | null } | null> {
  const [row] = await db
    .select({ clientId: oauthClient.clientId, name: oauthClient.name, uri: oauthClient.uri, icon: oauthClient.icon })
    .from(oauthClient)
    .where(eq(oauthClient.clientId, clientId))
    .limit(1)
  return row ?? null
}

export async function findGrant(
  db: Db,
  key: { userId: string; clientId: string; tenantId: string },
): Promise<{ id: string; scopes: string[] } | null> {
  const [row] = await db
    .select({ id: oauthConsent.id, scopes: oauthConsent.scopes })
    .from(oauthConsent)
    .where(
      and(
        eq(oauthConsent.userId, key.userId),
        eq(oauthConsent.clientId, key.clientId),
        eq(oauthConsent.referenceId, key.tenantId),
      ),
    )
    .limit(1)
  return row ?? null
}

/** Client et espace d'une autorisation de cet utilisateur (pour le journal d'une révocation), `null` si elle n'est pas à lui. */
export async function findGrantById(
  db: Db,
  userId: string,
  grantId: string,
): Promise<{ clientId: string; tenantId: string | null } | null> {
  const [row] = await db
    .select({ clientId: oauthConsent.clientId, tenantId: oauthConsent.referenceId })
    .from(oauthConsent)
    .where(and(eq(oauthConsent.id, grantId), eq(oauthConsent.userId, userId)))
    .limit(1)
  return row ?? null
}

/** Autorisations de l'utilisateur dans un espace, la plus récente en premier. */
export async function listGrants(db: Db, userId: string, tenantId: string): Promise<Grant[]> {
  const rows = await db
    .select({
      id: oauthConsent.id,
      clientId: oauthConsent.clientId,
      clientName: oauthClient.name,
      clientUri: oauthClient.uri,
      scopes: oauthConsent.scopes,
      createdAt: oauthConsent.createdAt,
    })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.referenceId, tenantId)))
    .orderBy(desc(oauthConsent.createdAt), oauthConsent.id)
  return rows.map((row) => ({ ...row, tenantId, createdAt: row.createdAt ?? new Date(0) }))
}

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/**
 * Supprime les jetons d'une autorisation (client, utilisateur, espace) : les jetons d'accès opaques du
 * trio, puis ses jetons de rafraîchissement (la suppression emporte en cascade les jetons d'accès qui en
 * dépendent). Tout se fait par prédicat, jamais par une liste d'identifiants lue d'abord : un jeton
 * tourné inséré entre une lecture et la suppression survivrait. Les jetons d'accès JWT ne sont pas
 * stockés : ils restent valides jusqu'à leur expiration (dix minutes), sauf si la ressource relit
 * l'autorisation à chaque requête.
 */
async function deleteTokens(tx: Tx | Db, key: { userId: string; clientId: string; referenceId: string | null }) {
  await tx
    .delete(oauthAccessToken)
    .where(
      and(
        eq(oauthAccessToken.userId, key.userId),
        eq(oauthAccessToken.clientId, key.clientId),
        key.referenceId === null
          ? isNull(oauthAccessToken.referenceId)
          : eq(oauthAccessToken.referenceId, key.referenceId),
      ),
    )
  await tx
    .delete(oauthRefreshToken)
    .where(
      and(
        eq(oauthRefreshToken.userId, key.userId),
        eq(oauthRefreshToken.clientId, key.clientId),
        key.referenceId === null
          ? isNull(oauthRefreshToken.referenceId)
          : eq(oauthRefreshToken.referenceId, key.referenceId),
      ),
    )
}

/**
 * Supprime les jetons d'un trio (utilisateur, client, espace), qu'une autorisation existe ou non. Sert
 * au consentement d'un trio qui n'avait pas d'autorisation : aucun jeton légitime ne peut alors exister,
 * et un jeton tourné qui aurait survécu à une révocation ne doit pas revivre avec la nouvelle.
 */
export async function deleteGrantTokens(
  db: Db,
  key: { userId: string; clientId: string; tenantId: string },
): Promise<void> {
  await db.transaction((tx) =>
    deleteTokens(tx, { userId: key.userId, clientId: key.clientId, referenceId: key.tenantId }),
  )
}

/** Supprime, dans une transaction, les jetons d'accès opaques, les jetons de rafraîchissement puis l'autorisation. Faux si elle n'est pas à cet utilisateur. */
export async function revokeGrant(db: Db, userId: string, grantId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [grant] = await tx
      .select({ clientId: oauthConsent.clientId, referenceId: oauthConsent.referenceId })
      .from(oauthConsent)
      .where(and(eq(oauthConsent.id, grantId), eq(oauthConsent.userId, userId)))
      .limit(1)
      .for('update')
    if (!grant) return false
    // Seuls les jetons du même espace sont touchés, jamais ceux d'une autre autorisation du client.
    await deleteTokens(tx, { userId, clientId: grant.clientId, referenceId: grant.referenceId })
    await tx.delete(oauthConsent).where(eq(oauthConsent.id, grantId))
    return true
  })
}

/**
 * Supprime les autorisations de l'utilisateur dans un espace, tous clients confondus, et leurs jetons ;
 * rend le nombre d'autorisations supprimées. Sert au retrait d'un membre : réinvité plus tard, il ne doit
 * pas retrouver un accès accordé avant son retrait.
 */
export async function revokeGrantsInTenant(db: Db, userId: string, tenantId: string): Promise<number> {
  return db.transaction((tx) => deleteGrantsInTenant(tx, userId, tenantId))
}

/** Corps de `revokeGrantsInTenant`, dans une transaction fournie par l'appelant (arrivée dans un espace). */
export async function deleteGrantsInTenant(tx: Tx, userId: string, tenantId: string): Promise<number> {
  await tx
    .delete(oauthAccessToken)
    .where(and(eq(oauthAccessToken.userId, userId), eq(oauthAccessToken.referenceId, tenantId)))
  await tx
    .delete(oauthRefreshToken)
    .where(and(eq(oauthRefreshToken.userId, userId), eq(oauthRefreshToken.referenceId, tenantId)))
  const deleted = await tx
    .delete(oauthConsent)
    .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.referenceId, tenantId)))
    .returning({ id: oauthConsent.id })
  return deleted.length
}

/** Supprime toutes les autorisations de l'utilisateur et tous ses jetons ; rend le nombre d'autorisations supprimées. */
export async function revokeAllGrants(db: Db, userId: string): Promise<number> {
  return db.transaction(async (tx) => {
    await tx.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, userId))
    await tx.delete(oauthRefreshToken).where(eq(oauthRefreshToken.userId, userId))
    const deleted = await tx
      .delete(oauthConsent)
      .where(eq(oauthConsent.userId, userId))
      .returning({ id: oauthConsent.id })
    return deleted.length
  })
}

/**
 * Note l'activité d'un client (`updatedAt`) : appelée quand l'écran de consentement lit ses détails.
 * Le fournisseur ne met `updatedAt` à jour qu'en relisant le document de métadonnées, au plus une fois
 * par heure tant que son cache est frais, et non à chaque demande d'autorisation.
 */
export async function markOAuthClientActive(db: Db, clientId: string, at: Date): Promise<void> {
  await db.update(oauthClient).set({ updatedAt: at }).where(eq(oauthClient.clientId, clientId))
}

/**
 * Supprime les clients enregistrés par un document de métadonnées (`clientDiscoveryId` renseigné) sans
 * activité depuis `inactiveBefore` et qui n'ont ni autorisation, ni jeton de rafraîchissement, ni jeton
 * d'accès ; rend leur nombre. Le fournisseur enregistre un tel client dès la première demande
 * d'autorisation, avant toute connexion : sans cette purge, la table grandirait sans limite à partir de
 * requêtes anonymes. La dernière activité (`updatedAt`, à défaut `createdAt`) et non la création : un
 * client ancien dont un utilisateur commence l'autorisation ne doit pas disparaître en plein parcours.
 * Un client purgé revient à sa prochaine demande, son document relu. Les clients enregistrés autrement
 * (enregistrement dynamique, création par l'administrateur) ne sont jamais touchés.
 */
export async function purgeUnusedMetadataClients(db: Db, inactiveBefore: Date): Promise<number> {
  const used = (table: typeof oauthConsent | typeof oauthRefreshToken | typeof oauthAccessToken) =>
    db.select({ one: sql`1` }).from(table).where(eq(table.clientId, oauthClient.clientId))
  const deleted = await db
    .delete(oauthClient)
    .where(
      and(
        isNotNull(oauthClient.clientDiscoveryId),
        or(
          lt(oauthClient.updatedAt, inactiveBefore),
          and(isNull(oauthClient.updatedAt), lt(oauthClient.createdAt, inactiveBefore)),
        ),
        notExists(used(oauthConsent)),
        notExists(used(oauthRefreshToken)),
        notExists(used(oauthAccessToken)),
      ),
    )
    .returning({ id: oauthClient.id })
  return deleted.length
}
