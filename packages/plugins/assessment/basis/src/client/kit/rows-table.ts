import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

/** the rows of a dictionary as a table that is read, from edge to edge of what it lies on */
export const rowsTable = stylex.create({
  table: {
    width: '100%',
    borderCollapse: 'separate',
    borderSpacing: 0,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '21px',
  },
  head: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 1,
    height: 40,
    paddingInline: 12,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    fontSize: 13,
    fontWeight: 600,
    textAlign: 'start',
    whiteSpace: 'nowrap',
    backgroundColor: tokens.surface,
  },
  cell: {
    minWidth: { default: 96, [breakpoints.phone]: 72 },
    height: 37,
    paddingBlock: 7,
    paddingInline: 12,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    borderInlineStartWidth: { default: 1, ':first-child': 0 },
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
    overflowWrap: 'anywhere',
  },
  first: {
    minWidth: { default: 200, [breakpoints.phone]: 150 },
    paddingInlineStart: { default: 20, [breakpoints.phone]: layout.pageGutter },
    fontWeight: 500,
  },
})
