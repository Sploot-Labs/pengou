import { MEDIA_MAX_BYTES } from '../../routes/media.js'
import { EXAMPLE_IDS } from '../components.js'
import { errorResponse, jsonResponse, schemaRef, text } from '../helpers.js'
import { operation } from '../operation.js'
import type { Paths } from '../types.js'

const MAX_MB = MEDIA_MAX_BYTES / (1024 * 1024)

export function mediaPaths(): Paths {
  return {
    '/api/media': {
      post: operation({
        operationId: 'uploadMedia',
        tag: 'Images',
        scopes: ['media:write'],
        summary: 'Envoyer une image',
        description: text(
          `Enregistre une image PNG, JPEG, WebP ou GIF de ${MAX_MB} Mo au plus, envoyée comme fichier d'un formulaire \`multipart/form-data\`. Le nom du champ est libre (\`file\` par convention) : le premier fichier du formulaire est pris. Le format est reconnu d'après le contenu du fichier, jamais d'après son nom ou le type annoncé.`,
          "Une image envoyée en binaire brut, hors formulaire (par exemple avec `content-type: image/png`), est refusée avant d'atteindre l'opération : 415 en anglais, code `FST_ERR_CTP_INVALID_MEDIA_TYPE`.",
          "La réponse donne le chemin de l'image dans l'espace de la clé. Il se passe ensuite dans le champ `media` d'une question, avec un texte alternatif `mediaAlt`, ou dans `cover` d'un quiz. Seule une image de l'espace de la clé est acceptée dans une question.",
          'Avec curl : `curl -X POST <adresse>/api/media -H "Authorization: Bearer $PENGOU_KEY" -F "file=@manchot.png"`.',
        ),
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                minProperties: 1,
                properties: {
                  file: {
                    type: 'string',
                    contentMediaType: 'application/octet-stream',
                    description: `L'image, ${MAX_MB} Mo au plus. Un seul fichier par requête ; le champ peut porter un autre nom.`,
                  },
                },
                additionalProperties: { type: 'string', contentMediaType: 'application/octet-stream' },
              },
              encoding: { file: { contentType: 'image/png, image/jpeg, image/webp, image/gif' } },
            },
          },
        },
        responses: {
          '201': jsonResponse("Image enregistrée : son chemin sur l'instance.", schemaRef('ImageEnvoyee'), {
            url: EXAMPLE_IDS.media,
          }),
          '400': errorResponse(
            "Aucun fichier dans le formulaire, ou corps JSON envoyé à la place d'un formulaire multipart.",
            { error: 'Aucun fichier reçu.' },
          ),
          '413': errorResponse(`Image de plus de ${MAX_MB} Mo.`, { error: `Image trop lourde (${MAX_MB} Mo max).` }),
          '415': {
            description: text(
              "Le fichier n'est pas une image PNG, JPEG, WebP ou GIF (message de l'application).",
              "Ou la requête n'est pas un formulaire `multipart/form-data` mais une image en binaire brut : refus de Fastify, en anglais, avec `statusCode` et `message`.",
            ),
            content: {
              'application/json': {
                schema: schemaRef('Erreur'),
                examples: {
                  format: {
                    summary: 'Format non reconnu',
                    value: { error: 'Format non pris en charge (PNG, JPEG, WebP ou GIF).' },
                  },
                  notMultipart: {
                    summary: 'Image en binaire brut',
                    value: {
                      statusCode: 415,
                      code: 'FST_ERR_CTP_INVALID_MEDIA_TYPE',
                      error: 'Unsupported Media Type',
                      message: 'Unsupported Media Type',
                    },
                  },
                },
              },
            },
          },
        },
        forbidden: 'AccesRefuseImage',
      }),
    },
  }
}
