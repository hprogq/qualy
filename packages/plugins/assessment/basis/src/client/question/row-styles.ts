import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

/** the lines of what a question refers to, and the keys under them */
export const rowStyles = stylex.create({
  list: { margin: 0, padding: 0, listStyle: 'none', fontSize: 14, lineHeight: '22px' },
  line: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(58px, max-content) minmax(0, 1fr) auto 28px',
      [breakpoints.phone]: 'max-content minmax(0, 1fr) 40px',
    },
    alignItems: 'center',
    columnGap: 10,
    minHeight: { default: 38, [breakpoints.phone]: 46 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  marked: {
    gridTemplateColumns: {
      default: '16px minmax(0, 1fr) auto 28px',
      [breakpoints.phone]: '16px minmax(0, 1fr) 40px',
    },
  },
  number: { maxWidth: 160, fontWeight: 600, overflowWrap: 'anywhere' },
  cut: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  from: {
    display: { default: 'inline', [breakpoints.phone]: 'none' },
    maxWidth: 300,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  mark: { width: 16, height: 16, color: tokens.mutedForeground },
  open: {
    minWidth: 0,
    padding: 0,
    borderWidth: 0,
    borderRadius: 4,
    font: 'inherit',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: 'transparent',
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textDecorationColor: tokens.mutedForeground,
    textUnderlineOffset: 3,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  keys: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  after: { marginBlockStart: 10 },
  note: { marginBlockEnd: 8 },
  quiet: { margin: 0, paddingBlock: 6, fontSize: 13, color: tokens.mutedForeground },
})
