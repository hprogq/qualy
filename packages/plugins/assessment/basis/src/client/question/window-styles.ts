import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

/** the windows in which a question goes over to other clauses */
export const windowStyles = stylex.create({
  /** which question it is, beside what is done with it */
  of: {
    marginInlineStart: 12,
    fontSize: 14,
    fontWeight: 400,
    letterSpacing: 0,
    color: tokens.surfaceMutedForeground,
  },
  small: {
    display: 'block',
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.surfaceMutedForeground,
  },
  lines: {
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
})
