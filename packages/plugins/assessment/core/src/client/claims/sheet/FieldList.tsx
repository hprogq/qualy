import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'
import { AttachmentLink } from '../../entry/AttachmentLink.tsx'
import type { FieldLine, FieldTable } from './fields.ts'
import * as m from '#messages'

// What was filed, a row to each field, and beside it what it was determined
// as once somebody has.

const styles = stylex.create({
  head: {
    display: 'grid',
    columnGap: 16,
    gridTemplateColumns: {
      default: '132px minmax(0, 1fr) 132px',
      [breakpoints.phone]: '96px minmax(0, 1fr) 84px',
    },
    paddingBlockStart: 12,
    paddingBlockEnd: 8,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  row: {
    display: 'grid',
    columnGap: 16,
    gridTemplateColumns: {
      default: '132px minmax(0, 1fr)',
      [breakpoints.phone]: '96px minmax(0, 1fr)',
    },
    paddingBlock: 11,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
  },
  // files need the room the determination would have had, and have none
  judged: {
    gridTemplateColumns: {
      default: '132px minmax(0, 1fr) 132px',
      [breakpoints.phone]: '96px minmax(0, 1fr) 84px',
    },
  },
  name: { color: tokens.mutedForeground, overflowWrap: 'anywhere' },
  says: { minWidth: 0, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap', textWrap: 'pretty' },
  quiet: { color: tokens.mutedForeground },
  files: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 8, paddingBlock: 2 },
  determined: { minWidth: 0, overflowWrap: 'anywhere' },
  adjusted: {
    marginInlineStart: 8,
    fontSize: 12.5,
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: tokens.warningForeground,
  },
  // three lines of a long answer, and the rest at a press
  clamped: {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 3,
    overflow: 'hidden',
  },
  more: {
    marginBlockStart: 2,
    padding: 0,
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 22%, transparent)`,
    textUnderlineOffset: 4,
    cursor: 'pointer',
  },
})

/** an answer this long is told in three lines until it is asked for */
const LONG = 120
/** files past this many wait behind a press */
const FEW_FILES = 4

function Says({ line }: { line: FieldLine }) {
  const [whole, setWhole] = useState(false)
  if (line.files !== null) {
    const shown = whole ? line.files : line.files.slice(0, FEW_FILES)
    return (
      <div {...stylex.props(styles.files)}>
        {shown.map((id) => (
          <AttachmentLink key={id} attachmentId={id} variant="row" />
        ))}
        {line.files.length > shown.length && (
          <div>
            <button type="button" onClick={() => setWhole(true)} {...stylex.props(styles.more)}>
              {m.claims_allFiles({ count: line.files.length })}
            </button>
          </div>
        )}
      </div>
    )
  }
  const says = line.says ?? ''
  const long = says.length > LONG || says.split('\n').length > 3
  return (
    <div {...stylex.props(styles.says, line.quiet && styles.quiet)}>
      <div {...stylex.props(long && !whole && styles.clamped)}>{says}</div>
      {long && (
        <button
          type="button"
          aria-expanded={whole}
          onClick={() => setWhole(!whole)}
          {...stylex.props(styles.more)}
        >
          {(whole ? m.claims_less : m.claims_more)()}
        </button>
      )}
    </div>
  )
}

/** a line of the list that no field of the form says */
export function BesideFields({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div role="row" {...stylex.props(styles.row)}>
      <span role="rowheader" {...stylex.props(styles.name)}>
        {name}
      </span>
      <div role="cell" {...stylex.props(styles.says)}>
        {children}
      </div>
    </div>
  )
}

export function FieldList({
  table,
  name = m.claims_filed(),
  children,
}: {
  table: FieldTable
  /** what the fields say, where nobody filed them */
  name?: string
  /** what is told of the claim after its own fields */
  children?: ReactNode
}) {
  return (
    <div role="table" aria-label={name} data-testid="claim-fields">
      {/* with one column of answers its head says nothing a reader can see for themselves */}
      {table.judged ? (
        <div role="row" {...stylex.props(styles.head)}>
          <span role="columnheader">{m.claims_field()}</span>
          <span role="columnheader">{m.claims_filed()}</span>
          <span role="columnheader">{m.claims_determined()}</span>
        </div>
      ) : (
        <div role="row">
          <VisuallyHidden>
            <span role="columnheader">{m.claims_field()}</span>
            <span role="columnheader">{name}</span>
          </VisuallyHidden>
        </div>
      )}
      {table.lines.map((line) => (
        <div
          key={line.key}
          role="row"
          data-field={line.key}
          data-adjusted={line.adjusted || undefined}
          {...stylex.props(styles.row, table.judged && line.files === null && styles.judged)}
        >
          <span role="rowheader" {...stylex.props(styles.name)}>
            {line.name}
          </span>
          <div role="cell">
            <Says line={line} />
          </div>
          {table.judged && line.files === null && (
            <span role="cell" {...stylex.props(styles.determined)}>
              {line.determined}
              {line.adjusted && (
                <span {...stylex.props(styles.adjusted)}>{m.claims_adjusted()}</span>
              )}
            </span>
          )}
        </div>
      ))}
      {children}
    </div>
  )
}
