import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { filed } from './widths.stylex.ts'

// The lines the claim is read on: what a thing is called, a place for a mark,
// what was filed, and what the reviewer determines. The place for the mark is
// there whether anybody looked at the material or not, and nothing moves when
// somebody does. In the hand what is determined stands under what was filed.

const NAME = 94
const MARK = 20

export const lines = stylex.create({
  grid: {
    display: 'grid',
    gridTemplateColumns: {
      default: `${String(NAME)}px ${String(MARK)}px minmax(0, 1fr) 184px`,
      [filed.tight]: '76px 19px minmax(0, 1fr) 138px',
      [breakpoints.phone]: '84px 18px minmax(0, 1fr)',
    },
    paddingInline: { default: 24, [filed.tight]: 20, [breakpoints.phone]: layout.pageGutter },
  },
  // nothing is determined here: what was filed has the room
  read: {
    gridTemplateColumns: {
      default: `${String(NAME)}px ${String(MARK)}px minmax(0, 1fr)`,
      [filed.tight]: '76px 19px minmax(0, 1fr)',
      [breakpoints.phone]: '84px 18px minmax(0, 1fr)',
    },
  },
  row: {
    alignItems: 'start',
    paddingBlock: { default: 7, [breakpoints.phone]: 9 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: { default: '22px', [breakpoints.phone]: '24px' },
    // brought into sight, it does not stand under what stays over it
    scrollMarginBlock: 48,
  },
  /** the one the reader is at */
  at: { '--line-ground': tokens.surfaceMuted, backgroundColor: tokens.surfaceMuted },
  name: {
    paddingBlock: 6,
    paddingInlineEnd: 12,
    fontSize: { default: 13.5, [breakpoints.phone]: 15 },
    color: tokens.mutedForeground,
    overflowWrap: 'anywhere',
    textWrap: 'var(--q-tidy-wrap)',
  },
  mark: { paddingBlock: 6 },
  says: {
    minWidth: 0,
    paddingBlock: 6,
    paddingInlineEnd: { default: 16, [breakpoints.phone]: 0 },
    overflowWrap: 'anywhere',
    whiteSpace: 'pre-wrap',
    textWrap: 'var(--q-tidy-wrap)',
  },
  across: { gridColumnStart: 3, gridColumnEnd: -1, paddingInlineEnd: 0 },
  /** what is said beside it, over all the width there is under it */
  under: {
    gridColumnStart: 3,
    gridColumnEnd: -1,
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 14,
    rowGap: 2,
    paddingBlockEnd: 6,
    order: { default: 0, [breakpoints.phone]: 1 },
  },
  /** the place in the material it is about, from edge to edge, under what is said of it */
  crop: {
    // of a document there is none
    display: { default: 'block', ':empty': 'none' },
    gridColumnStart: 1,
    gridColumnEnd: -1,
    order: 1,
    marginBlock: '6px 9px',
  },
  quiet: { color: tokens.mutedForeground },
})
