import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { isUuid } from './validation.js'

/**
 * Efface le dossier d'images d'un espace supprimé ou vidé. Un dossier absent est accepté : un espace
 * sans image n'en a pas. L'identifiant devient un morceau de chemin effacé récursivement : toute autre
 * forme qu'un UUID est refusée.
 */
export async function removeTenantMedia(mediaDir: string, tenantId: string): Promise<void> {
  if (!isUuid(tenantId)) throw new Error('Identifiant de tenant inattendu.')
  await rm(join(mediaDir, tenantId), { recursive: true, force: true })
}
