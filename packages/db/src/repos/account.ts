import { and, asc, desc, eq, inArray, ne, or, sql, type SQL } from 'drizzle-orm'
import type { Db } from '../client.js'
import { hasPgErrorCode, PG_DEADLOCK_DETECTED } from '../errors.js'
import { user, verification } from '../auth-schema.js'
import { gameSession, invitation, membership, quiz, tenant } from '../schema.js'
import { lockMemberships } from '../workspace.js'

// Suppression d'un compte et de ses espaces. Tout tourne sur la connexion privilégiée, sans RLS :
// chaque requête filtre elle-même sur l'espace ou sur la personne.

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

const LIVE = ['lobby', 'active'] as const

/** Une transaction choisie comme victime d'un interblocage est annulée entière : on la rejoue. */
const MAX_ATTEMPTS = 5

export type AccountMode = { tenancyMode: 'single' | 'multi'; signupClosed: boolean }

/** delete : espace supprimé ; empty : espace unique vidé ; transfer : rattaché à un propriétaire ; choose : successeur à désigner. */
export type SpaceOutcome = 'delete' | 'empty' | 'transfer' | 'choose'

export type AccountSpace = {
  tenantId: string
  name: string
  outcome: SpaceOutcome
  /** Tout l'espace pour `delete` et `empty`, le seul contenu de la personne pour `transfer` et `choose`. */
  quizCount: number
  sessionCount: number
  /** Autres membres, seulement pour `choose`. */
  candidates: { userId: string; name: string; email: string }[]
}

/** plan-changed : un espace serait supprimé ou vidé sans que la personne l'ait confirmé. */
export type DeletionBlocker = 'live-session' | 'successor-required' | 'signup-closed' | 'plan-changed'

/** Ce que la personne a décidé au vu du récapitulatif. */
export type DeletionChoice = {
  /** Espace vers membre qui en devient propriétaire. Lu seulement pour un espace `choose`. */
  successors: Record<string, string>
  /** Espaces annoncés `delete` ou `empty`. Un identifiant en trop est sans effet : il n'efface jamais rien. */
  confirmedWipes: string[]
}

type ContentCount = { quizzes: number; sessions: number }

export type DeletionPlan = {
  spaces: AccountSpace[]
  /** Parties en salon ou en cours qui bloquent : animées par la personne, ou dans un espace qui va disparaître. */
  liveSessions: {
    id: string
    quizTitle: string
    /** La personne l'anime et est encore membre de son espace : l'écran hôte lui est ouvert. */
    reachable: boolean
  }[]
  /** Vrai si les inscriptions fermées bloquent : un espace serait vidé et plus personne ne pourrait l'ouvrir. */
  signupClosed: boolean
  /**
   * Ce que la personne a laissé dans des espaces quittés, tous espaces confondus : `kept` s'il y reste un
   * membre, qui en hérite, `deleted` sinon. Aucun nom ni identifiant : elle n'a plus accès à ces espaces.
   */
  leftContent: { kept: ContentCount; deleted: ContentCount }
}

export type DeletionResult =
  { ok: true; wipedTenantIds: string[] } | { ok: false; blockers: DeletionBlocker[] } | { ok: false; notFound: true }

/**
 * Supprime les parties puis les quiz d'un espace, quel qu'en soit l'auteur. L'ordre compte : une partie
 * référence son quiz sans cascade. Les joueurs, réponses et questions partent en cascade ; eux
 * référencent l'espace sans cascade, donc cet effacement précède toujours la suppression du tenant.
 */
export async function wipeTenantContent(tx: Tx, tenantId: string): Promise<void> {
  await tx.delete(gameSession).where(eq(gameSession.tenantId, tenantId))
  await tx.delete(quiz).where(eq(quiz.tenantId, tenantId))
}

/** Espaces où la personne est membre, propriétaire de quiz ou hôte de parties, quittés compris. */
async function listTouchedTenants(db: Db | Tx, userId: string): Promise<string[]> {
  const rows = [
    ...(await db.select({ id: membership.tenantId }).from(membership).where(eq(membership.userId, userId))),
    ...(await db.selectDistinct({ id: quiz.tenantId }).from(quiz).where(eq(quiz.ownerId, userId))),
    ...(await db.selectDistinct({ id: gameSession.tenantId }).from(gameSession).where(eq(gameSession.hostId, userId))),
  ]
  return [...new Set(rows.map((row) => row.id))]
}

/**
 * À qui confier le contenu de la personne : le propriétaire dont l'adhésion est la plus ancienne, à
 * défaut de propriétaire (espace quitté seulement) le plus ancien membre. `null` si l'espace est désert.
 */
async function findHeir(db: Db | Tx, tenantId: string, userId: string): Promise<string | null> {
  const [row] = await db
    .select({ userId: membership.userId })
    .from(membership)
    .where(and(eq(membership.tenantId, tenantId), ne(membership.userId, userId)))
    .orderBy(desc(sql`${membership.role} = 'owner'`), asc(membership.createdAt), asc(membership.id))
    .limit(1)
  return row?.userId ?? null
}

/** Quiz de la personne dans cet espace. */
const ownQuizzes = (tenantId: string, userId: string) => and(eq(quiz.tenantId, tenantId), eq(quiz.ownerId, userId))
/** Parties animées par la personne dans cet espace. */
const ownSessions = (tenantId: string, userId: string) =>
  and(eq(gameSession.tenantId, tenantId), eq(gameSession.hostId, userId))
/**
 * Parties qui disparaissent d'un espace quitté sans aucun membre : les siennes, et celles jouées sur ses
 * quiz, qui sinon retiendraient ces quiz.
 */
const doomedSessions = (db: Db | Tx, tenantId: string, userId: string) =>
  and(
    eq(gameSession.tenantId, tenantId),
    or(
      eq(gameSession.hostId, userId),
      inArray(gameSession.quizId, db.select({ id: quiz.id }).from(quiz).where(ownQuizzes(tenantId, userId))),
    ),
  )

async function countContent(db: Db | Tx, quizzes: SQL | undefined, sessions: SQL | undefined): Promise<ContentCount> {
  const [q] = await db.select({ n: sql<number>`count(*)::int` }).from(quiz).where(quizzes)
  const [s] = await db.select({ n: sql<number>`count(*)::int` }).from(gameSession).where(sessions)
  return { quizzes: q?.n ?? 0, sessions: s?.n ?? 0 }
}

/** Espaces quittés où il reste du contenu de la personne, avec qui en hérite. `null` : ce contenu disparaît. */
async function resolveLeftSpaces(
  db: Db | Tx,
  userId: string,
  touchedIds: string[],
  joined: AccountSpace[],
): Promise<{ tenantId: string; heir: string | null }[]> {
  const joinedIds = new Set(joined.map((space) => space.tenantId))
  const left: { tenantId: string; heir: string | null }[] = []
  for (const tenantId of touchedIds) {
    if (!joinedIds.has(tenantId)) left.push({ tenantId, heir: await findHeir(db, tenantId, userId) })
  }
  return left
}

async function countLeftContent(
  db: Db | Tx,
  userId: string,
  joined: AccountSpace[],
): Promise<DeletionPlan['leftContent']> {
  const total = { kept: { quizzes: 0, sessions: 0 }, deleted: { quizzes: 0, sessions: 0 } }
  for (const { tenantId, heir } of await resolveLeftSpaces(db, userId, await listTouchedTenants(db, userId), joined)) {
    const sessions = heir ? ownSessions(tenantId, userId) : doomedSessions(db, tenantId, userId)
    const content = await countContent(db, ownQuizzes(tenantId, userId), sessions)
    const side = heir ? total.kept : total.deleted
    side.quizzes += content.quizzes
    side.sessions += content.sessions
  }
  return total
}

async function describeSpace(
  db: Db | Tx,
  userId: string,
  space: { tenantId: string; name: string },
  mode: AccountMode,
): Promise<AccountSpace> {
  const { tenantId, name } = space
  const others = await db
    .select({ userId: user.id, name: user.name, email: user.email, role: membership.role })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(and(eq(membership.tenantId, tenantId), ne(membership.userId, userId)))
    .orderBy(asc(membership.createdAt), asc(membership.id))
  let outcome: SpaceOutcome
  if (others.length === 0) outcome = mode.tenancyMode === 'multi' ? 'delete' : 'empty'
  else outcome = others.some((member) => member.role === 'owner') ? 'transfer' : 'choose'

  const whole = outcome === 'delete' || outcome === 'empty'
  const content = await countContent(
    db,
    whole ? eq(quiz.tenantId, tenantId) : ownQuizzes(tenantId, userId),
    whole ? eq(gameSession.tenantId, tenantId) : ownSessions(tenantId, userId),
  )
  return {
    tenantId,
    name,
    outcome,
    quizCount: content.quizzes,
    sessionCount: content.sessions,
    candidates: outcome === 'choose' ? others.map(({ role: _role, ...member }) => member) : [],
  }
}

/** Vrai si tout le contenu de l'espace disparaît avec le compte. */
function isWiped(space: AccountSpace): boolean {
  return space.outcome === 'delete' || space.outcome === 'empty'
}

async function buildPlan(db: Db | Tx, userId: string, mode: AccountMode): Promise<DeletionPlan> {
  const joined = await db
    .select({ tenantId: tenant.id, name: tenant.name })
    .from(membership)
    .innerJoin(tenant, eq(tenant.id, membership.tenantId))
    .where(eq(membership.userId, userId))
    .orderBy(asc(tenant.createdAt), asc(tenant.id))
  const spaces: AccountSpace[] = []
  for (const space of joined) spaces.push(await describeSpace(db, userId, space, mode))

  const joinedIds = new Set(spaces.map((s) => s.tenantId))
  const vanishing = spaces.filter(isWiped).map((s) => s.tenantId)
  const live = await db
    .select({ id: gameSession.id, quizTitle: quiz.title, hostId: gameSession.hostId, tenantId: gameSession.tenantId })
    .from(gameSession)
    .innerJoin(quiz, eq(quiz.id, gameSession.quizId))
    .where(
      and(
        inArray(gameSession.status, [...LIVE]),
        or(eq(gameSession.hostId, userId), vanishing.length > 0 ? inArray(gameSession.tenantId, vanishing) : undefined),
      ),
    )
    .orderBy(asc(gameSession.createdAt), asc(gameSession.id))
  return {
    spaces,
    liveSessions: live.map(({ id, quizTitle, hostId, tenantId }) => ({
      id,
      quizTitle,
      reachable: hostId === userId && joinedIds.has(tenantId),
    })),
    signupClosed: mode.signupClosed && spaces.some((s) => s.outcome === 'empty'),
    leftContent: await countLeftContent(db, userId, spaces),
  }
}

/** Ce que la suppression du compte ferait maintenant. Indicatif : `deleteAccount` recalcule tout sous verrou. */
export function getDeletionPlan(db: Db, userId: string, mode: AccountMode): Promise<DeletionPlan> {
  return buildPlan(db, userId, mode)
}

function listBlockers(plan: DeletionPlan, choice: DeletionChoice): DeletionBlocker[] {
  const blockers: DeletionBlocker[] = []
  if (plan.liveSessions.length > 0) blockers.push('live-session')
  const unassigned = plan.spaces.some(
    (space) =>
      space.outcome === 'choose' &&
      !space.candidates.some((member) => member.userId === choice.successors[space.tenantId]),
  )
  if (unassigned) blockers.push('successor-required')
  if (plan.signupClosed) blockers.push('signup-closed')
  // Le dernier autre membre a pu partir depuis l'affichage : un espace que la personne croyait
  // transmettre ne doit pas être effacé à la place.
  if (plan.spaces.some((space) => isWiped(space) && !choice.confirmedWipes.includes(space.tenantId))) {
    blockers.push('plan-changed')
  }
  return blockers
}

/** Rattache à `heirId` les quiz et parties de la personne dans cet espace, sans toucher à `quiz.updated_at`. */
async function handOver(tx: Tx, tenantId: string, userId: string, heirId: string): Promise<void> {
  await tx.update(quiz).set({ ownerId: heirId }).where(ownQuizzes(tenantId, userId))
  await tx.update(gameSession).set({ hostId: heirId }).where(ownSessions(tenantId, userId))
}

/** Supprime ce qui est au nom de la personne dans un espace où il ne reste aucun membre. */
async function deleteOwnContent(tx: Tx, tenantId: string, userId: string): Promise<void> {
  await tx.delete(gameSession).where(doomedSessions(tx, tenantId, userId))
  await tx.delete(quiz).where(ownQuizzes(tenantId, userId))
}

/**
 * Verrouille tout ce dont dépend le plan et rend les espaces concernés, ou `null` si le compte n'existe
 * pas. Rien de ce qui est lu avant un verrou ne sert après lui, sauf la liste des espaces, que le
 * verrou de la personne a déjà figée : lui rattacher un quiz, une partie ou une adhésion demande un
 * verrou partagé sur sa ligne (clé étrangère).
 */
async function lockAccount(tx: Tx, userId: string): Promise<{ email: string; tenantIds: string[] } | null> {
  const [person] = await tx.select({ email: user.email }).from(user).where(eq(user.id, userId)).for('update')
  if (!person) return null
  const tenantIds = await listTouchedTenants(tx, userId)
  if (tenantIds.length > 0) {
    // Arrête les insertions qui référencent ces espaces : adhésions, quiz, parties, questions.
    await tx
      .select({ id: tenant.id })
      .from(tenant)
      .where(inArray(tenant.id, tenantIds))
      .orderBy(asc(tenant.id))
      .for('update')
    // Un départ ou un changement de rôle ne touche pas la ligne de l'espace : il faut aussi verrouiller
    // les adhésions pour que le propriétaire ou le successeur retenu le soit encore à la validation.
    await lockMemberships(tx, tenantIds)
  }
  return { email: person.email, tenantIds }
}

async function deleteAccountTx(
  tx: Tx,
  userId: string,
  mode: AccountMode,
  choice: DeletionChoice,
): Promise<DeletionResult> {
  const locked = await lockAccount(tx, userId)
  if (!locked) return { ok: false, notFound: true }

  const plan = await buildPlan(tx, userId, mode)
  const blockers = listBlockers(plan, choice)
  if (blockers.length > 0) return { ok: false, blockers }

  const wipedTenantIds: string[] = []
  for (const { tenantId, outcome } of plan.spaces) {
    if (outcome === 'delete' || outcome === 'empty') {
      await wipeTenantContent(tx, tenantId)
      if (outcome === 'delete') await tx.delete(tenant).where(eq(tenant.id, tenantId))
      else await tx.delete(invitation).where(eq(invitation.tenantId, tenantId))
      wipedTenantIds.push(tenantId)
      continue
    }
    if (outcome === 'choose') {
      await tx
        .update(membership)
        .set({ role: 'owner' })
        .where(and(eq(membership.tenantId, tenantId), eq(membership.userId, choice.successors[tenantId])))
    }
    // Pour `choose`, le seul autre propriétaire est désormais le successeur.
    const heir = await findHeir(tx, tenantId, userId)
    if (!heir) throw new Error("deleteAccount : l'espace à transmettre n'a pas de propriétaire")
    await handOver(tx, tenantId, userId, heir)
  }

  for (const { tenantId, heir } of await resolveLeftSpaces(tx, userId, locked.tenantIds, plan.spaces)) {
    if (heir) await handOver(tx, tenantId, userId, heir)
    else await deleteOwnContent(tx, tenantId, userId)
  }

  await tx
    .delete(invitation)
    .where(
      or(
        eq(invitation.invitedBy, userId),
        and(eq(invitation.status, 'pending'), sql`lower(trim(${invitation.email})) = lower(trim(${locked.email}))`),
      ),
    )
  // `value` porte l'identifiant seul (mot de passe oublié) ou dans un JSON (code OAuth). L'adresse est
  // comparée entière : cherchée au milieu, elle emporterait les jetons d'une adresse qui la contient.
  await tx
    .delete(verification)
    .where(
      or(
        sql`strpos(${verification.value}, ${userId}) > 0`,
        sql`lower(trim(${verification.identifier})) = lower(trim(${locked.email}))`,
      ),
    )
  // Les cascades emportent sessions, comptes liés, adhésions, avis, clés API et autorisations OAuth. Un
  // quiz, une partie ou une invitation oubliés feraient échouer cette ligne et annuler l'ensemble.
  await tx.delete(user).where(eq(user.id, userId))
  return { ok: true, wipedTenantIds }
}

/**
 * Supprime un compte dans une seule transaction : ses espaces sont supprimés ou vidés s'il y est seul,
 * sinon son contenu est rattaché à un propriétaire. Les règles sont évaluées après les verrous ; au
 * moindre blocage, rien n'est écrit. Un espace n'est effacé que s'il figure dans
 * `choice.confirmedWipes`, sinon `plan-changed` : la personne doit revoir le récapitulatif.
 *
 * `wipedTenantIds` : les espaces dont tout le contenu a disparu, et dont le dossier d'images est à effacer.
 */
export async function deleteAccount(
  db: Db,
  userId: string,
  mode: AccountMode,
  choice: DeletionChoice,
): Promise<DeletionResult> {
  for (let attempt = 1; ; attempt++) {
    try {
      // READ COMMITTED explicite : chaque lecture faite après un verrou voit ce qui vient d'être validé.
      return await db.transaction((tx) => deleteAccountTx(tx, userId, mode, choice), {
        isolationLevel: 'read committed',
      })
    } catch (error) {
      // Une insertion prend l'espace puis la personne, à l'inverse d'ici, et deux propriétaires qui
      // partent ensemble s'attendent l'un l'autre : Postgres annule alors l'une des transactions.
      if (attempt < MAX_ATTEMPTS && hasPgErrorCode(error, PG_DEADLOCK_DETECTED)) continue
      throw error
    }
  }
}
