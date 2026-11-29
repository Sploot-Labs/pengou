// Affichage d'un client OAuth. Son nom vient du document de métadonnées que le client publie lui-même :
// n'importe qui peut y écrire plusieurs kilo-octets, des caractères de contrôle ou de mise en forme
// bidirectionnelle. Sur l'écran de consentement, seul garde-fou contre une autorisation hameçonnée, ce
// texte ne doit ni parler à la place de Pengou ni réordonner les mots fixes qui l'entourent.

/** Longueur maximale d'un nom affiché, en graphèmes (une lettre et ses marques comptent pour un). */
export const CLIENT_NAME_MAX = 80

// Contrôles (Cc), mise en forme (Cf : marques et surcharges bidirectionnelles, espaces de largeur
// nulle), points de code ignorables par défaut (remplissages invisibles dont les remplissages hangul
// U+115F, U+1160, U+3164 et U+FFA0, qui sont des lettres, sélecteurs de variante), usage privé et
// demi-codets isolés. Retirés avant le tri, qui garderait les remplissages hangul comme lettres.
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\p{Co}\p{Cs}]/gu
const WHITESPACE = /\s/u
// Caractères qui s'affichent comme un blanc sans être des espaces ni des ignorables par défaut : le
// braille vide (U+2800) et la tête de note nulle (U+1D159). Ils deviennent des espaces.
const VISIBLE_BLANK = /[⠀\u{1D159}]/gu
// Liste d'inclusion : lettres, chiffres, marques combinantes, l'espace et une ponctuation courte. Tout
// le reste disparaît, dont les guillemets et leurs sosies de toutes les écritures (≪ ≫, 《 》, ❮ ❯,
// ″, 〃...), les chevrons, les symboles, les émojis, les points de code non attribués et les
// non-caractères. Le nom est affiché entre guillemets français : un « ou un sosie dans le nom
// fermerait la citation et ferait passer la suite pour un texte de Pengou. L'apostrophe (' et ’) reste.
const NOT_ALLOWED = /[^\p{L}\p{N}\p{M} .,\-_'’&+()@#/:!]/gu
// Deux lettres modificatives (catégorie Lm, donc des lettres) qui imitent le guillemet droit : ʺ
// (U+02BA) et ˮ (U+02EE).
const QUOTE_LETTERS = /[ʺˮ]/gu
// Marques sans lettre ni chiffre devant elles (en tête, après une espace ou une ponctuation) : elles se
// poseraient sur le guillemet ou l'espace du texte fixe.
const ORPHAN_MARKS = /(^|[^\p{L}\p{N}\p{M}])\p{M}+/gu
// Au-delà de quatre marques combinantes à la suite (accents empilés), les suivantes sont retirées :
// elles débordent sur les lignes voisines. Quatre laissent intactes les écritures qui en empilent
// plusieurs (le tibétain en enchaîne trois dans བསྒྲུབས).
const STACKED_MARKS = /(\p{M}{4})\p{M}+/gu
const READABLE = /[\p{L}\p{N}]/u

const graphemeSegmenter = new Intl.Segmenter('und', { granularity: 'grapheme' })

/**
 * Texte venu d'un client, nettoyé pour l'affichage : mêmes règles que le nom (voir
 * `clientDisplayName`), `max` graphèmes au plus, coupé entre deux graphèmes. Peut rendre une chaîne
 * vide, ou une chaîne sans lettre ni chiffre.
 */
export function cleanDisplayText(value: string, max: number = CLIENT_NAME_MAX): string {
  const cleaned = value
    .normalize('NFC')
    // Un saut de ligne ou une tabulation sépare des mots : il devient une espace, le reste disparaît.
    .replace(INVISIBLE, (char) => (WHITESPACE.test(char) ? ' ' : ''))
    .replace(VISIBLE_BLANK, ' ')
    .replace(/\s/gu, ' ')
    .replace(QUOTE_LETTERS, '')
    .replace(NOT_ALLOWED, '')
    .replace(ORPHAN_MARKS, '$1')
    .replace(STACKED_MARKS, '$1')
    .replace(/ +/gu, ' ')
    .trim()
  const segments = Array.from(graphemeSegmenter.segment(cleaned), (s) => s.segment)
  if (segments.length <= max) return cleaned
  return `${segments
    .slice(0, max - 1)
    .join('')
    .trimEnd()}…`
}

/**
 * Hôte de l'identifiant d'un client à document de métadonnées (une URL https), la seule donnée que
 * Pengou a vérifiée en allant lire le document à cette adresse. `null` pour un autre identifiant.
 */
export function clientIdHost(clientId: string): string | null {
  try {
    const url = new URL(clientId)
    return url.protocol === 'https:' && url.host ? url.host : null
  } catch {
    return null
  }
}

/**
 * Nom d'un client tel que Pengou l'affiche : normalisé en NFC, réduit aux lettres, chiffres, marques
 * combinantes (quatre consécutives au plus, jamais sans lettre ni chiffre devant elles), espaces et
 * ponctuation courte (voir `NOT_ALLOWED`), espaces resserrées, 80 graphèmes au plus. Sans lettre ni
 * chiffre : l'hôte de l'identifiant, ou à défaut l'identifiant lui-même, nettoyé et borné de même.
 */
export function clientDisplayName(name: string | null, clientId: string): string {
  const readable = name === null ? '' : cleanDisplayText(name)
  if (READABLE.test(readable)) return readable
  return clientIdHost(clientId) ?? cleanDisplayText(clientId)
}
