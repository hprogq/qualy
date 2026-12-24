import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// The styles more than one part of the list of rounds is drawn with.

export const listStyles = stylex.create({
  sheet: {
    overflow: 'hidden',
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surface,
    boxShadow: tokens.elevation1,
  },
  cell: {
    paddingBlock: 14,
    paddingInline: { default: 12, [breakpoints.tablet]: 14 },
  },
  leading: {
    paddingInlineStart: 20,
  },
  trailing: {
    paddingInlineEnd: 20,
    textAlign: 'right',
  },
  rowHeight: { height: 51 },
  name: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 14,
    fontWeight: 500,
    color: tokens.foreground,
    textDecoration: 'none',
  },
  openGlyph: {
    display: 'inline-flex',
    color: tokens.mutedForeground,
    verticalAlign: 'middle',
  },
})
