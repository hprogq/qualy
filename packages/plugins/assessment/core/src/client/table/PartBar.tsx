import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { allotted } from './drawing.ts'
import * as m from '#messages'

// The claims of a list by how they stand, on one line: a key to each way,
// which narrows the list to it, and one strip under them all that says how
// they lie to one another.

const styles = stylex.create({
  keys: {
    display: 'flex',
    minWidth: 0,
    flexWrap: { default: 'wrap', [breakpoints.phone]: 'nowrap' },
    alignItems: 'center',
    columnGap: { default: 6, [breakpoints.phone]: 4 },
    rowGap: 2,
    marginInline: { default: -8, [breakpoints.phone]: 0 },
    paddingInline: { default: 0, [breakpoints.phone]: 8 },
    overflowX: { default: 'visible', [breakpoints.phone]: 'auto' },
    scrollbarWidth: 'none',
  },
  key: {
    display: 'inline-flex',
    height: { default: 28, [breakpoints.phone]: 44 },
    flexShrink: 0,
    alignItems: 'center',
    gap: 7,
    paddingInline: 8,
    borderRadius: 7,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  keyOn: { backgroundColor: tokens.surfaceMuted },
  dot: { width: 9, height: 9, flexShrink: 0, borderRadius: 2 },
  many: { fontWeight: 600, color: tokens.foreground, fontVariantNumeric: 'tabular-nums' },
  strip: {
    display: 'flex',
    height: 14,
    alignItems: 'flex-end',
    gap: { default: 3, [breakpoints.phone]: 2.5 },
    marginInline: { default: 0, [breakpoints.phone]: layout.pageGutter },
  },
  piece: {
    height: 10,
    minWidth: 1,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    borderRadius: 1.5,
    transitionProperty: 'opacity',
    transitionDuration: '150ms',
  },
  // the first of each, so two of one colour side by side are still two
  begins: { height: 14 },
  faded: { opacity: 0.25 },
  settled: { backgroundColor: marks.settled },
  ink: { backgroundColor: tokens.foreground },
  past: { backgroundColor: marks.past },
  faint: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 20%, transparent)` },
  due: { backgroundColor: marks.due },
  // before long it will be due
  soon: { backgroundColor: `color-mix(in oklab, ${marks.due} 45%, transparent)` },
  // somebody has to do something before anybody else can
  halted: { backgroundColor: tokens.warningForeground },
  none: { backgroundColor: marks.ahead },
})

export type PartTone = 'settled' | 'ink' | 'past' | 'faint' | 'due' | 'soon' | 'halted' | 'none'

export interface Part {
  readonly key: string
  readonly name: string
  readonly many: number
  readonly tone: PartTone
  /** its own mark, where the list below tells it by one */
  readonly mark?: ReactNode
  /** it leads to another list instead of narrowing this one */
  readonly onGo?: (() => void) | undefined
}

/** the mark of one way of standing, wherever a claim's is told */
export function PartDot({ tone }: { tone: PartTone }) {
  return <span aria-hidden {...stylex.props(styles.dot, styles[tone])} />
}

export function PartKeys({
  label,
  parts,
  chosen,
  onToggle,
}: {
  label: string
  parts: readonly Part[]
  chosen: readonly string[]
  onToggle: (key: string) => void
}) {
  return (
    <div role="group" aria-label={label} {...stylex.props(styles.keys)}>
      {parts.map(({ key, name, many, tone, mark, onGo }) => (
        <button
          key={key}
          type="button"
          data-part={key}
          {...(onGo === undefined ? { 'aria-pressed': chosen.includes(key) } : {})}
          onClick={onGo ?? (() => onToggle(key))}
          {...stylex.props(styles.key, chosen.includes(key) && styles.keyOn)}
        >
          {mark ?? <PartDot tone={tone} />}
          {name}
          <span {...stylex.props(styles.many)}>{m.queue_many({ count: many })}</span>
        </button>
      ))}
    </div>
  )
}

export function PartStrip({
  parts,
  chosen,
  pieces = 84,
}: {
  parts: readonly Part[]
  chosen: readonly string[]
  pieces?: number
}) {
  const given = allotted(
    parts.map(({ many }) => many),
    pieces,
  )
  const drawn = parts.flatMap((part, at) =>
    Array.from({ length: given[at]! }, (_, index) => ({ ...part, first: index === 0 })),
  )
  return (
    <div aria-hidden {...stylex.props(styles.strip)}>
      {drawn.length === 0
        ? Array.from({ length: pieces }, (_, at) => (
            <span key={at} {...stylex.props(styles.piece, styles.none)} />
          ))
        : drawn.map(({ key, tone, first, onGo }, at) => (
            <span
              key={at}
              {...stylex.props(
                styles.piece,
                styles[tone],
                first && styles.begins,
                chosen.length > 0 && onGo === undefined && !chosen.includes(key) && styles.faded,
              )}
            />
          ))}
    </div>
  )
}
