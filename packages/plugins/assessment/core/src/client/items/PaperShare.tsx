import * as stylex from '@stylexjs/stylex'
import { PencilIcon } from 'lucide-react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'

import { amountOf, trimAmount, unitsOf } from '../entry/model.ts'
import { type TreeGroup } from './paper.ts'
import * as m from '#messages'

// The paper itself, as the first line of its table: what it is called, what
// it is worth, and how much of that its sections have been given.
//
// What the rows cannot answer is said here: the bar says it at a glance and
// the words beside it put a number on it. Anything actually wrong - sections
// adding up past the total, a section with no limit at all - is said in
// words, because an exception is worth space and a steady state is not.

const styles = stylex.create({
  strip: {
    display: 'flex',
    minHeight: 44,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 4,
    paddingInline: 16,
    paddingBlock: 6,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  name: {
    minWidth: 0,
    margin: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13.5,
    fontWeight: 600,
  },
  limits: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  limitRule: {
    width: 1,
    height: 10,
    flexShrink: 0,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 12%, transparent)`,
  },
  edit: { flexShrink: 0, color: tokens.mutedForeground },
  // takes what the line has left, and a line of its own where that is little
  share: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '15rem',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  words: { flexShrink: 0, whiteSpace: 'nowrap' },
  sentence: { minWidth: 0, textWrap: 'pretty' },
  over: { fontWeight: 500, color: tokens.danger },
  bar: {
    display: 'flex',
    minWidth: 0,
    maxWidth: 320,
    height: 6,
    flexGrow: 1,
    gap: 2,
    overflow: 'hidden',
    borderRadius: '9999px',
    backgroundColor: tokens.surfaceMuted,
  },
  // Four steps of one hue, not four unrelated colours: the segments are shares
  // of a single paper's cap, and what a reader compares is their lengths. The
  // previous four `var(--chart-N)` were declared by the utility sheet this
  // product retired, so every segment had been painting transparent.
  segment0: { backgroundColor: tokens.primary },
  segment1: { backgroundColor: `color-mix(in oklab, ${tokens.primary} 76%, ${tokens.surface})` },
  segment2: { backgroundColor: `color-mix(in oklab, ${tokens.primary} 52%, ${tokens.surface})` },
  segment3: { backgroundColor: `color-mix(in oklab, ${tokens.primary} 30%, ${tokens.surface})` },
})

/** the ramp, in order, so a segment picks its step by position */
const segments = [styles.segment0, styles.segment1, styles.segment2, styles.segment3] as const

export function PaperShare({
  paper,
  roots,
  onEdit,
}: {
  paper: TreeGroup
  roots: readonly TreeGroup[]
  /** absent where the round is closed and nothing of it changes */
  onEdit?: (() => void) | undefined
}) {
  const name = paper.name.trim() === '' ? m.items_groupUnnamed() : paper.name
  const capped = roots.length > 0 && roots.every((group) => group.cap !== null)
  const held = roots.reduce((total, group) => total + unitsOf(group.cap ?? 0), 0)
  const total = paper.cap === null ? null : unitsOf(paper.cap)
  const sum = capped ? amountOf(held) : null
  const over = sum !== null && total !== null && held > total

  return (
    <div {...stylex.props(styles.strip)} data-testid="paper-share">
      <h2 {...stylex.props(styles.name)}>{name}</h2>
      <span {...stylex.props(styles.limits)} data-testid="paper-limits">
        <span>
          {m.items_paperTotal()}{' '}
          {paper.cap === null ? m.items_structureUncapped() : trimAmount(paper.cap)}
        </span>
        <span aria-hidden {...stylex.props(styles.limitRule)} />
        <span>
          {paper.floor === null
            ? m.items_paperFloorNone()
            : `${m.items_groupFloor()} ${trimAmount(paper.floor)}`}
        </span>
      </span>
      {onEdit !== undefined && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={stylex.props(styles.edit).className}
          aria-label={m.items_paperEditOf({ name })}
          title={m.items_paperEdit()}
          onClick={onEdit}
        >
          <PencilIcon aria-hidden />
        </Button>
      )}
      <div {...stylex.props(styles.share)}>
        {sum === null ? (
          roots.length > 0 && (
            <span {...stylex.props(styles.sentence)}>{m.items_paperCapUnset()}</span>
          )
        ) : over ? (
          <span {...stylex.props(styles.sentence, styles.over)}>
            {m.items_paperCapOver({ sum, total: trimAmount(paper.cap!) })}
          </span>
        ) : (
          <>
            {/* measured against the paper, so the part nobody has handed out
                yet reads as the part nobody has handed out */}
            {total !== null && total > 0 && (
              <div {...stylex.props(styles.bar)} aria-hidden>
                {roots.map((group, index) => (
                  <div
                    key={group.id}
                    {...stylex.props(segments[index % segments.length])}
                    style={{ width: `${(unitsOf(group.cap ?? 0) / total) * 100}%` }}
                  />
                ))}
              </div>
            )}
            <span {...stylex.props(styles.words)}>
              {total === null
                ? m.items_paperAllocatedFree({ sum })
                : m.items_paperAllocated({ sum, total: trimAmount(paper.cap!) })}
            </span>
          </>
        )}
      </div>
    </div>
  )
}
