import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { room } from './sizes.stylex.ts'

// The overview is two columns from its top to its foot: what the institution
// decides on the left, and beside it whoever and whatever that rests on. By
// the room the sheet has, not the window's: an open assistant takes some.

/** a browser that cannot lay a wire from one card to another draws the cards alone */
const UNWIRED = '@supports not (anchor-name: --plug)'

/** the room between the two columns, where the wires run */
export const BETWEEN = 96
const LEFT = 52
const BESIDE = 332

export const grid = stylex.create({
  // The page's own margin, which is the window's to say: a rule under the
  // container's condition wins over one under the window's, and reads it here.
  room: {
    '--edge': { default: '28px', [breakpoints.phone]: layout.pageGutter },
    containerType: 'inline-size',
    containerName: 'overview',
    display: 'flex',
    minHeight: '100%',
    flexDirection: 'column',
    fontSize: 14,
    lineHeight: '22px',
  },
  grid: {
    // the names its cards go by are nobody else's
    anchorScope: 'all',
    position: 'relative',
    display: 'grid',
    gridTemplateColumns: {
      default: `minmax(0, 1fr) ${String(BESIDE)}px`,
      [room.narrow]: 'minmax(0, 1fr)',
    },
    gridAutoRows: 'max-content',
    alignContent: 'start',
    // its ground goes down as far as the sheet does
    flexGrow: 1,
    '::before': {
      content: '""',
      position: 'absolute',
      insetBlock: 0,
      insetInlineEnd: 0,
      display: { default: 'block', [room.narrow]: 'none' },
      width: BESIDE,
      boxSizing: 'border-box',
      borderInlineStartWidth: 1,
      borderInlineStartStyle: 'solid',
      borderInlineStartColor: tokens.divider,
      backgroundColor: tokens.surfaceInset,
    },
  },
  left: {
    position: 'relative',
    minWidth: 0,
    paddingBlock: '20px 26px',
    paddingInlineStart: 'var(--edge)',
    paddingInlineEnd: { default: LEFT, [room.narrow]: 'var(--edge)' },
  },
  right: {
    position: 'relative',
    minWidth: 0,
    paddingBlock: '20px 26px',
    paddingInlineStart: { default: BETWEEN - LEFT, [room.narrow]: 'var(--edge)' },
    paddingInlineEnd: { default: 24, [room.narrow]: 'var(--edge)' },
  },
  across: {
    position: 'relative',
    gridColumn: '1 / -1',
    paddingBlock: 18,
    paddingInline: 'var(--edge)',
    backgroundColor: tokens.surface,
  },
  rule: {
    position: 'relative',
    gridColumn: '1 / -1',
    height: 1,
    backgroundColor: tokens.divider,
  },
  // between two that stand under each other only where there is one column
  fold: { display: { default: 'none', [room.narrow]: 'block' } },
  /** what is only drawn while there is room between the two */
  wired: { display: { default: 'block', [room.narrow]: 'none', [UNWIRED]: 'none' } },
  head: {
    display: 'flex',
    minHeight: 32,
    alignItems: 'center',
    gap: 10,
    marginBlockEnd: 10,
  },
  name: { margin: 0, fontSize: 15, lineHeight: '22px', fontWeight: 600 },
  note: { fontSize: 13, color: tokens.mutedForeground },
  tools: { marginInlineStart: 'auto' },
})
