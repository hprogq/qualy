import * as stylex from '@stylexjs/stylex'
import { PencilIcon } from 'lucide-react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'

import { amountOf, trimAmount, unitsOf } from '../entry/model.ts'
import { type TreeGroup } from './paper.ts'
import * as m from '#messages'

// What the paper itself is worth, and how much of that its sections have
// been given: said in the structure card's own head, over the rows.

const styles = stylex.create({
  // The paper's own line inside the structure card: how much of it has been
  // handed out to sections, and the way to change what it is worth.
  strip: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    paddingInline: 16,
    paddingBlock: 10,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  stripLine: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 14,
    rowGap: 6,
  },
  stripBar: { flexGrow: 1, flexShrink: 1, flexBasis: '12rem', minWidth: 0 },
  stripMeta: {
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  editButton: {
    color: tokens.mutedForeground,
  },
  limits: { display: 'inline-flex', alignItems: 'center', gap: 8 },
  limitRule: {
    width: 1,
    height: 10,
    flexShrink: 0,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 12%, transparent)`,
  },
  bar: {
    display: 'flex',
    height: 6,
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
  overNote: {
    margin: 0,
    fontSize: 12,
    fontWeight: 500,
    color: tokens.danger,
  },
  unsetNote: {
    margin: 0,
    fontSize: 12,
    color: tokens.mutedForeground,
  },
})

/** the ramp, in order, so a segment picks its step by position */
const segments = [styles.segment0, styles.segment1, styles.segment2, styles.segment3] as const

/** what the whole paper is worth, and the least it may come to */
export function PaperLimits({ paper }: { paper: TreeGroup }) {
  return (
    <span {...stylex.props(styles.limits)}>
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
  )
}

/**
 * How much of the paper has been handed out to its sections, on the card's
 * first line under its name.
 *
 * What the table cannot answer: the bar says it at a glance and the caption
 * puts a number on it. Anything actually wrong - sections adding up past the
 * total, a section with no limit at all - earns a line of its own, because an
 * exception is worth space and a steady state is not.
 */
export function PaperShare({
  paper,
  roots,
  onEdit,
}: {
  paper: TreeGroup
  roots: readonly TreeGroup[]
  onEdit: () => void
}) {
  const capped = roots.length > 0 && roots.every((group) => group.cap !== null)
  const held = roots.reduce((total, group) => total + unitsOf(group.cap ?? 0), 0)
  const total = paper.cap === null ? null : unitsOf(paper.cap)
  const sum = capped ? amountOf(held) : null
  const over = sum !== null && total !== null && held > total

  return (
    <div {...stylex.props(styles.strip)} data-testid="paper-share">
      <div {...stylex.props(styles.stripLine)}>
        {/* measured against the paper, so the part nobody has handed out yet
            reads as the part nobody has handed out */}
        {sum !== null && total !== null && total > 0 ? (
          <div {...stylex.props(styles.bar, styles.stripBar)} aria-hidden>
            {roots.map((group, index) => (
              <div
                key={group.id}
                {...stylex.props(segments[index % segments.length])}
                style={{
                  width: `${Math.min(100, (unitsOf(group.cap ?? 0) / Math.max(held, total)) * 100)}%`,
                }}
              />
            ))}
          </div>
        ) : (
          <span {...stylex.props(styles.stripBar)}>
            {sum === null && roots.length > 0 && (
              <span {...stylex.props(styles.unsetNote)}>{m.items_paperCapUnset()}</span>
            )}
          </span>
        )}
        {sum !== null && (
          <span {...stylex.props(styles.stripMeta)}>
            {total === null
              ? m.items_paperAllocatedFree({ sum })
              : m.items_paperAllocated({ sum, total: trimAmount(paper.cap!) })}
          </span>
        )}
        <Button
          variant="ghost"
          size="xs"
          className={stylex.props(styles.editButton).className}
          onClick={onEdit}
        >
          <PencilIcon aria-hidden />
          {m.items_paperEdit()}
        </Button>
      </div>
      {over && (
        <p {...stylex.props(styles.overNote)}>
          {m.items_paperCapOver({ sum: sum, total: trimAmount(paper.cap!) })}
        </p>
      )}
    </div>
  )
}
