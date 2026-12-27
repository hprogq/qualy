import { type KeyboardEvent, useEffect, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { UnitSeek } from './UnitSeek.tsx'
import { type TableUnit } from './unit-lines.ts'
import { useUnitTree } from './use-unit-tree.ts'
import * as m from '#messages'

// One unit out of the tree of them, in a window: found by its name or by going
// down to it. The ones that cannot be taken stand there all the same, quietly,
// since they lead to the ones that can.

const styles = stylex.create({
  box: {
    display: 'flex',
    minHeight: 0,
    flexDirection: 'column',
    overflow: 'hidden',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: tokens.radiusLg,
  },
  // the window it stands in has the edge already
  bare: { borderWidth: 0, borderRadius: 0 },
  height: (height: number) => ({ height }),
  seek: {
    padding: 8,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  list: {
    position: 'relative',
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    padding: 6,
    scrollbarWidth: 'thin',
    outline: 'none',
  },
  line: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: { default: 34, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 6,
    paddingInlineEnd: 10,
    borderRadius: 7,
    fontSize: 14,
    lineHeight: '20px',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  deep: (depth: number) => ({ paddingInlineStart: 4 + depth * 18 }),
  flat: { paddingInlineStart: 10 },
  barred: {
    color: tokens.mutedForeground,
    backgroundColor: { default: 'transparent', ':hover': 'transparent' },
    cursor: 'default',
  },
  on: {
    fontWeight: 600,
    backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted },
  },
  fold: {
    display: 'grid',
    width: 22,
    height: 22,
    flexShrink: 0,
    placeItems: 'center',
    padding: 0,
    borderWidth: 0,
    borderRadius: 5,
    color: tokens.mutedForeground,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    cursor: 'pointer',
  },
  noFold: { width: 22, flexShrink: 0 },
  glyph: { width: 13, height: 13, transitionProperty: 'transform', transitionDuration: '120ms' },
  shut: { transform: 'rotate(-90deg)' },
  name: {
    minWidth: 0,
    flexGrow: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  above: { marginInlineStart: 8, fontSize: 12.5, fontWeight: 400, color: tokens.mutedForeground },
  kind: { flexShrink: 0, fontSize: 12.5, fontWeight: 400, color: tokens.mutedForeground },
  none: { margin: 0, padding: 12, fontSize: 13, color: tokens.mutedForeground },
})

export interface PickedUnit extends TableUnit {
  /** what kind of unit it is, at the end of its line */
  readonly kind?: string | undefined
}

export function UnitPick({
  label,
  units,
  chosen,
  may = () => true,
  why,
  height = 240,
  near = [],
  bare = false,
  onChoose,
}: {
  label: string
  units: readonly PickedUnit[]
  chosen: string | null
  may?: (id: string) => boolean
  /** why one cannot be taken, for whoever rests on it */
  why?: (id: string) => string | undefined
  height?: number
  /** units that stand in the open to begin with, whatever else is folded */
  near?: readonly string[]
  /** it fills a window by itself */
  bare?: boolean
  onChoose: (id: string) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  const tree = useUnitTree(units, chosen === null ? near : [chosen, ...near], {
    whole: true,
    atFirst: 24,
  })
  const kinds = new Map(units.map((unit) => [unit.id, unit.kind]))
  // the one that is chosen, or where it is likely to be, is what is seen first
  useEffect(() => {
    const box = list.current
    const at = [chosen, ...near].find((id) => id !== null)
    const line = box?.querySelector<HTMLElement>(`[data-unit="${CSS.escape(at ?? '')}"]`)
    if (box == null || line == null) return
    box.scrollTop = line.offsetTop - box.clientHeight / 2
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const lines = tree.found ?? tree.lines
  const stop = lines.some(({ id }) => id === chosen) ? chosen : (lines[0]?.id ?? null)
  const step = (event: KeyboardEvent<HTMLDivElement>) => {
    const own = (event.target as Element).closest<HTMLElement>('[data-unit]')
    if (own === null) return
    const line = tree.lines.find(({ id }) => id === own.dataset['unit'])
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      own.click()
      return
    }
    if (tree.found === null && line !== undefined && line.open !== null) {
      if (event.key === (line.open ? 'ArrowLeft' : 'ArrowRight')) {
        event.preventDefault()
        line.onTurn()
        return
      }
    }
    const by = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (by === 0) return
    event.preventDefault()
    const all = [...(list.current?.querySelectorAll<HTMLElement>('[data-unit]') ?? [])]
    all[all.indexOf(own) + by]?.focus()
  }
  return (
    <div {...stylex.props(styles.box, bare && styles.bare, styles.height(height))}>
      <div {...stylex.props(styles.seek)}>
        <UnitSeek tree={tree} />
      </div>
      <div
        ref={list}
        role="tree"
        aria-label={label}
        onKeyDown={step}
        {...stylex.props(styles.list)}
      >
        {lines.map((line) => {
          const open = may(line.id)
          const folds = 'open' in line ? line : null
          return (
            <div
              key={line.id}
              role="treeitem"
              data-unit={line.id}
              aria-label={
                kinds.get(line.id) === undefined
                  ? line.name
                  : m.unitKind({ name: line.name, kind: kinds.get(line.id)! })
              }
              aria-selected={line.id === chosen}
              aria-disabled={!open}
              {...(folds === null
                ? {}
                : {
                    'aria-level': folds.depth + 1,
                    ...(folds.open === null ? {} : { 'aria-expanded': folds.open }),
                  })}
              tabIndex={line.id === stop ? 0 : -1}
              title={open ? undefined : why?.(line.id)}
              onClick={() => open && onChoose(line.id)}
              {...stylex.props(
                styles.line,
                folds === null ? styles.flat : styles.deep(folds.depth),
                !open && styles.barred,
                line.id === chosen && styles.on,
              )}
            >
              {folds !== null &&
                (folds.open === null ? (
                  <span aria-hidden {...stylex.props(styles.noFold)} />
                ) : (
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={(folds.open ? m.unitFold : m.unitUnfold)({ name: line.name })}
                    onClick={(event) => {
                      event.stopPropagation()
                      folds.onTurn()
                    }}
                    {...stylex.props(styles.fold)}
                  >
                    <ChevronDownIcon
                      aria-hidden
                      {...stylex.props(styles.glyph, !folds.open && styles.shut)}
                    />
                  </button>
                ))}
              <span {...stylex.props(styles.name)}>
                {line.name}
                {'above' in line && line.above !== '' && (
                  <span {...stylex.props(styles.above)}>{line.above}</span>
                )}
              </span>
              <span {...stylex.props(styles.kind)}>{kinds.get(line.id)}</span>
            </div>
          )
        })}
        {lines.length === 0 && <p {...stylex.props(styles.none)}>{m.noUnit()}</p>}
        {tree.more > 0 && <p {...stylex.props(styles.none)}>{m.unitsMore({ count: tree.more })}</p>}
      </div>
    </div>
  )
}
