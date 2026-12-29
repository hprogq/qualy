import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  ArrowUpToLineIcon,
  EyeOffIcon,
  HeadingIcon,
  ListIndentDecreaseIcon,
  ListIndentIncreaseIcon,
  type LucideIcon,
  SplitIcon,
} from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

// What may be done with one clause, over its end: where it stands by its
// numbers, and the keys.

const styles = stylex.create({
  tools: {
    position: 'absolute',
    zIndex: 3,
    insetInlineEnd: 6,
    insetBlockEnd: 'calc(100% - 5px)',
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    height: 30,
    maxWidth: 'calc(100% - 12px)',
    alignItems: 'center',
    gap: 1,
    paddingBlock: 0,
    paddingInline: 4,
    borderRadius: 9,
    fontSize: 13,
    lineHeight: '20px',
    whiteSpace: 'nowrap',
    backgroundColor: tokens.surfaceElevated,
    boxShadow: tokens.elevation2,
  },
  where: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    paddingInline: '8px 9px',
    fontSize: 12.5,
    color: tokens.surfaceMutedForeground,
  },
  parted: {
    width: 1,
    height: 14,
    flexShrink: 0,
    marginInline: '2px 4px',
    backgroundColor: tokens.border,
  },
  key: {
    display: 'grid',
    width: 28,
    height: 26,
    flexShrink: 0,
    placeItems: 'center',
    padding: 0,
    borderWidth: 0,
    borderRadius: 7,
    color: { default: tokens.surfaceMutedForeground, ':hover:enabled': tokens.foreground },
    backgroundColor: { default: 'transparent', ':hover:enabled': tokens.hoverSurface },
    opacity: { default: 1, ':disabled': 0.38 },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: { default: 'pointer', ':disabled': 'default' },
  },
})

/** the frame of what hangs over a clause, with where that stands */
export const RowBar = ({
  where,
  children,
}: {
  readonly where: string
  readonly children: ReactNode
}) => (
  <span data-row-tools="" {...stylex.props(styles.tools)}>
    {where !== '' && (
      <>
        <span {...stylex.props(styles.where)}>{where}</span>
        <span aria-hidden {...stylex.props(styles.parted)} />
      </>
    )}
    {children}
  </span>
)

export type RowAct = 'out' | 'in' | 'split' | 'merge' | 'turn' | 'leave'

const KEYS: Readonly<Record<RowAct, readonly [() => string, LucideIcon]>> = {
  out: [m.row_out, ListIndentDecreaseIcon],
  in: [m.row_in, ListIndentIncreaseIcon],
  split: [m.row_split, SplitIcon],
  merge: [m.row_merge, ArrowUpToLineIcon],
  turn: [m.row_turn, HeadingIcon],
  leave: [m.row_leave, EyeOffIcon],
}
const ORDER = ['out', 'in', 'split', 'merge', 'turn', 'leave'] as const

export function RowTools({
  where,
  may,
  onAct,
}: {
  readonly where: string
  /** those there are; false for one that comes to nothing as it stands */
  readonly may: Partial<Readonly<Record<RowAct, boolean>>>
  readonly onAct: (act: RowAct) => void
}) {
  return (
    <RowBar where={where}>
      {ORDER.map((act) => {
        if (may[act] === undefined) return null
        const [says, Icon] = KEYS[act]
        return (
          <button
            key={act}
            type="button"
            aria-label={says()}
            title={says()}
            data-testid={`row-${act}`}
            disabled={!may[act]}
            // the caret stays where it is while a key is pressed
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => onAct(act)}
            {...stylex.props(styles.key)}
          >
            <Icon size={15} strokeWidth={1.75} aria-hidden />
          </button>
        )
      })}
    </RowBar>
  )
}
