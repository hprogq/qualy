import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import { useLocale } from '@qualy/web-i18n'
import { LoadFailure, PageLink, useLoadFailure } from '@qualy/web-runtime'
import { CheckIcon, ChevronRightIcon } from 'lucide-react'
import type { FormulaTemplateDetail } from '../../api.ts'
import { cellWords, columnsOf } from '../examples/columns.ts'
import { useShortWhen } from '../words/when-words.ts'
import { lineStyles as l } from '../list/line-styles.ts'
import { MoreKey } from '../list/MoreKey.tsx'
import { ParameterList, Waiting } from '../list/parts.tsx'
import { amountWords } from '../words/amount-words.ts'
import type { TemplateSide } from './template-sides.ts'
import { useTemplateCopies, useTemplateVersions } from './use-template-lists.ts'
import * as m from '#messages'

// What there is to know of somebody else's formula beside its code: what it
// has to be told, the examples its author gave of it, the versions that are
// offered, and what this reader has made of it.

const styles = stylex.create({
  example: {
    paddingBlock: '10px 11px',
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  head: { display: 'flex', alignItems: 'baseline', gap: 12 },
  name: { minWidth: 0, flexGrow: 1, fontWeight: 500, overflowWrap: 'anywhere' },
  amount: { flexShrink: 0, fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
  told: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 16,
    rowGap: 2,
    margin: 0,
    marginBlockStart: 3,
    fontSize: 13,
    lineHeight: '20px',
  },
  pair: { display: 'inline-flex', gap: 6 },
  what: { color: tokens.mutedForeground },
  value: { margin: 0 },
  key: {
    boxSizing: 'border-box',
    borderInlineWidth: 0,
    borderTopWidth: 0,
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    fontSize: 'inherit',
    lineHeight: 'inherit',
    cursor: 'pointer',
  },
  here: { flexShrink: 0, color: tokens.foreground },
  notes: {
    display: 'block',
    marginBlockStart: 2,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
  },
})

function Examples({
  parameters,
  examples,
}: {
  readonly parameters: NormalizedInputSchema
  readonly examples: FormulaTemplateDetail['examples']
}) {
  const locale = useLocale()
  const columns = columnsOf(parameters, locale)
  if (examples.length === 0) return <p {...stylex.props(l.none)}>{m.review_noExamples()}</p>
  return (
    <ul data-testid="template-examples" {...stylex.props(l.list)}>
      {examples.map(({ name, input, expected }, index) => {
        const values = (typeof input === 'object' && input !== null ? input : {}) as Readonly<
          Record<string, unknown>
        >
        return (
          <li key={index} data-testid="template-example" {...stylex.props(l.seat, styles.example)}>
            <div {...stylex.props(styles.head)}>
              <span {...stylex.props(styles.name)}>{name}</span>
              <span {...stylex.props(styles.amount)}>{amountWords(expected)}</span>
            </div>
            <dl {...stylex.props(styles.told)}>
              {columns.map(({ key, title, schema }) => (
                <div key={key} {...stylex.props(styles.pair)}>
                  <dt {...stylex.props(styles.what)}>{title}</dt>
                  <dd {...stylex.props(styles.value)}>{cellWords(schema, values[key], locale)}</dd>
                </div>
              ))}
            </dl>
          </li>
        )
      })}
    </ul>
  )
}

/** why a tab has no lines yet, or none at all */
function Without({
  read,
}: {
  readonly read: {
    readonly isLoadingError: boolean
    readonly error: unknown
    readonly isFetching: boolean
    readonly refetch: () => unknown
  }
}) {
  const loadFailure = useLoadFailure()
  return read.isLoadingError ? (
    <LoadFailure
      size="section"
      failure={loadFailure.of(read.error)}
      onRetry={() => void read.refetch()}
      retrying={read.isFetching}
    />
  ) : (
    <Waiting />
  )
}

function Versions({
  versionId,
  onVersion,
}: {
  readonly versionId: string
  readonly onVersion: (versionId: string) => void
}) {
  const locale = useLocale()
  const when = useShortWhen()
  const read = useTemplateVersions(versionId)
  if (read.data === undefined) return <Without read={read} />
  return (
    <div {...stylex.props(l.list)}>
      <ul data-testid="template-versions" {...stylex.props(l.lines)}>
        {read.data.pages.flatMap(({ items }) =>
          items.map((one) => {
            const here = one.versionId === versionId
            return (
              <li key={one.versionId}>
                <button
                  type="button"
                  aria-current={here || undefined}
                  onClick={() => onVersion(one.versionId)}
                  {...stylex.props(l.line, l.leads, styles.key, stylex.defaultMarker())}
                >
                  <span {...stylex.props(l.words)}>
                    <span {...stylex.props(l.name)}>{one.releaseName}</span>
                    {one.releaseNotes !== null && (
                      <span {...stylex.props(styles.notes)}>{one.releaseNotes}</span>
                    )}
                  </span>
                  <span {...stylex.props(l.when)}>{when(one.publishedAt, locale)}</span>
                  {here ? (
                    <CheckIcon size={16} aria-hidden {...stylex.props(styles.here)} />
                  ) : (
                    <ChevronRightIcon size={16} aria-hidden {...stylex.props(l.onward)} />
                  )}
                </button>
              </li>
            )
          }),
        )}
      </ul>
      <MoreKey read={read} />
    </div>
  )
}

/** what this reader has started from it, and from which version */
function Copies({ template }: { readonly template: FormulaTemplateDetail }) {
  const read = useTemplateCopies(template.versionId)
  if (read.data === undefined) return <Without read={read} />
  return (
    <div {...stylex.props(l.list)}>
      <ul data-testid="template-copies" {...stylex.props(l.lines)}>
        {read.data.pages.flatMap(({ items }) =>
          items.map((one) => (
            <li key={one.functionId}>
              <PageLink
                page="assessment-formula/editor"
                params={{ functionId: one.functionId }}
                className={stylex.props(l.line, l.leads, stylex.defaultMarker()).className}
              >
                <span {...stylex.props(l.words)}>
                  <span {...stylex.props(l.name)}>{one.name}</span>
                  <span {...stylex.props(l.under)}>
                    {one.versionNo < template.newestVersionNo
                      ? m.templates_copiedOlder({ release: one.releaseName })
                      : m.templates_copiedVersion({ release: one.releaseName })}
                  </span>
                </span>
                <ChevronRightIcon size={16} aria-hidden {...stylex.props(l.onward)} />
              </PageLink>
            </li>
          )),
        )}
      </ul>
      <MoreKey read={read} />
    </div>
  )
}

export function TemplateTab({
  side,
  template,
  onVersion,
}: {
  readonly side: TemplateSide
  readonly template: FormulaTemplateDetail
  readonly onVersion: (versionId: string) => void
}) {
  switch (side) {
    case 'parameters':
      return <ParameterList parameters={template.parameters} />
    case 'examples':
      return <Examples parameters={template.parameters} examples={template.examples} />
    case 'versions':
      return <Versions versionId={template.versionId} onVersion={onVersion} />
    case 'copies':
      return <Copies template={template} />
  }
}
