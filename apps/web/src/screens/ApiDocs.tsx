import { Fragment, useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  constraints,
  curlCommand,
  fetchOpenApiDocument,
  listOperations,
  listTags,
  mediaExamples,
  objectProperties,
  openApiDocumentUrl,
  paragraphs,
  refName,
  requestExamples,
  resolveRef,
  responseMedia,
  schemaVariants,
  sharedErrors,
  tagAnchor,
  typeLabel,
  type DocOperation,
  type OpenApiDocument,
  type OpenApiResponse,
  type OpenApiSchema,
} from '../api/openapi'
import { useAuthFeatures } from '../api/features'
import type { WebKey } from '../i18n/catalog'
import { useT } from '../i18n/useT'
import { AppHeader } from '../ui/AppHeader'
import { Button } from '../ui'

/** `missing` : l'instance a répondu 404, ce qui ne dit pas encore pourquoi (voir `ApiDocs`). */
type State =
  | { status: 'loading' }
  | { status: 'ready'; doc: OpenApiDocument }
  | { status: 'missing' }
  | { status: 'error' }

/** Profondeur maximale d'affichage d'un schéma : au-delà, un schéma qui se contient lui-même bouclerait. */
const MAX_SCHEMA_DEPTH = 6

/** Emplacement d'un paramètre, en clés de traduction. */
const IN_LABELS: Record<string, WebKey> = { path: "dans l'adresse", query: 'paramètre de requête', header: 'en-tête' }

/** Une ligne de texte du document : ce qui est entre accents graves est du code. */
function Inline({ text }: { text: string | undefined }) {
  if (!text) return null
  return (
    <>
      {text.split('`').map((part, i) =>
        i % 2 === 1 ? (
          <code key={i} className="code-inline">
            {part}
          </code>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  )
}

/** Texte du document : paragraphes séparés par une ligne vide, code entre accents graves. */
function Prose({ text }: { text: string | undefined }) {
  if (!text) return null
  return (
    <>
      {text.split(/\n\s*\n/).map((paragraph, index) => (
        <p key={index}>
          <Inline text={paragraph} />
        </p>
      ))}
    </>
  )
}

function CodeBlock({ code, label, copyLabel }: { code: string; label: string; copyLabel?: string }) {
  const { t } = useT()
  // L'issue de la copie, et non son message : l'annonce suit la langue si elle change ensuite.
  const [status, setStatus] = useState<'copied' | 'failed' | null>(null)

  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setStatus('copied')
    } catch {
      setStatus('failed')
    }
  }

  return (
    <div className="docs-code">
      {/* Défilement horizontal au clavier : le bloc est focalisable et nommé. */}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: un bloc de code qui défile doit pouvoir recevoir le focus. */}
      <figure className="docs-code__scroll" aria-label={label} tabIndex={0}>
        <pre>
          <code>{code}</code>
        </pre>
      </figure>
      {copyLabel && (
        <div className="docs-code__actions">
          <Button variant="ghost" type="button" onClick={() => void copy()}>
            {copyLabel}
          </Button>
          <span role="status">
            {status === 'copied' && t('Commande copiée')}
            {status === 'failed' && t('Copie impossible, sélectionnez et copiez la commande manuellement.')}
          </span>
        </div>
      )}
    </div>
  )
}

/**
 * Champs d'un schéma, un par ligne, les objets imbriqués en retrait. Les variantes (une par type de
 * question, par exemple) sont repliées : elles répètent les champs communs, et le lecteur n'ouvre que
 * celle qui le concerne.
 */
function SchemaFields({
  doc,
  schema,
  depth = 0,
}: {
  doc: OpenApiDocument
  schema: OpenApiSchema | undefined
  depth?: number
}) {
  const { t } = useT()
  if (!schema || depth > MAX_SCHEMA_DEPTH) return null
  const resolved = resolveRef(doc, schema)
  const variants = schemaVariants(doc, resolved)
  if (variants) {
    return (
      <div className="docs-variants">
        {variants.map((variant, index) => {
          const v = resolveRef(doc, variant)
          return (
            <details key={index} className="docs-variant">
              <summary className="docs-variant__title">
                {v.title ?? refName(variant) ?? t('Forme {n}', { n: index + 1 })}
              </summary>
              <div className="docs-variant__body">
                {v.description && <Prose text={v.description} />}
                <SchemaFields doc={doc} schema={variant} depth={depth + 1} />
              </div>
            </details>
          )
        })}
      </div>
    )
  }
  if (resolved.type === 'array' && resolved.items) {
    return <SchemaFields doc={doc} schema={resolved.items} depth={depth + 1} />
  }
  const properties = objectProperties(doc, resolved)
  if (properties.length === 0) return null
  return (
    <ul className="docs-fields">
      {properties.map((property) => {
        const details = constraints(doc, property.schema)
        const description = resolveRef(doc, property.schema).description
        return (
          <li key={property.name}>
            <p className="docs-fields__head">
              <code className="docs-fields__name">{property.name}</code>
              <span className="docs-fields__type">{typeLabel(doc, property.schema)}</span>
              {property.required && <span className="docs-fields__required">{t('obligatoire')}</span>}
            </p>
            {description && <Prose text={description} />}
            {details.length > 0 && <p className="docs-fields__constraints">{details.join(t(' ; '))}</p>}
            <SchemaFields doc={doc} schema={property.schema} depth={depth + 1} />
          </li>
        )
      })}
    </ul>
  )
}

function exampleText(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2)
}

/**
 * Exemples d'une réponse, chacun sous son libellé quand il y en a plusieurs. `kind` dit ce que le
 * statut désigne, la réponse d'une route ou une erreur partagée, pour nommer chaque bloc de code.
 */
function Examples({
  examples,
  kind,
  status,
}: {
  examples: { name: string | null; label: string | null; value: unknown }[]
  kind: 'response' | 'error'
  status: string
}) {
  const { t } = useT()
  function blockLabel(label: string | null): string {
    if (kind === 'error') {
      return label
        ? t("Exemple d'erreur {status} : {label}", { status, label })
        : t("Exemple d'erreur {status}", { status })
    }
    return label
      ? t('Exemple de réponse {status} : {label}', { status, label })
      : t('Exemple de réponse {status}', { status })
  }
  return (
    <>
      {examples.map((example, index) => (
        <div key={example.name ?? index} className="docs-example">
          {example.label && <p className="docs-example__label">{example.label}</p>}
          <CodeBlock code={exampleText(example.value)} label={blockLabel(example.label)} />
        </div>
      ))}
    </>
  )
}

function Headers({ headers }: { headers: { name: string; description?: string }[] }) {
  const { t } = useT()
  if (headers.length === 0) return null
  return (
    <p className="docs-fields__constraints">
      {headers.map((header, index) => (
        <Fragment key={header.name}>
          {index > 0 && t(' ; ')}
          {t('En-tête')} <code className="code-inline">{header.name}</code>
          {header.description && (
            <>
              {t(' : ')}
              <Inline text={header.description} />
            </>
          )}
        </Fragment>
      ))}
    </p>
  )
}

function ResponseView({ doc, status, response }: { doc: OpenApiDocument; status: string; response: OpenApiResponse }) {
  const { t } = useT()
  const resolved = resolveRef(doc, response)
  const body = responseMedia(resolved)
  const [lead, ...rest] = paragraphs(resolved.description)
  const headers = Object.entries(resolved.headers ?? {}).map(([name, header]) => ({
    name,
    description: resolveRef(doc, header as { $ref?: string; description?: string }).description,
  }))
  return (
    <li className="docs-response">
      <p className="docs-response__head">
        <span className={`docs-status docs-status--${status.startsWith('2') ? 'ok' : 'error'}`}>{status}</span>
        <span>
          <Inline text={lead} />
        </span>
      </p>
      {rest.map((paragraph) => (
        <p key={paragraph}>
          <Inline text={paragraph} />
        </p>
      ))}
      <Headers headers={headers} />
      {body && body.contentType !== 'application/json' && (
        <p className="docs-fields__constraints">
          {t('Type de contenu :')} <code className="code-inline">{body.contentType}</code>
        </p>
      )}
      {body?.media.schema && <SchemaFields doc={doc} schema={body.media.schema} />}
      <Examples examples={mediaExamples(doc, body?.media)} kind="response" status={status} />
    </li>
  )
}

function OperationView({
  doc,
  op,
  server,
  scopeLabels,
}: {
  doc: OpenApiDocument
  op: DocOperation
  server: string
  scopeLabels: Record<string, string>
}) {
  const { t, tc } = useT()
  const request = useMemo(() => requestExamples(doc, op.operation), [doc, op])
  const [exampleIndex, setExampleIndex] = useState(0)
  const selectId = useId()
  const scopes = op.operation['x-pengou-scopes'] ?? []
  const example = request?.examples[exampleIndex] ?? request?.examples[0]
  const multipart = request?.contentType === 'multipart/form-data'
  const command = curlCommand(
    server,
    op,
    request && (example || multipart) ? { contentType: request.contentType, value: example?.value } : undefined,
  )
  const responses = Object.entries(op.operation.responses ?? {})
  // Les titres d'une route la nomment, pour qui navigue par titres : la suite n'est pas affichée.
  const titleSuffix = (
    <span className="visually-hidden">
      {t(' : ')}
      {op.summary}
    </span>
  )

  return (
    <details className="docs-operation" id={op.id}>
      <summary>
        <span className={`docs-method docs-method--${op.method.toLowerCase()}`}>{op.method}</span>
        <code className="docs-operation__path">{op.path}</code>
        <span className="docs-operation__summary">{op.summary}</span>
      </summary>
      <div className="docs-operation__body">
        <Prose text={op.operation.description} />

        <section>
          <h3>
            {t('Permissions')}
            {titleSuffix}
          </h3>
          {scopes.length === 0 ? (
            <p>{t('Toute clé valide, sans permission particulière.')}</p>
          ) : (
            <ul className="docs-scopes">
              {scopes.map((scope) => (
                <li key={scope}>
                  <code className="code-inline">{scope}</code>
                  {scopeLabels[scope] ? `${t(' : ')}${scopeLabels[scope]}` : ''}
                </li>
              ))}
            </ul>
          )}
        </section>

        {op.parameters.length > 0 && (
          <section>
            <h3>
              {t('Paramètres')}
              {titleSuffix}
            </h3>
            <ul className="docs-fields">
              {op.parameters.map((parameter) => {
                const details = constraints(doc, parameter.schema)
                const where = IN_LABELS[parameter.in ?? '']
                return (
                  <li key={`${parameter.in}-${parameter.name}`}>
                    <p className="docs-fields__head">
                      <code className="docs-fields__name">{parameter.name}</code>
                      <span className="docs-fields__type">
                        {typeLabel(doc, parameter.schema)}, {where ? t(where) : parameter.in}
                      </span>
                      {parameter.required && <span className="docs-fields__required">{t('obligatoire')}</span>}
                    </p>
                    <Prose text={parameter.description} />
                    {details.length > 0 && <p className="docs-fields__constraints">{details.join(t(' ; '))}</p>}
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        {request && (
          <section>
            <h3>
              {t('Corps de la requête')}
              {titleSuffix}
            </h3>
            {request.contentType !== 'application/json' && (
              <p className="docs-fields__constraints">
                {t('Type de contenu :')} <code className="code-inline">{request.contentType}</code>
              </p>
            )}
            <Prose text={op.operation.requestBody?.description} />
            <SchemaFields doc={doc} schema={request.media.schema} />
          </section>
        )}

        <section>
          <h3>
            {t("Exemple d'appel")}
            {titleSuffix}
          </h3>
          {request && request.examples.length > 1 && (
            <div className="host-field docs-example-select">
              <label htmlFor={selectId}>{t('Exemple')}</label>
              <select id={selectId} value={exampleIndex} onChange={(e) => setExampleIndex(Number(e.target.value))}>
                {request.examples.map((item, index) => (
                  <option key={item.name ?? index} value={index}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
          )}
          <CodeBlock
            code={command}
            label={t('Commande curl : {summary}', { summary: op.summary })}
            copyLabel={t('Copier la commande')}
          />
        </section>

        {responses.length > 0 && (
          <section>
            <h3>
              {/* « Réponses » du serveur, et non les réponses à une question du côté joueur. */}
              {tc('Réponses', 'http')}
              {titleSuffix}
            </h3>
            <ul className="docs-responses">
              {responses.map(([status, response]) => (
                <ResponseView key={status} doc={doc} status={status} response={response} />
              ))}
            </ul>
          </section>
        )}
      </div>
    </details>
  )
}

/** Ouvre l'opération visée par l'ancre de l'adresse et l'amène à l'écran. */
function revealAnchor() {
  let id: string
  try {
    id = decodeURIComponent(window.location.hash.slice(1))
  } catch {
    // Ancre mal formée (`#%`) : rien à ouvrir, la page reste lisible.
    return
  }
  if (!id) return
  const target = document.getElementById(id)
  if (!target) return
  if (target instanceof HTMLDetailsElement) target.open = true
  target.scrollIntoView?.()
}

/**
 * Documentation de l'API : affiche la description OpenAPI que sert l'instance. La page est publique,
 * pour pouvoir être lue avant de créer une clé. Elle ne décrit rien d'elle-même au-delà des premiers
 * pas : routes, permissions, champs et exemples viennent du document, que les tests du serveur
 * tiennent en accord avec le code.
 */
export function ApiDocs() {
  const { t, lang } = useT()
  const [state, setState] = useState<State>({ status: 'loading' })
  const features = useAuthFeatures()

  // Le serveur rend le document dans la langue demandée : il est redemandé quand elle change. L'état
  // n'est pas remis à « chargement », le document déjà affiché reste lisible jusqu'à l'arrivée du suivant.
  useEffect(() => {
    let cancelled = false
    fetchOpenApiDocument(lang)
      .then((doc) => {
        if (!cancelled) setState(doc ? { status: 'ready', doc } : { status: 'missing' })
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'error' })
      })
    return () => {
      cancelled = true
    }
  }, [lang])

  // Arrivée par un lien vers une opération, ou clic dans le sommaire : la page est rendue après le
  // chargement du document, trop tard pour le défilement automatique du navigateur.
  useEffect(() => {
    if (state.status !== 'ready') return
    revealAnchor()
    window.addEventListener('hashchange', revealAnchor)
    return () => window.removeEventListener('hashchange', revealAnchor)
  }, [state.status])

  // Un 404 sur la description ne suffit pas à dire que l'accès par clé est désactivé : un serveur
  // d'une version sans cette route répond de même. La page ne l'affirme que si l'instance le confirme.
  const waiting = state.status === 'loading' || (state.status === 'missing' && features.loading)
  const disabled = state.status === 'missing' && !features.loading && !features.failed && !features.apiKeysEnabled

  let content: ReactNode
  if (waiting) {
    content = null
  } else if (disabled) {
    content = (
      <p className="ab-empty-state">
        {t(
          "L'accès par clé API n'est pas activé sur cette instance. Son administrateur peut l'activer dans la configuration du serveur.",
        )}
      </p>
    )
  } else if (state.status !== 'ready') {
    content = (
      <div className="ab-empty-state">
        <p role="alert">{t("La documentation n'a pas pu être chargée.")}</p>
        <Button variant="primary" type="button" onClick={() => window.location.reload()}>
          {t('Réessayer')}
        </Button>
      </div>
    )
  } else {
    content = <Reference doc={state.doc} />
  }

  return (
    <div className="ab-shell">
      <AppHeader />
      <main className="ab-shell__main" id="contenu-principal" tabIndex={-1}>
        <section className="home-hero">
          <div>
            <h1>{t("Documentation de l'API")}</h1>
            <p className="home-hero__sub">
              {t('Créez et modifiez vos quiz, lisez vos rapports de partie depuis vos scripts.')}
            </p>
          </div>
          <Link className="ab-button ab-button--ghost" to="/access">
            {t('Gérer mes clés API')}
          </Link>
        </section>
        {/* Zone d'annonce toujours présente : son contenu change, ce qu'un lecteur d'écran relit. */}
        <p role="status">{waiting ? t('Chargement de la documentation…') : ''}</p>
        {content}
      </main>
    </div>
  )
}

function Reference({ doc }: { doc: OpenApiDocument }) {
  const { t, lang } = useT()
  const operations = useMemo(() => listOperations(doc), [doc])
  const tags = useMemo(() => listTags(doc, operations), [doc, operations])
  const server = doc.servers?.[0]?.url ?? window.location.origin
  const scopeLabels = doc['x-pengou-scope-labels'] ?? {}
  const errors = useMemo(() => sharedErrors(doc), [doc])
  const auth = Object.values(doc.components?.securitySchemes ?? {})[0]
  const whoami = curlCommand(server, { method: 'GET', path: '/api/whoami' })
  // Clé d'une rubrique : l'identifiant de sa première route, le même dans toutes les langues. Son nom
  // est traduit par le serveur : pris pour clé, il ferait remonter la rubrique à chaque changement de
  // langue, et les routes ouvertes se refermeraient.
  const tagKey = (name: string) => operations.find((op) => op.tag === name)?.id ?? name

  return (
    <div className="docs">
      <nav className="docs-nav" aria-label={t('Sommaire de la documentation')}>
        <ul>
          <li>
            <a href="#premiers-pas">{t('Premiers pas')}</a>
          </li>
          <li>
            <a href="#authentification">{t('Authentification')}</a>
          </li>
          {tags.map((tag) => (
            <li key={tagKey(tag.name)}>
              <a href={`#${tagAnchor(tag.name)}`}>{tag.name}</a>
              <ul>
                {operations
                  .filter((op) => op.tag === tag.name)
                  .map((op) => (
                    <li key={op.id}>
                      <a href={`#${op.id}`}>{op.summary}</a>
                    </li>
                  ))}
              </ul>
            </li>
          ))}
          {errors.length > 0 && (
            <li>
              <a href="#erreurs">{t('Erreurs partagées')}</a>
            </li>
          )}
        </ul>
      </nav>

      <div className="docs-content">
        <section className="docs-section" id="premiers-pas" aria-labelledby="docs-premiers-pas">
          <h2 id="docs-premiers-pas">{t('Premiers pas')}</h2>
          <Prose text={doc.info?.description} />
          <ol className="access-steps">
            <li>
              {t("Créez une clé sur l'écran")} <Link to="/access">{t('Accès API et IA')}</Link>
              {t(
                ", avec les permissions utiles à votre script. Elle n'est affichée qu'une fois : gardez-la dans une variable d'environnement, ici",
              )}{' '}
              <code className="code-inline">PENGOU_KEY</code>.
            </li>
            <li>
              {t("Vérifiez-la avec un premier appel, qui rend votre compte, l'espace de la clé et ses permissions :")}
              <CodeBlock code={whoami} label={t('Commande curl : premier appel')} copyLabel={t('Copier la commande')} />
            </li>
            <li>
              {t(
                "Parcourez les rubriques ci-dessous : chaque route donne ses permissions, ses champs, un exemple d'appel et ses réponses.",
              )}
            </li>
          </ol>
          <p>
            {t(
              "Les commandes sont écrites pour un terminal de type bash ou zsh. Sous Windows, lancez-les dans Git Bash ou WSL ; dans PowerShell, la commande s'appelle",
            )}{' '}
            <code className="code-inline">curl.exe</code>
            {t(", la variable s'écrit")} <code className="code-inline">$env:PENGOU_KEY</code>{' '}
            {t('et une ligne se poursuit par un accent grave.')}
          </p>
          <p>
            {t('Adresse de base :')} <code className="code-inline">{server}</code>.{' '}
            {t(
              'La description complète est aussi disponible au format OpenAPI {version}, à importer dans Postman, Insomnia, Bruno ou un générateur de client :',
              { version: doc.openapi ?? '' },
            )}{' '}
            <a href={openApiDocumentUrl(lang)} download="pengou-openapi.json">
              {t('Télécharger la description OpenAPI')}
            </a>
            .
          </p>
        </section>

        <section className="docs-section" id="authentification" aria-labelledby="docs-authentification">
          <h2 id="docs-authentification">{t('Authentification')}</h2>
          <Prose
            text={
              auth?.description ??
              t(
                "Chaque requête porte la clé dans l'en-tête `Authorization`, avec le schéma `Bearer`. La clé ne se transmet jamais dans l'adresse.",
              )
            }
          />
        </section>

        {tags.map((tag) => (
          <section
            key={tagKey(tag.name)}
            className="docs-section"
            id={tagAnchor(tag.name)}
            aria-labelledby={`${tagAnchor(tag.name)}-titre`}
          >
            <h2 id={`${tagAnchor(tag.name)}-titre`}>{tag.name}</h2>
            <Prose text={tag.description} />
            <div className="docs-operations">
              {operations
                .filter((op) => op.tag === tag.name)
                .map((op) => (
                  <OperationView key={op.id} doc={doc} op={op} server={server} scopeLabels={scopeLabels} />
                ))}
            </div>
          </section>
        ))}

        {errors.length > 0 && (
          <section className="docs-section" id="erreurs" aria-labelledby="docs-erreurs">
            <h2 id="docs-erreurs">{t('Erreurs partagées')}</h2>
            <p>
              {t(
                "Ces erreurs reviennent d'une route à l'autre. Elles sont réunies ici par statut, avec toutes leurs causes ; chaque route ne liste que celles qui la concernent. Un script doit tester le champ",
              )}{' '}
              <code className="code-inline">code</code>
              {t(', stable quand il est présent, plutôt que le message.')}
            </p>
            <ul className="docs-responses">
              {errors.map((error) => (
                <li key={error.status} className="docs-response">
                  <p className="docs-response__head">
                    <span className="docs-status docs-status--error">{error.status}</span>
                  </p>
                  {error.paragraphs.map((paragraph) => (
                    <p key={paragraph}>
                      <Inline text={paragraph} />
                    </p>
                  ))}
                  <Headers headers={error.headers} />
                  <Examples examples={error.examples} kind="error" status={error.status} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  )
}
