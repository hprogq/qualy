import * as stylex from '@stylexjs/stylex'
import type { ComponentProps, ReactNode } from 'react'
import { breakpoints } from '../../theme/breakpoints.stylex.ts'
import { tokens } from '../../theme/tokens.stylex.ts'
import { Checkbox } from '../checkbox.tsx'
import { surfaceStyles } from './surface-styles.ts'

// Several things to choose from, all in view.

const styles = stylex.create({
  // ---- tick cells ------------------------------------------------------
  tickGrid: { display: 'grid', minWidth: 0, gap: 2, paddingInline: 12, paddingBlock: 10 },
  tickGridFlush: { paddingInline: 0, paddingBlock: 0 },
  tickOne: { gridTemplateColumns: 'minmax(0, 1fr)' },
  tickTwo: {
    columnGap: 10,
    gridTemplateColumns: {
      default: 'repeat(2, minmax(0, 1fr))',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
  },
  tickThree: {
    columnGap: 12,
    gridTemplateColumns: {
      default: 'repeat(3, minmax(0, 1fr))',
      [breakpoints.phone]: 'minmax(0, 1fr)',
      [breakpoints.tablet]: 'repeat(2, minmax(0, 1fr))',
    },
  },
  tick: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 8,
    minHeight: 30,
    paddingInline: 10,
    borderRadius: 8,
    fontSize: 13,
    fontWeight: 400,
    userSelect: 'none',
    transitionProperty: 'background-color',
    transitionDuration: '120ms',
  },
  tickTall: { alignItems: 'flex-start', paddingInline: 8, paddingBlock: 6 },
  tickLive: {
    cursor: 'pointer',
    backgroundColor: {
      default: 'transparent',
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 55%, transparent)`,
    },
  },
  tickOn: { backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted } },
  tickStill: { cursor: 'default', opacity: 0.7 },
  tickBoxSeat: { display: 'inline-flex', flexShrink: 0 },
  tickBoxLowered: { marginTop: 2 },
  tickWords: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 1 },
  tickName: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  tickNote: { fontSize: 11.5, lineHeight: 1.45, color: tokens.mutedForeground, textWrap: 'pretty' },
  tickTally: {
    flexShrink: 0,
    fontSize: 11,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
})

/** the grid tick cells sit in */
export function TickGrid({
  columns = 2,
  flush = false,
  label,
  children,
}: {
  columns?: 1 | 2 | 3
  /** inside something that already has its own padding */
  flush?: boolean
  /** spoken name of the group */
  label: string
  children: ReactNode
}) {
  return (
    <div
      role="group"
      aria-label={label}
      {...stylex.props(
        styles.tickGrid,
        flush && styles.tickGridFlush,
        columns === 1 && styles.tickOne,
        columns === 2 && styles.tickTwo,
        columns === 3 && styles.tickThree,
      )}
    >
      {children}
    </div>
  )
}

/**
 * One thing that is in or out: a tick box, its name, and at the far end how
 * much hangs on it. What is in is tinted, so the shape of the whole choice
 * can be read without reading the boxes.
 */
export function Tick({
  checked,
  onChange,
  disabled = false,
  label,
  note,
  tally,
  ...rest
}: {
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
  label: string
  /** what it means, under the name */
  note?: ReactNode
  tally?: ReactNode
} & Omit<ComponentProps<'label'>, 'className' | 'style' | 'onChange' | 'children'>) {
  const tall = note !== undefined
  return (
    <label
      {...rest}
      data-picked={checked}
      {...stylex.props(
        styles.tick,
        tall && styles.tickTall,
        disabled ? styles.tickStill : styles.tickLive,
        checked && styles.tickOn,
      )}
    >
      <span {...stylex.props(styles.tickBoxSeat, tall && styles.tickBoxLowered)}>
        <Checkbox
          checked={checked}
          disabled={disabled}
          onCheckedChange={(next) => onChange(next === true)}
        />
      </span>
      <span {...stylex.props(styles.tickWords)}>
        <span {...stylex.props(styles.tickName)}>{label}</span>
        {note !== undefined && <span {...stylex.props(styles.tickNote)}>{note}</span>}
      </span>
      <span {...stylex.props(surfaceStyles.spacer)} />
      {tally !== undefined && <span {...stylex.props(styles.tickTally)}>{tally}</span>}
    </label>
  )
}
