import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { bench } from '../theme/bench.stylex.ts'
import { sheets as at } from '../theme/sheets.stylex.ts'
import { tokens } from '../theme/tokens.stylex.ts'

// The paper a page lays for itself, from a tablet up, where a second sheet may
// lie beside the first: what a page is about and what it is tried out in, say.
//
// A shell that lays the paper for its pages leaves it to one of these, which
// says so in its html (`data-screen-sheets`). Where there is no room for both
// the second one lies over the first, at the far edge of the window.

const REDUCE = '@media (prefers-reduced-motion: reduce)'
const SIDE = 380
const TIGHT = 344
const OVER = '-18px 0 36px -18px rgb(0 0 0 / 0.26)'

const comes = stylex.keyframes({ from: { opacity: 0, transform: 'translateX(18px)' } })

const styles = stylex.create({
  room: {
    containerType: 'inline-size',
    containerName: 'sheets',
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
  frame: {
    '--paper-end': '16px',
    position: 'relative',
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    overflow: 'hidden',
  },
  paper: {
    position: 'relative',
    zIndex: 1,
    boxSizing: 'border-box',
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    flexDirection: 'column',
    marginInlineEnd: 'var(--paper-end)',
    borderWidth: '1px 1px 0',
    borderStyle: 'solid',
    borderColor: bench.edge,
    borderRadius: '16px 16px 0 0',
    overflow: 'hidden',
    backgroundColor: tokens.surface,
  },
  // what is laid on it is set back from a sheet of its own
  ground: { backgroundColor: tokens.surfaceInset },
  side: {
    position: 'relative',
    zIndex: 2,
    boxSizing: 'border-box',
    display: 'flex',
    width: 'var(--side-width)',
    minHeight: 0,
    flexShrink: 0,
    flexDirection: 'column',
    marginInlineStart: 'var(--side-start)',
    marginInlineEnd: 'var(--side-end)',
    borderWidth: 'var(--side-edges)',
    borderStyle: 'solid',
    borderColor: bench.edge,
    borderRadius: 'var(--side-corners)',
    overflow: 'hidden',
    backgroundColor: tokens.surface,
    boxShadow: 'var(--side-shadow)',
  },
  // there by itself where there is room for it, and brought where there is not
  roomy: { display: 'var(--side-roomy)' },
  comes: {
    animationName: { default: comes, [REDUCE]: 'none' },
    animationDuration: '240ms',
    animationTimingFunction: 'cubic-bezier(0.3, 0.8, 0.2, 1)',
  },
})

/** from where it lies beside the first; over it until then */
const from = stylex.create({
  wide: {
    '--paper-end': { default: '16px', [at.wide]: '12px' },
    '--side-roomy': { default: 'none', [at.wide]: 'flex' },
    '--side-width': { default: `min(${String(SIDE)}px, 86%)`, [at.wide]: `${String(SIDE)}px` },
    '--side-start': { default: `max(${String(-SIDE)}px, -86%)`, [at.wide]: '0px' },
    '--side-end': { default: '0px', [at.wide]: '16px' },
    '--side-edges': { default: '0 0 0 1px', [at.wide]: '1px 1px 0' },
    '--side-corners': { default: '0px', [at.wide]: '16px 16px 0 0' },
    '--side-shadow': { default: OVER, [at.wide]: 'none' },
  },
  near: {
    '--paper-end': { default: '16px', [at.near]: '12px' },
    '--side-roomy': { default: 'none', [at.near]: 'flex' },
    '--side-width': {
      default: `min(${String(SIDE)}px, 86%)`,
      [at.near]: `clamp(${String(TIGHT)}px, 27%, ${String(SIDE)}px)`,
    },
    '--side-start': { default: `max(${String(-SIDE)}px, -86%)`, [at.near]: '0px' },
    '--side-end': { default: '0px', [at.near]: '16px' },
    '--side-edges': { default: '0 0 0 1px', [at.near]: '1px 1px 0' },
    '--side-corners': { default: '0px', [at.near]: '16px 16px 0 0' },
    '--side-shadow': { default: OVER, [at.near]: 'none' },
  },
  close: {
    '--paper-end': { default: '16px', [at.close]: '12px' },
    '--side-roomy': { default: 'none', [at.close]: 'flex' },
    '--side-width': {
      default: `min(${String(SIDE)}px, 86%)`,
      [at.close]: `clamp(${String(TIGHT)}px, 27%, ${String(SIDE)}px)`,
    },
    '--side-start': { default: `max(${String(-SIDE)}px, -86%)`, [at.close]: '0px' },
    '--side-end': { default: '0px', [at.close]: '16px' },
    '--side-edges': { default: '0 0 0 1px', [at.close]: '1px 1px 0' },
    '--side-corners': { default: '0px', [at.close]: '16px 16px 0 0' },
    '--side-shadow': { default: OVER, [at.close]: 'none' },
  },
})

export type SheetsRoom = keyof typeof from

export function Sheets({
  side,
  beside = 'near',
  ground = false,
  children,
}: {
  /** the second one (`SideSheet`), where there is any */
  readonly side?: ReactNode
  /** how much room the first one wants before the other lies beside it */
  readonly beside?: SheetsRoom
  /** the first one is a ground, on which the page lays sheets of its own */
  readonly ground?: boolean
  readonly children: ReactNode
}) {
  // nothing is no sheet, however it was said: the paper keeps its own margin then
  const laid = side !== undefined && side !== null && side !== false
  return (
    <div data-screen-sheets="" {...stylex.props(styles.room)}>
      <div {...stylex.props(styles.frame, laid && from[beside])}>
        <div {...stylex.props(styles.paper, ground && styles.ground)}>{children}</div>
        {side}
      </div>
    </div>
  )
}

export function SideSheet({
  label,
  roomy = false,
  comes: coming = false,
  onCame,
  onEscape,
  children,
  testId,
}: {
  readonly label: string
  /** nobody asked for it: it is there only where it takes no room from the page */
  readonly roomy?: boolean
  /** somebody just did, and it comes from its edge */
  readonly comes?: boolean
  /** it stands where it belongs: whoever says `comes` stops saying it, or the next one comes in again */
  readonly onCame?: (() => void) | undefined
  /** Escape was pressed in it, and nothing in it wanted that */
  readonly onEscape?: (() => void) | undefined
  readonly children: ReactNode
  readonly testId?: string
}) {
  return (
    <aside
      aria-label={label}
      data-slot="side-sheet"
      data-testid={testId}
      data-roomy={roomy || undefined}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) onCame?.()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) onEscape?.()
      }}
      {...stylex.props(styles.side, roomy && styles.roomy, coming && styles.comes)}
    >
      {children}
    </aside>
  )
}
