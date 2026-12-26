import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { statement as at } from './widths.stylex.ts'

// The page of a result, the same while it is read and after: the statement is
// the sheet, and how it came about lies on the ground beside it, as the
// contents of a page do on its other side. Each scrolls at its own edge.

/** the sheet's edge, as every sheet's (@qualy/ui/folio) */
const EDGE = `color-mix(in srgb, ${tokens.foreground} 11%, ${tokens.background})`

export const page = stylex.create({
  ground: { backgroundColor: { default: null, [at.beside]: tokens.surfaceInset } },
  // the paper itself where nothing stands beside it
  sheet: {
    borderStartStartRadius: 0,
    borderStartEndRadius: { default: 0, [at.beside]: tokens.radiusLg },
    backgroundColor: { default: 'transparent', [at.beside]: tokens.surface },
    boxShadow: { default: 'none', [at.beside]: `0 0 0 1px ${EDGE}` },
  },
  // the total stays over what it is made of; only the lines go by
  head: {
    flexShrink: 0,
    paddingBlockStart: { default: 18, [breakpoints.phone]: 16 },
    paddingBlockEnd: { default: 18, [breakpoints.phone]: 14 },
    paddingInline: { default: 40, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    // the room the lines under it keep for their scrollbar, so both end on one line
    overflow: { default: 'hidden', [breakpoints.phone]: 'visible' },
    scrollbarGutter: { default: 'stable', [breakpoints.phone]: 'auto' },
    scrollbarWidth: 'thin',
  },
  body: {
    paddingBlockStart: 0,
    paddingBlockEnd: { default: 40, [breakpoints.phone]: 32 },
    paddingInline: { default: 40, [breakpoints.phone]: layout.pageGutter },
    scrollbarGutter: { default: 'stable', [breakpoints.phone]: 'auto' },
  },
  // a name and its amount are not pulled a whole wide window apart
  measure: { width: '100%', maxWidth: 1080, marginInline: 'auto' },
  beside: {
    boxSizing: 'border-box',
    width: { default: 344, [at.roomy]: 396 },
    minHeight: 0,
    flexShrink: 0,
    // its scrollbar begins under the round corner of the paper, as the sheet's
    marginBlockStart: 14,
    paddingInlineStart: 28,
    paddingInlineEnd: 18,
    overflowY: 'auto',
    overscrollBehaviorY: 'none',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    scrollbarGutter: 'stable',
  },
  // on the line of the page's own name
  heading: {
    margin: 0,
    paddingBlockStart: 11,
    fontSize: 15,
    lineHeight: '22px',
    fontWeight: 600,
  },
})
