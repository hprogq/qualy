import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { lineageOf } from '../table/unit-lines.ts'
import type { SourceUnit } from './adding.ts'
import type { Adding } from './use-adding.ts'
import * as m from '#messages'

// The units somebody may add people from, each with how many there still are.
// Those whose people are all on the roster already are put away: a school has
// hundreds of them, and none has anybody left to add.

/** past this many lines only the way to the open unit stands open */
const ALL_OPEN = 60

const styles = stylex.create({
  row: {
    display: 'flex',
    minHeight: { default: 34, [breakpoints.phone]: 48 },
    alignItems: 'center',
    paddingInlineEnd: { default: 12, [breakpoints.phone]: 8 },
    borderRadius: 8,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
  },
  rowOn: { backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted } },
  inset: (depth: number) => ({ paddingInlineStart: Math.min(depth, 9) * 15 }),
  fold: {
    display: 'grid',
    width: { default: 24, [breakpoints.phone]: 32 },
    height: { default: 28, [breakpoints.phone]: 44 },
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: 6,
    color: tokens.mutedForeground,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  bare: { width: { default: 24, [breakpoints.phone]: 32 }, flexShrink: 0 },
  glyph: {
    width: 14,
    height: 14,
    transitionProperty: { default: 'transform', '@media (prefers-reduced-motion: reduce)': 'none' },
    transitionDuration: '160ms',
  },
  open: { transform: 'rotate(90deg)' },
  box: {
    display: 'grid',
    height: { default: 28, [breakpoints.phone]: 44 },
    flexShrink: 0,
    placeItems: 'center',
    paddingInlineEnd: { default: 0, [breakpoints.phone]: 6 },
  },
  name: {
    display: 'flex',
    minWidth: 0,
    minHeight: { default: 32, [breakpoints.phone]: 46 },
    flexGrow: 1,
    alignItems: 'center',
    gap: 10,
    paddingInlineStart: 7,
    textAlign: 'start',
    borderRadius: 6,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  words: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  nameOn: { fontWeight: 600 },
  done: { color: tokens.mutedForeground },
  many: {
    marginInlineStart: 'auto',
    flexShrink: 0,
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  into: {
    display: { default: 'none', [breakpoints.phone]: 'block' },
    width: 16,
    height: 16,
    flexShrink: 0,
    color: tokens.mutedForeground,
  },
  quiet: {
    height: { default: 32, [breakpoints.phone]: 44 },
    marginBlockStart: 6,
    paddingInline: 8,
    fontSize: 13,
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
})

/** the units less those at the top that all the others are under */
const withoutTops = (
  units: readonly SourceUnit[],
  empty: (unit: SourceUnit) => boolean,
): readonly SourceUnit[] => {
  const here = new Set(units.map(({ id }) => id))
  const tops = units.filter(({ parentId }) => parentId === null || !here.has(parentId))
  const [top] = tops
  return tops.length === 1 && top !== undefined && units.length > 1 && empty(top)
    ? withoutTops(
        units.filter((unit) => unit !== top),
        empty,
      )
    : units
}

export function AddTree({ adding }: { adding: Adding }) {
  const { units, counts, unitId, view } = adding
  const [all, setAll] = useState(false)
  const [turned, setTurned] = useState<ReadonlyMap<string, boolean>>(new Map())
  const known = new Map(units.map((unit) => [unit.id, unit]))
  const at = (id: string) => counts.within.get(id)!
  /** nobody is left to add there, and nobody was ever taken off */
  const done = (id: string) => at(id).free === 0 && at(id).gone === 0
  // what everything on offer is under, and nobody stands at, is no choice
  const listed = withoutTops(all ? units : units.filter(({ id }) => !done(id)), ({ id }) => {
    const { free, gone } = counts.own.get(id)!
    return free + gone === 0
  })
  const depths = new Map<string, number>()
  for (const { id, parentId } of listed)
    depths.set(id, (parentId === null ? -1 : (depths.get(parentId) ?? -1)) + 1)
  const above = new Set(listed.map(({ parentId }) => parentId))
  const trail = new Set(unitId === null ? [] : lineageOf(known, unitId).map(({ id }) => id))
  const isOpen = (id: string) =>
    turned.get(id) ?? (listed.length <= ALL_OPEN || depths.get(id) === 0 || trail.has(id))
  // the units that have somebody standing at them, all of whom are on the roster
  const away = units.filter(({ id }) => done(id) && (counts.own.get(id)?.inside ?? 0) > 0).length
  const shut = new Set<string>()
  const shown = listed.filter(({ id, parentId }) => {
    const hidden =
      parentId !== null && (shut.has(parentId) || (above.has(parentId) && !isOpen(parentId)))
    if (hidden) shut.add(id)
    return !hidden
  })
  return (
    <>
      {shown.map(({ id, name }) => {
        const { free, taken } = at(id)
        const holds = above.has(id)
        const on = view === 'unit' && id === unitId
        return (
          <div
            key={id}
            data-unit={id}
            data-chosen={on || undefined}
            {...stylex.props(styles.row, on && styles.rowOn, styles.inset(depths.get(id) ?? 0))}
          >
            {holds ? (
              <button
                type="button"
                aria-label={(isOpen(id) ? m.people_fold : m.people_unfold)({ unit: name })}
                aria-expanded={isOpen(id)}
                onClick={() => setTurned(new Map(turned).set(id, !isOpen(id)))}
                {...stylex.props(styles.fold)}
              >
                <ChevronRightIcon
                  aria-hidden
                  {...stylex.props(styles.glyph, isOpen(id) && styles.open)}
                />
              </button>
            ) : (
              <span {...stylex.props(styles.bare)} />
            )}
            <span {...stylex.props(styles.box)}>
              <Checkbox
                aria-label={m.table_pick({ name })}
                checked={free > 0 && taken === free ? true : taken > 0 ? 'indeterminate' : false}
                disabled={free === 0}
                onCheckedChange={() => adding.turnUnit(id)}
              />
            </span>
            <button
              type="button"
              aria-current={on ? 'true' : undefined}
              onClick={() => adding.toUnit(id)}
              {...stylex.props(styles.name, on && styles.nameOn, free === 0 && styles.done)}
            >
              <span {...stylex.props(styles.words)}>{name}</span>
              <span {...stylex.props(styles.many)}>
                {free > 0 ? m.queue_many({ count: free }) : null}
              </span>
              <ChevronRightIcon aria-hidden {...stylex.props(styles.into)} />
            </button>
          </div>
        )
      })}
      {(away > 0 || all) && (
        <Button
          variant="ghost"
          onClick={() => setAll(!all)}
          className={stylex.props(styles.quiet).className}
        >
          {all ? m.people_hideDone() : m.people_moreDone({ count: away })}
        </Button>
      )}
    </>
  )
}
