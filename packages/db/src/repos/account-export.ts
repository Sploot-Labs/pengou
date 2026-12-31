import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm'
import type { Role } from '@splootlabs/shared'
import type { Db } from '../client.js'
import { apikey, session, user } from '../auth-schema.js'
import { feedback, gameSession, membership, question, quiz, tenant } from '../schema.js'
import { apiKeyPermissions, apiKeyTenantId } from './credentials.js'
import { listGrants } from './oauth.js'
import type { Question } from './question.js'
import type { Quiz } from './quiz.js'

// Collecte des données d'un compte pour son export. Tout tourne sur la connexion privilégiée, sans RLS :
// chaque requête filtre elle-même sur l'espace et, dans un espace partagé, sur la personne.

/** all : seul membre, tout l'espace ; own : espace partagé, seulement ce qui est à la personne, quel que soit son rôle. */
export type ExportSpace = { tenantId: string; name: string; role: Role; scope: 'all' | 'own' }

export type AccountExportData = {
  profile: {
    name: string
    email: string
    emailVerified: boolean
    createdAt: Date
    termsVersion: string | null
    termsAcceptedAt: Date | null
    lang: string | null
    timeZone: string | null
    signupSource: string | null
    emailsOptOutAt: Date | null
  }
  loginSessions: { createdAt: Date; expiresAt: Date; ipAddress: string | null; userAgent: string | null }[]
  spaces: ExportSpace[]
  quizzes: (Quiz & { questions: Question[] })[]
  /** Toutes les parties, sans limite de nombre. Leur contenu se lit une à une par `getSessionReport`. */
  sessions: { id: string; tenantId: string; quizTitle: string; startedAt: Date | null }[]
  feedback: { rating: number; comment: string | null; lang: string; source: string; createdAt: Date }[]
  apiKeys: {
    name: string | null
    tenantId: string
    permissions: string[]
    createdAt: Date
    expiresAt: Date | null
    lastRequest: Date | null
  }[]
  connectedApps: { clientName: string | null; tenantId: string; scopes: string[]; createdAt: Date }[]
}

async function readProfile(db: Db, userId: string): Promise<AccountExportData['profile']> {
  const [profile] = await db
    .select({
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      createdAt: user.createdAt,
      termsVersion: user.termsVersion,
      termsAcceptedAt: user.termsAcceptedAt,
      lang: user.lang,
      timeZone: user.timeZone,
      signupSource: user.signupSource,
      emailsOptOutAt: user.emailsOptOutAt,
    })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1)
  if (!profile) throw new Error('collectAccountExport : compte introuvable')
  return profile
}

async function readSpaces(db: Db, userId: string): Promise<ExportSpace[]> {
  const joined = await db
    .select({ tenantId: tenant.id, name: tenant.name, role: membership.role })
    .from(membership)
    .innerJoin(tenant, eq(tenant.id, membership.tenantId))
    .where(eq(membership.userId, userId))
    .orderBy(asc(tenant.createdAt), asc(tenant.id))
  if (joined.length === 0) return []
  const tenantIds = joined.map((space) => space.tenantId)
  const shared = await db
    .selectDistinct({ tenantId: membership.tenantId })
    .from(membership)
    .where(and(inArray(membership.tenantId, tenantIds), ne(membership.userId, userId)))
  const sharedIds = new Set(shared.map((space) => space.tenantId))
  return joined.map((space) => ({ ...space, scope: sharedIds.has(space.tenantId) ? 'own' : 'all' }))
}

async function readQuizzes(db: Db, userId: string, space: ExportSpace): Promise<AccountExportData['quizzes']> {
  const exported = and(eq(quiz.tenantId, space.tenantId), space.scope === 'own' ? eq(quiz.ownerId, userId) : undefined)
  const quizzes = await db.select().from(quiz).where(exported).orderBy(asc(quiz.createdAt), asc(quiz.id))
  const questions = await db
    .select()
    .from(question)
    .where(
      and(
        eq(question.tenantId, space.tenantId),
        inArray(question.quizId, db.select({ id: quiz.id }).from(quiz).where(exported)),
      ),
    )
    .orderBy(asc(question.orderIndex), asc(question.id))
  const byQuiz = new Map<string, Question[]>(quizzes.map((row) => [row.id, []]))
  for (const row of questions) byQuiz.get(row.quizId)?.push(row)
  return quizzes.map((row) => ({ ...row, questions: byQuiz.get(row.id) ?? [] }))
}

function readSessions(db: Db, userId: string, space: ExportSpace): Promise<AccountExportData['sessions']> {
  return db
    .select({
      id: gameSession.id,
      tenantId: gameSession.tenantId,
      quizTitle: quiz.title,
      startedAt: gameSession.startedAt,
    })
    .from(gameSession)
    .innerJoin(quiz, eq(quiz.id, gameSession.quizId))
    .where(
      and(eq(gameSession.tenantId, space.tenantId), space.scope === 'own' ? eq(gameSession.hostId, userId) : undefined),
    )
    .orderBy(desc(gameSession.createdAt), asc(gameSession.id))
}

/** Clés de la personne dans ses espaces actuels. Une clé dont l'espace est illisible n'est jamais acceptée : ignorée. */
async function readApiKeys(db: Db, userId: string, tenantIds: Set<string>): Promise<AccountExportData['apiKeys']> {
  const rows = await db
    .select({
      name: apikey.name,
      metadata: apikey.metadata,
      permissions: apikey.permissions,
      createdAt: apikey.createdAt,
      expiresAt: apikey.expiresAt,
      lastRequest: apikey.lastRequest,
    })
    .from(apikey)
    .where(eq(apikey.referenceId, userId))
    .orderBy(desc(apikey.createdAt), asc(apikey.id))
  return rows.flatMap(({ metadata, permissions, ...key }) => {
    const tenantId = apiKeyTenantId(metadata)
    if (!tenantId || !tenantIds.has(tenantId)) return []
    return [{ ...key, tenantId, permissions: apiKeyPermissions(permissions) }]
  })
}

async function collect(db: Db, userId: string): Promise<AccountExportData> {
  const profile = await readProfile(db, userId)
  const spaces = await readSpaces(db, userId)
  const quizzes: AccountExportData['quizzes'] = []
  const sessions: AccountExportData['sessions'] = []
  const connectedApps: AccountExportData['connectedApps'] = []
  for (const space of spaces) {
    quizzes.push(...(await readQuizzes(db, userId, space)))
    for (const row of await readSessions(db, userId, space)) sessions.push(row)
    for (const { clientName, tenantId, scopes, createdAt } of await listGrants(db, userId, space.tenantId)) {
      connectedApps.push({ clientName, tenantId, scopes, createdAt })
    }
  }
  return {
    profile,
    loginSessions: await db
      .select({
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
        ipAddress: session.ipAddress,
        userAgent: session.userAgent,
      })
      .from(session)
      .where(eq(session.userId, userId))
      .orderBy(desc(session.createdAt), asc(session.id)),
    spaces,
    quizzes,
    sessions,
    feedback: await db
      .select({
        rating: feedback.rating,
        comment: feedback.comment,
        lang: feedback.lang,
        source: feedback.source,
        createdAt: feedback.createdAt,
      })
      .from(feedback)
      .where(eq(feedback.userId, userId))
      .orderBy(asc(feedback.createdAt), asc(feedback.id)),
    apiKeys: await readApiKeys(db, userId, new Set(spaces.map((space) => space.tenantId))),
    connectedApps,
  }
}

/**
 * Tout ce que l'export d'un compte contient, sauf le détail des parties et les images. Dans un espace où
 * la personne est seule, tout le contenu ; dans un espace partagé, ses quiz et les parties qu'elle a
 * animées ; d'un espace quitté, rien. Ni mot de passe, ni jeton, ni empreinte n'est lu.
 *
 * Les lectures partagent un même instantané : un collègue qui arrive pendant la collecte ne peut pas voir
 * son contenu exporté au titre d'un espace encore jugé sans autre membre.
 */
export function collectAccountExport(db: Db, userId: string): Promise<AccountExportData> {
  return db.transaction((tx) => collect(tx as unknown as Db, userId), {
    isolationLevel: 'repeatable read',
    accessMode: 'read only',
  })
}
