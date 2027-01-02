import { useId, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { a11yStyles } from '@qualy/ui/visually-hidden'
import type { PaperTree } from '../../paper/tree.ts'
import { setupPage } from '../shape.stylex.ts'
import { GroupDial } from './GroupDial.tsx'
import { groupLines, mostWords } from './group-lines.ts'
import * as m from '#messages'

// Which group of the paper the points of a question are added to: every group
// there is with the most it gives, and the share it has of all the points.

const styles = stylex.create({
  part: {
    display: { default: 'block', [setupPage.narrow]: 'grid' },
    gridTemplateColumns: '216px minmax(0, 1fr)',
    alignItems: 'center',
    alignSelf: 'start',
    boxSizing: 'border-box',
    marginBlockStart: { default: 0, [setupPage.narrow]: 38 },
    paddingBlock: { default: '20px 12px', [setupPage.narrow]: '18px 16px' },
    paddingInline: { default: 12, [setupPage.middling]: 8, [setupPage.narrow]: 14 },
    borderRadius: 20,
    backgroundColor: tokens.surfaceInset,
    boxShadow: `0 0 0 1px ${tokens.border}`,
  },
  heading: {
    gridColumnStart: 1,
    gridColumnEnd: -1,
    margin: 0,
    paddingInline: 10,
    fontSize: 16,
    lineHeight: '24px',
    fontWeight: 600,
  },
  owes: { marginInlineStart: 10, fontSize: 13, fontWeight: 400, color: tokens.warningForeground },
  list: {
    display: 'grid',
    // never wider than its room, however long a name is
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: 1,
    maxHeight: { default: 'max(320px, 52vh)', [setupPage.narrow]: 320 },
    marginBlockStart: { default: 18, [setupPage.narrow]: 8 },
    overflowY: 'auto',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    // the ring round the chosen one is not cut off at its sides
    padding: 1,
  },
  line: {
    position: 'relative',
    display: 'flex',
    boxSizing: 'border-box',
    minHeight: 40,
    alignItems: 'center',
    gap: 10,
    paddingBlock: 6,
    paddingInlineEnd: 12,
    borderRadius: 11,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    boxShadow: {
      default: 'none',
      ':has(:focus-visible)': `inset 0 0 0 2px ${tokens.focusRing}`,
    },
    cursor: 'pointer',
  },
  deep: { minHeight: 34, fontSize: 13.5 },
  inset: (depth: number) => ({ paddingInlineStart: depth === 0 ? 12 : 24 + (depth - 1) * 14 }),
  chosen: {
    backgroundColor: { default: tokens.surface, ':hover': tokens.surface },
    boxShadow: {
      default: `0 0 0 1px ${tokens.border}`,
      ':has(:focus-visible)': `0 0 0 2px ${tokens.focusRing}`,
    },
  },
  mark: {
    width: 5,
    height: 14,
    flexShrink: 0,
    borderRadius: 1.5,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 20%, transparent)`,
    transitionProperty: 'background-color',
    transitionDuration: '200ms',
  },
  markDeep: { width: 4, height: 10 },
  markOn: { backgroundColor: tokens.foreground },
  name: {
    minWidth: 0,
    flexGrow: 1,
    fontWeight: 500,
    // two that differ in their last words are told apart
    overflowWrap: 'anywhere',
  },
  nameDeep: { fontWeight: 400, color: tokens.surfaceMutedForeground },
  nameOn: { fontWeight: 600, color: tokens.foreground },
  most: {
    flexShrink: 0,
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
})

export function GroupPart({
  tree,
  value,
  owes,
  onPick,
}: {
  tree: PaperTree
  /** empty while none is chosen */
  value: string
  owes: string | undefined
  onPick: (groupId: string) => void
}) {
  const seat = useId()
  // the one the pointer is on is shown on the ring before it is chosen
  const [near, setNear] = useState<string | null>(null)
  return (
    <aside aria-labelledby={seat} data-testid="setup-group" {...stylex.props(styles.part)}>
      <h2 id={seat} {...stylex.props(styles.heading)}>
        {m.items_fieldGroup()}
        {owes !== undefined && <span {...stylex.props(styles.owes)}>{owes}</span>}
      </h2>
      <GroupDial tree={tree} at={near ?? value} />
      <div role="radiogroup" aria-labelledby={seat} {...stylex.props(styles.list)}>
        {groupLines(tree).map(({ group, name, depth }) => {
          const on = group.id === value
          return (
            <label
              key={group.id}
              data-group={group.id}
              onPointerEnter={() => setNear(group.id)}
              onPointerLeave={() => setNear(null)}
              {...stylex.props(
                styles.line,
                depth > 0 && styles.deep,
                styles.inset(depth),
                on && styles.chosen,
              )}
            >
              <input
                type="radio"
                name={`${seat}-group`}
                value={group.id}
                checked={on}
                onChange={() => onPick(group.id)}
                {...stylex.props(a11yStyles.visuallyHidden)}
              />
              <span
                aria-hidden
                {...stylex.props(styles.mark, depth > 0 && styles.markDeep, on && styles.markOn)}
              />
              <span
                {...stylex.props(styles.name, depth > 0 && styles.nameDeep, on && styles.nameOn)}
              >
                {name}
              </span>
              <span {...stylex.props(styles.most)}>{mostWords(group)}</span>
            </label>
          )
        })}
      </div>
    </aside>
  )
}
