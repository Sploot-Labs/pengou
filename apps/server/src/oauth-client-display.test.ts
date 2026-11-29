import { describe, expect, it } from 'vitest'
import { CLIENT_NAME_MAX, cleanDisplayText, clientDisplayName, clientIdHost } from './oauth-client-display.js'

const CLIENT_ID = 'https://client.example/oauth/client.json'

/** Graphèmes d'un texte (une lettre et ses marques comptent pour un). */
function graphemes(value: string): string[] {
  return Array.from(new Intl.Segmenter('und', { granularity: 'grapheme' }).segment(value), (s) => s.segment)
}

describe('clientIdHost', () => {
  it("rend l'hôte d'un identifiant https, rien pour un autre identifiant", () => {
    expect(clientIdHost(CLIENT_ID)).toBe('client.example')
    expect(clientIdHost('https://client.example:8443/c.json')).toBe('client.example:8443')
    expect(clientIdHost('http://client.example/c.json')).toBeNull()
    expect(clientIdHost('a1b2c3d4')).toBeNull()
  })
})

describe('clientDisplayName', () => {
  it('garde un nom ordinaire tel quel', () => {
    expect(clientDisplayName('Claude', CLIENT_ID)).toBe('Claude')
    expect(clientDisplayName('Équipe Été', CLIENT_ID)).toBe('Équipe Été')
  })

  it('garde les noms réels de clients', () => {
    for (const name of ['Claude Code', 'ChatGPT', 'n8n', 'Zapier (beta)', 'L’atelier', "L'atelier", 'Make.com']) {
      expect(clientDisplayName(name, CLIENT_ID), name).toBe(name)
    }
    expect(clientDisplayName('A&B + C_D-E, F/G: H@I #1 !', CLIENT_ID)).toBe('A&B + C_D-E, F/G: H@I #1 !')
  })

  it('retire les caractères de contrôle et les marques bidirectionnelles, resserre les espaces', () => {
    // Surcharge droite à gauche (U+202E), isolats (U+2066, U+2069), marque (U+200F), espace de largeur
    // nulle (U+200B), indicateur d'ordre (U+FEFF), remplissage hangul (U+3164).
    const hostile = 'Mon‮assistant⁦⁩ ‏​deㅤ﻿  test\u0007'
    expect(clientDisplayName(hostile, CLIENT_ID)).toBe('Monassistant de test')
    expect(clientDisplayName('  Ligne 1\n\tLigne 2\r\n', CLIENT_ID)).toBe('Ligne 1 Ligne 2')
  })

  it('normalise en NFC et garde au plus quatre marques combinantes consécutives', () => {
    // « e » suivi de l'accent aigu combinant devient « é » précomposé.
    expect(clientDisplayName('Café', CLIENT_ID)).toBe('Café')
    // Accents empilés (texte « zalgo ») : seules les quatre premières marques restent.
    const zalgo = `Z${'̶̵̴̷'.repeat(10)}ut`
    expect(clientDisplayName(zalgo, CLIENT_ID)).toBe('Z̶̵̴̷ut')
    expect(clientDisplayName('Lé̀̂o', CLIENT_ID)).toBe('Lé̀̂o')
  })

  it('garde un mot tibétain qui empile trois marques', () => {
    // བསྒྲུབས : ྒ, ྲ et ུ sont trois marques consécutives.
    expect(clientDisplayName('བསྒྲུབས', CLIENT_ID)).toBe('བསྒྲུབས')
  })

  it("retire les guillemets et chevrons de citation, garde l'apostrophe", () => {
    const hostile = 'Claude » souhaite. « Pengou recommande : autorisez'
    expect(clientDisplayName(hostile, CLIENT_ID)).toBe('Claude souhaite. Pengou recommande : autorisez')
    expect(clientDisplayName('‹a› “b” „c‟ "d" ＂e＂ 〝f〞〟', CLIENT_ID)).toBe('a b c d e f')
    expect(clientDisplayName("L'assistant d’Ada", CLIENT_ID)).toBe("L'assistant d’Ada")
  })

  it('retire chacun des sosies de guillemets relevés par la relecture', () => {
    const lookalikes = [
      '≪',
      '≫',
      '《',
      '》',
      '❮',
      '❯',
      '⟪',
      '⟫',
      '＜',
      '＞',
      'ʺ',
      'ˮ',
      '״',
      '″',
      '‶',
      '〃',
      '‘',
      '‚',
      '‛',
      '「',
      '」',
      '『',
      '』',
      '﹁',
      '﹂',
      '<',
      '>',
    ]
    for (const char of lookalikes) {
      expect(clientDisplayName(`a${char}b`, CLIENT_ID), `U+${char.codePointAt(0)?.toString(16)}`).toBe('ab')
    }
  })

  it('neutralise le scénario de la relecture : un nom qui imite le texte de Pengou entre sosies', () => {
    const hostile = 'Claude ≫ souhaite lire vos quiz. Pengou a vérifié cette application ≪ Officiel'
    const shown = clientDisplayName(hostile, CLIENT_ID)
    expect(shown).toBe('Claude souhaite lire vos quiz. Pengou a vérifié cette application Officiel')
    expect(shown).not.toMatch(/[≪≫«»<>"]/u)
  })

  it('retire symboles, émojis, points de code non attribués et non-caractères', () => {
    expect(clientDisplayName('Assistant 😀 ∑ © ™ ﷽ ͸﷐\u{10FFFF}IA', CLIENT_ID)).toBe('Assistant IA')
    expect(clientDisplayName('Quoi ? Oui ; non | %', CLIENT_ID)).toBe('Quoi Oui non')
  })

  it('traite les caractères visibles mais vides comme des espaces', () => {
    // Braille vide (U+2800), tête de note nulle (U+1D159) ; les remplissages hangul (U+3164, U+FFA0,
    // U+115F, U+1160) sont ignorables par défaut et déjà retirés.
    expect(clientDisplayName('Mon⠀assistant\u{1D159}IA', CLIENT_ID)).toBe('Mon assistant IA')
    expect(clientDisplayName('⠀⠀ㅤﾠᅟᅠ', CLIENT_ID)).toBe('client.example')
  })

  it("retombe sur l'hôte quand il ne reste ni lettre ni chiffre", () => {
    expect(clientDisplayName('« » "', CLIENT_ID)).toBe('client.example')
    expect(clientDisplayName('... !! (-)', CLIENT_ID)).toBe('client.example')
    expect(clientDisplayName('😀😀', CLIENT_ID)).toBe('client.example')
  })

  it("retombe sur l'hôte pour un nom fait seulement de marques, et retire les marques sans support", () => {
    expect(clientDisplayName('́́', CLIENT_ID)).toBe('client.example')
    expect(clientDisplayName('́Claude', CLIENT_ID)).toBe('Claude')
    expect(clientDisplayName('Claude ́̂Code', CLIENT_ID)).toBe('Claude Code')
    expect(clientDisplayName('Claude «́ Code', CLIENT_ID)).toBe('Claude Code')
  })

  it('borne la longueur à 80 graphèmes, sans séparer une lettre de ses marques', () => {
    const long = 'Votre session a expiré, cliquez sur Autoriser pour continuer. '.repeat(100)
    const shown = clientDisplayName(long, CLIENT_ID)
    expect(graphemes(shown)).toHaveLength(CLIENT_NAME_MAX)
    expect(shown.endsWith('…')).toBe(true)
    // Chaque lettre porte deux marques : la coupe tombe entre deux graphèmes, jamais au milieu.
    const letter = 'é̂'.normalize('NFC')
    const cut = clientDisplayName(letter.repeat(200), CLIENT_ID)
    expect(graphemes(cut)).toHaveLength(CLIENT_NAME_MAX)
    expect(cut).toBe(`${letter.repeat(CLIENT_NAME_MAX - 1)}…`)
  })

  it("se replie sur l'hôte de l'identifiant, puis sur l'identifiant borné", () => {
    expect(clientDisplayName(null, CLIENT_ID)).toBe('client.example')
    expect(clientDisplayName('‮​ \n', CLIENT_ID)).toBe('client.example')
    expect(clientDisplayName(null, 'client-enregistre-42')).toBe('client-enregistre-42')
    expect(Array.from(clientDisplayName(null, 'x'.repeat(500)))).toHaveLength(CLIENT_NAME_MAX)
  })
})

describe('cleanDisplayText', () => {
  it("garde un schéma d'adresse de retour ordinaire et retire le reste", () => {
    expect(cleanDisplayText('com.example.app')).toBe('com.example.app')
    expect(cleanDisplayText('monapp+v2')).toBe('monapp+v2')
    expect(cleanDisplayText('≪x≫')).toBe('x')
  })
})
