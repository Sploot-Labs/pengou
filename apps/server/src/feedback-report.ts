import { loadConfig } from '@splootlabs/shared'
import { createDb, listFeedbackReport } from '@splootlabs/db'
import { feedbackCsv } from './feedback-csv.js'

/**
 * Export CSV des avis des utilisateurs (date, note, commentaire, langue, origine, nom, e-mail),
 * sur la sortie standard. Lecture seule. Le fichier contient des données personnelles : à ne pas
 * conserver ni partager au-delà du besoin.
 *
 *   pnpm -s --filter @splootlabs/server avis:rapport > avis.csv   # après build ; -s : sans bandeau de pnpm dans le CSV
 *   docker compose exec app node apps/server/dist/feedback-report.js > avis.csv
 */
const config = loadConfig()
const { db, client } = createDb(config.databaseUrl)
try {
  process.stdout.write(feedbackCsv(await listFeedbackReport(db)))
} finally {
  await client.end({ timeout: 5 })
}
