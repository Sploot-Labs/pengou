import { access } from './access'
import { account } from './account'
import { common } from './common'
import { docs } from './docs'
import { editor } from './editor'
import { feedback } from './feedback'
import { host } from './host'
import { live } from './live'
import { player } from './player'

/**
 * Catalogues de zone, un par zone d'écran. Une clé ne se définit que dans un seul : la fusion
 * ci-dessous laisserait le dernier l'emporter en silence (`i18n.test.tsx` le vérifie). Un même texte
 * français à deux sens prend une clé à contexte (`clé#contexte`, lue par `tc`).
 */
export const zones = { common, account, host, editor, live, player, access, docs, feedback }

/** Fusion des catalogues de zone ; chaque zone d'écran ajoute le sien ici et dans `zones`. */
export const catalog = {
  en: {
    ...common.en,
    ...account.en,
    ...host.en,
    ...editor.en,
    ...live.en,
    ...player.en,
    ...access.en,
    ...docs.en,
    ...feedback.en,
  },
  es: {
    ...common.es,
    ...account.es,
    ...host.es,
    ...editor.es,
    ...live.es,
    ...player.es,
    ...access.es,
    ...docs.es,
    ...feedback.es,
  },
}

export type WebKey = keyof typeof catalog.en
