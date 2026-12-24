import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'

import { Tag } from './Rows.tsx'
import type { Change } from './compare.ts'
import type { EditorArea } from './draft/problem.ts'
import { AREA_LABEL } from './words.ts'
import * as m from '#messages'

// What is different between two compositions of a question, part by part:
// the setting, what it said, and what it says now.

const styles = stylex.create({
  list: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 12 },
  part: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 6 },
  partName: { margin: 0, fontSize: 12, fontWeight: 500, color: tokens.mutedForeground },
  rows: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    margin: 0,
    paddingBlock: 1,
    paddingInlineStart: 10,
    borderInlineStartWidth: 2,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.border,
  },
  row: { minWidth: 0 },
  name: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    margin: 0,
    fontSize: 13,
    fontWeight: 500,
    lineHeight: '20px',
    overflowWrap: 'anywhere',
  },
  said: {
    margin: 0,
    fontSize: 13,
    lineHeight: '20px',
    overflowWrap: 'anywhere',
    whiteSpace: 'pre-line',
  },
  // a clause or a note may run to a page: enough of it to know it by, the
  // rest in the form itself
  clamped: {
    display: '-webkit-box',
    overflow: 'hidden',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 4,
  },
  from: { color: tokens.mutedForeground, textDecorationLine: 'line-through' },
  arrow: { marginInline: 6, color: tokens.mutedForeground },
  quiet: { color: tokens.mutedForeground },
})

const KIND_WORDS: Record<Change['kind'], () => string> = {
  added: m.items_changeAdded,
  removed: m.items_changeRemoved,
  changed: m.items_changeMade,
}

/** past this many characters a value stands on lines of its own */
const LONG = 24

const isLong = (value: string | undefined): boolean =>
  value !== undefined && (value.length > LONG || value.includes('\n'))

export function ChangeList({ changes }: { changes: readonly Change[] }) {
  const areas = [...new Set(changes.map((one) => one.area))]
  return (
    <div {...stylex.props(styles.list)} data-testid="change-list">
      {areas.map((area) => (
        <Part key={area} area={area} changes={changes.filter((one) => one.area === area)} />
      ))}
      {changes.length === 0 && (
        <p {...stylex.props(styles.said, styles.quiet)}>{m.items_changeNone()}</p>
      )}
    </div>
  )
}

function Part({ area, changes }: { area: EditorArea; changes: readonly Change[] }) {
  return (
    <section {...stylex.props(styles.part)} data-area={area}>
      <h4 {...stylex.props(styles.partName)}>{AREA_LABEL[area]()}</h4>
      <ul {...stylex.props(styles.rows)}>
        {changes.map((change, index) => (
          // nothing about a line is its own: two may well read alike
          <li
            key={index}
            {...stylex.props(styles.row)}
            data-testid="change"
            data-kind={change.kind}
          >
            <p {...stylex.props(styles.name)}>
              {change.name}
              {/* a change its two sides cannot be put in words for says at least that */}
              {(change.kind !== 'changed' ||
                (change.from === undefined && change.to === undefined)) && (
                <Tag>{KIND_WORDS[change.kind]()}</Tag>
              )}
            </p>
            <Said change={change} />
          </li>
        ))}
      </ul>
    </section>
  )
}

/** the two sides of a change on one line, or one under the other where they are sentences */
function Said({ change }: { change: Change }) {
  const { from, to } = change
  if (from === undefined && to === undefined) return null
  if (isLong(from) || isLong(to)) {
    return (
      <>
        {from !== undefined && (
          <p {...stylex.props(styles.said, styles.clamped, styles.from)} title={from}>
            <VisuallyHidden>{m.items_changeFrom()}</VisuallyHidden>
            {from}
          </p>
        )}
        {to !== undefined && (
          <p {...stylex.props(styles.said, styles.clamped)} title={to}>
            <VisuallyHidden>{m.items_changeTo()}</VisuallyHidden>
            {to}
          </p>
        )}
      </>
    )
  }
  return (
    <p {...stylex.props(styles.said, change.kind !== 'changed' && styles.quiet)}>
      {from !== undefined && <span {...stylex.props(styles.from)}>{from}</span>}
      {from !== undefined && to !== undefined && (
        <>
          <span aria-hidden {...stylex.props(styles.arrow)}>
            →
          </span>
          <VisuallyHidden>{m.items_changeTo()}</VisuallyHidden>
        </>
      )}
      {to}
    </p>
  )
}
