import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useLoadFailure } from '@qualy/web-runtime'
import { AsyncSection, Feedback } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { OutlineRows } from '@qualy/ui/outline'
import { useList } from '@qualy/web-i18n'
import { type Part, PartDot, PartKeys, PartStrip } from '@qualy/web-table/part-bar'
import { type ImportIssue, sayIssue } from './import-issues.ts'
import type { ImportColumn, Importing, PreviewRow } from './use-import.ts'
import * as m from '#messages'

// What the list holds: the columns the template asks for until there is a
// file, and then every row of the file that needs a look, with what is wrong
// with it - or that nothing is.

/** as many rows as are drawn at once; the others come a press at a time */
const SHOWN = 100
/** as many choices as are named in the list of columns */
const NAMED = 6

const styles = stylex.create({
  pane: { display: 'flex', minHeight: 0, flexGrow: 1, flexDirection: 'column' },
  scroll: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: { default: 'auto', [breakpoints.phone]: 'visible' },
    overflowX: 'auto',
    overscrollBehavior: 'none',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
  inset: { paddingInline: { default: 26, [breakpoints.phone]: 0 } },
  title: { margin: 0, fontSize: 14, lineHeight: '22px', fontWeight: 600 },
  columns: { paddingBlock: { default: '20px 26px', [breakpoints.phone]: 0 } },
  columnList: { margin: 0, marginBlockStart: 6 },
  column: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(0, 34%) 56px minmax(0, 1fr)',
      [breakpoints.phone]: 'minmax(0, 1fr) auto',
    },
    columnGap: 12,
    paddingBlock: 11,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    lineHeight: '22px',
  },
  columnName: { fontWeight: 500, overflowWrap: 'anywhere' },
  must: { margin: 0, color: tokens.mutedForeground },
  columnSays: {
    margin: 0,
    gridColumn: { default: 'auto', [breakpoints.phone]: '1 / -1' },
    color: tokens.surfaceMutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  tally: {
    flexShrink: 0,
    paddingBlockStart: { default: 16, [breakpoints.phone]: 0 },
    paddingBlockEnd: 10,
  },
  line: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 16, rowGap: 4 },
  strip: { marginBlockStart: 6 },
  passed: { margin: 0, marginBlockStart: 6, fontSize: 13, color: tokens.mutedForeground },
  table: {
    width: '100%',
    minWidth: 600,
    borderCollapse: 'separate',
    borderSpacing: 0,
    tableLayout: 'fixed',
  },
  head: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 1,
    boxSizing: 'border-box',
    height: 38,
    paddingBlock: 0,
    paddingInline: 12,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    textAlign: 'start',
    fontSize: 13,
    fontWeight: 500,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    backgroundColor: tokens.surfaceInset,
  },
  cell: {
    boxSizing: 'border-box',
    paddingBlock: 8,
    paddingInline: 12,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    lineHeight: '21px',
    verticalAlign: 'middle',
    overflowWrap: 'anywhere',
    textWrap: 'var(--q-tidy-wrap)',
  },
  first: { paddingInlineStart: 26 },
  last: { paddingInlineEnd: 22 },
  noColumn: { width: 66 },
  whoColumn: { width: 150 },
  issueColumn: { width: '34%' },
  number: {
    display: 'block',
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  quiet: { color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  name: { fontWeight: 500 },
  issue: { display: 'flex', alignItems: 'baseline', gap: 8 },
  bad: { color: tokens.danger },
  // ---- in the hand: a block to each row ----
  blocks: { display: { default: 'none', [breakpoints.phone]: 'block' } },
  wide: { display: { default: 'block', [breakpoints.phone]: 'none' } },
  block: {
    paddingBlock: 12,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    lineHeight: '22px',
  },
  blockHead: { display: 'flex', alignItems: 'baseline', gap: 9 },
  at: { marginInlineStart: 'auto', flexShrink: 0, fontSize: 13, color: tokens.mutedForeground },
  none: {
    margin: 0,
    paddingBlock: 44,
    paddingInline: 26,
    textAlign: 'center',
    color: tokens.surfaceMutedForeground,
  },
  more: { display: 'flex', justifyContent: 'center', paddingBlock: 14 },
  sure: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 10,
    minHeight: 46,
    paddingInline: { default: 26, [breakpoints.phone]: layout.pageGutter },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 9%, ${tokens.surface})`,
    cursor: 'pointer',
  },
  refused: { paddingBlock: { default: 20, [breakpoints.phone]: 0 } },
  refusedTitle: { margin: 0, fontWeight: 600, color: tokens.danger },
  reasons: { margin: 0, marginBlockStart: 6, paddingInlineStart: 18, lineHeight: '24px' },
})

function Columns({ columns }: { columns: readonly ImportColumn[] }) {
  const listed = useList()
  const number = useTerm(authTerms.businessNumber)
  const says = ({ kind, type, choices }: ImportColumn): string => {
    if (kind === 'number') return m.office_columnNumber()
    if (kind === 'name') return m.office_columnName()
    if (kind === 'basis') return m.office_columnBasis()
    switch (type) {
      case 'choice': {
        const named = listed(choices.slice(0, NAMED).map(({ label }) => label))
        return choices.length > NAMED
          ? m.office_columnChoices({ named, count: choices.length })
          : named
      }
      case 'integer':
        return m.office_columnInteger()
      case 'decimal':
        return m.office_columnDecimal()
      case 'date':
        return m.office_columnDate()
      case 'boolean':
        return m.office_columnYesNo()
      default:
        return m.office_columnText()
    }
  }
  return (
    <div {...stylex.props(styles.inset, styles.columns)}>
      <h3 {...stylex.props(styles.title)}>{m.office_columns()}</h3>
      <dl data-testid="import-columns" {...stylex.props(styles.columnList)}>
        {columns.map((column) => (
          <div key={`${column.kind} ${column.key}`} {...stylex.props(styles.column)}>
            <dt {...stylex.props(styles.columnName)}>
              {column.kind === 'number' ? number : column.name}
            </dt>
            <dd {...stylex.props(styles.must)}>
              {column.must ? m.office_must() : m.office_mayBlank()}
            </dd>
            <dd {...stylex.props(styles.columnSays)}>{says(column)}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

type Which = 'all' | 'bad' | 'unsure'

/** the part of the window that says what is in the list */
export function ImportRows({ importing }: { importing: Importing }) {
  const failures = useLoadFailure()
  const number = useTerm(authTerms.businessNumber)
  const [which, setWhich] = useState<Which | null>(null)
  const [most, setMost] = useState(SHOWN)
  const { columns, file, refusal, answer, told } = importing
  const asked = columns.data?.columns ?? []
  const own = asked.filter(({ kind }) => kind === 'evidence' || kind === 'recognition')
  const names = new Map(own.map(({ kind, key, name }) => [`${kind}.${key}`, name]))
  const say = (issue: ImportIssue, found: string | null = null) =>
    sayIssue(issue, { number, columns: names, found })
  if (file === null || columns.data === undefined)
    return (
      <div {...stylex.props(styles.scroll)}>
        <AsyncSection
          pending={columns.isPending && !columns.isError}
          error={columns.isError && columns.data === undefined ? failures.of(columns.error) : null}
          retrying={columns.isFetching}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void columns.refetch()}
          skeleton={<OutlineRows single rows={5} height={40} />}
        >
          {columns.data?.refused == null ? (
            <Columns columns={asked} />
          ) : (
            <p {...stylex.props(styles.none)}>{m.office_importNeedsFiles()}</p>
          )}
        </AsyncSection>
      </div>
    )
  if (refusal !== null)
    return (
      <div
        role="alert"
        data-testid="import-refused"
        {...stylex.props(styles.inset, styles.refused)}
      >
        <p {...stylex.props(styles.refusedTitle)}>{m.office_fileUnreadable()}</p>
        <ul {...stylex.props(styles.reasons)}>
          {(refusal.says === null ? refusal.issues.map((one) => say(one)) : [refusal.says]).map(
            (one) => (
              <li key={one}>{one}</li>
            ),
          )}
        </ul>
      </div>
    )
  if (answer === undefined) return <p {...stylex.props(styles.none)}>{m.office_importReading()}</p>
  const parts: readonly Part[] = [
    { key: 'all', name: m.queue_actAll(), tone: 'ink', many: told.rows.length },
    ...(told.bad.length === 0
      ? []
      : [{ key: 'bad', name: m.office_rowsBad(), tone: 'halted' as const, many: told.bad.length }]),
    ...(told.unsure.length === 0
      ? []
      : [
          {
            key: 'unsure',
            name: m.office_rowsUnsure(),
            tone: 'due' as const,
            many: told.unsure.length,
          },
        ]),
  ]
  const drawn: readonly Part[] = [
    { key: 'fine', name: '', tone: 'settled', many: told.fine },
    { key: 'unsure', name: '', tone: 'due', many: told.unsure.length },
    { key: 'bad', name: '', tone: 'halted', many: told.bad.length },
  ]
  const rows: readonly PreviewRow[] =
    which === 'all'
      ? told.rows
      : which === 'bad'
        ? told.bad
        : which === 'unsure'
          ? told.unsure
          : [...told.bad, ...told.unsure].toSorted((a, b) => a.rowNo - b.rowNo)
  const shown = rows.slice(0, most)
  const valueOf = (row: PreviewRow, { kind, key, type, choices }: ImportColumn): ReactNode => {
    const from = (kind === 'evidence' ? row.payloadPreview : row.recognitionPreview) as Record<
      string,
      unknown
    >
    const value = Object.hasOwn(from, key) ? from[key] : undefined
    if (value === undefined || value === null) return null
    if (type === 'choice') return choices.find((one) => one.value === value)?.label ?? String(value)
    if (typeof value === 'boolean') return (value ? m.recognition_yes : m.recognition_no)()
    return String(value)
  }
  const issues = (row: PreviewRow) =>
    row.issues.length === 0 ? (
      <span {...stylex.props(styles.quiet)}>{m.office_rowFine()}</span>
    ) : (
      row.issues.map((issue, at) => (
        <span
          key={at}
          data-reason={issue.reason}
          {...stylex.props(styles.issue, issue.severity === 'error' && styles.bad)}
        >
          <PartDot tone={issue.severity === 'error' ? 'halted' : 'due'} />
          {say(issue, row.matchedParticipant?.displayName ?? null)}
        </span>
      ))
    )
  // the file's own word for them, for somebody to see it is not the roster's
  const nameOf = (row: PreviewRow) =>
    row.displayNameFromFile || row.matchedParticipant?.displayName || m.office_rowUnknown()
  return (
    <div {...stylex.props(styles.pane)}>
      <div data-testid="import-tally" {...stylex.props(styles.inset, styles.tally)}>
        <div {...stylex.props(styles.line)}>
          <h3 {...stylex.props(styles.title)}>{m.office_rows({ count: told.rows.length })}</h3>
          <PartKeys
            label={m.office_byIssue()}
            parts={parts}
            chosen={which === null ? [] : [which]}
            onToggle={(key) => {
              setWhich(which === key ? null : (key as Which))
              setMost(SHOWN)
            }}
          />
        </div>
        <div {...stylex.props(styles.strip)}>
          <PartStrip parts={drawn} chosen={[]} pieces={60} />
        </div>
        {answer.summary.blank > 0 && (
          <p data-testid="import-blank" {...stylex.props(styles.passed)}>
            {m.office_rowsBlank({ count: answer.summary.blank })}
          </p>
        )}
      </div>
      <div {...stylex.props(styles.scroll)}>
        {rows.length === 0 ? (
          <p {...stylex.props(styles.none)}>{m.office_rowsAllFine()}</p>
        ) : (
          <>
            <div {...stylex.props(styles.wide)}>
              <table aria-label={m.office_listContent()} {...stylex.props(styles.table)}>
                <thead>
                  <tr>
                    <th scope="col" {...stylex.props(styles.head, styles.first, styles.noColumn)}>
                      {m.office_rowNo()}
                    </th>
                    <th scope="col" {...stylex.props(styles.head, styles.whoColumn)}>
                      {m.records_participant()}
                    </th>
                    {own.map(({ kind, key, name }) => (
                      <th
                        key={`${kind} ${key}`}
                        scope="col"
                        title={name}
                        {...stylex.props(styles.head)}
                      >
                        {name}
                      </th>
                    ))}
                    <th scope="col" {...stylex.props(styles.head, styles.last, styles.issueColumn)}>
                      {m.office_issues()}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((row) => (
                    <tr key={row.rowNo} data-row={row.rowNo}>
                      <td {...stylex.props(styles.cell, styles.first, styles.quiet)}>
                        {row.rowNo}
                      </td>
                      <td {...stylex.props(styles.cell)}>
                        <span
                          {...stylex.props(
                            styles.name,
                            row.matchedParticipant === null && styles.quiet,
                          )}
                        >
                          {nameOf(row)}
                        </span>
                        <span {...stylex.props(styles.number)}>{row.businessNo}</span>
                      </td>
                      {own.map((column) => (
                        <td key={`${column.kind} ${column.key}`} {...stylex.props(styles.cell)}>
                          {valueOf(row, column)}
                        </td>
                      ))}
                      <td {...stylex.props(styles.cell, styles.last)}>{issues(row)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div {...stylex.props(styles.blocks)}>
              {shown.map((row) => (
                <div key={row.rowNo} data-block={row.rowNo} {...stylex.props(styles.block)}>
                  <div {...stylex.props(styles.blockHead)}>
                    <span {...stylex.props(styles.name)}>{nameOf(row)}</span>
                    <span {...stylex.props(styles.quiet)}>{row.businessNo}</span>
                    <span {...stylex.props(styles.at)}>{m.office_rowAt({ row: row.rowNo })}</span>
                  </div>
                  {which !== null && (
                    <div {...stylex.props(styles.quiet)}>
                      {own
                        .map((column) => valueOf(row, column))
                        .filter((value) => value !== null && value !== '')
                        .join(m.records_comma())}
                    </div>
                  )}
                  {issues(row)}
                </div>
              ))}
            </div>
            {rows.length > shown.length && (
              <div {...stylex.props(styles.more)}>
                <Button variant="outline" onClick={() => setMost(most + SHOWN)}>
                  {m.office_moreRows({ count: Math.min(SHOWN, rows.length - shown.length) })}
                </Button>
              </div>
            )}
          </>
        )}
        <Feedback message={importing.problem} />
      </div>
      {told.bad.length === 0 && told.unsure.length > 0 && (
        <label {...stylex.props(styles.sure)}>
          <Checkbox checked={importing.checked} onCheckedChange={importing.setChecked} />
          {m.office_rowsChecked({ count: told.unsure.length })}
        </label>
      )}
    </div>
  )
}
