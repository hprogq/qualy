import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

/** what the numbers of the rows take at the near side, which the names stand behind */
export const NUMBERS = 'var(--row-numbers)'
/** from as many rows on their numbers have five figures, and need more room than four */
export const LONG = 10_000

// What the table of a dictionary has besides what every table that is written
// in has: the numbers of its rows and their names stay while the rest goes by.
export const rowStyles = stylex.create({
  table: {
    '--row-numbers': '48px',
    tableLayout: 'fixed',
    lineHeight: '20px',
    fontVariantNumeric: 'tabular-nums',
  },
  long: { '--row-numbers': '60px' },
  head: {
    height: 38,
    paddingInline: 11,
    fontSize: 13,
    fontWeight: 500,
    overflow: 'hidden',
    color: tokens.foreground,
  },
  headIn: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 6 },
  headWord: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  headGlyph: { width: 13, height: 13, flexShrink: 0, color: tokens.mutedForeground },
  headEnd: { justifyContent: 'flex-end' },
  cell: { height: 40, paddingInline: 11 },
  number: {
    position: 'sticky',
    insetInlineStart: 0,
    zIndex: 2,
    width: NUMBERS,
    paddingInline: 0,
    textAlign: 'center',
  },
  name: {
    position: 'sticky',
    insetInlineStart: NUMBERS,
    zIndex: 2,
    borderInlineEndColor: tokens.border,
  },
  headNumber: { zIndex: 4 },
  headName: { zIndex: 4 },
  // takes what room is left over, so that no other column has to
  spare: { padding: 0, borderInlineEndWidth: 0 },
})
