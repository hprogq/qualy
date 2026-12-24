import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// The styles more than one part of the overview is drawn with.

// The batch's front page as one desk (§32.73, laid out to design 2a/2b):
// the page description says what stands on the desk, the body starts
// straight at the work, and the stage plan keeps to the side - a column
// beside the desk on a wide screen, a strip above it on a phone. The top
// bar already names the current stage, so the page does not say it twice.

const wide = '@media (min-width: 1024px)'

export const overviewStyles = stylex.create({
  noteKey: {
    display: 'inline-flex',
    alignSelf: 'flex-start',
    alignItems: 'center',
    gap: 4,
    height: 26,
    marginLeft: -8,
    borderWidth: 0,
    borderRadius: 6,
    backgroundColor: {
      default: 'transparent',
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 70%, transparent)`,
    },
    paddingInline: 8,
    fontSize: 12.5,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    cursor: 'pointer',
  },
  // the stage plan on a phone: the same strip, laid over the desk rather
  // than beside it
  sectionTitle: {
    fontSize: 14,
    fontWeight: 600,
  },
  clearCard: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    paddingInline: 24,
    paddingBlock: 36,
  },
  clearMark: {
    display: 'flex',
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '9999px',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    backgroundColor: tokens.background,
    color: tokens.mutedForeground,
  },
  clearIcon: {
    width: 15,
    height: 15,
  },
  clearWord: {
    fontSize: 14,
    fontWeight: 500,
  },
  // One card per section, and the only white on the page.
  //
  // The shell is 0.99 throughout - top bar, batch bar, rail, band - so a
  // content area that is also 0.99 reads as one undifferentiated field. The
  // white is what says "this is the work"; the strips inside it are 0.985,
  // a shade the eye reads as a fold in the same sheet rather than a second
  // surface. Rows rule against each other and never carry their own box.
  card: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    overflow: 'hidden',
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surface,
    boxShadow: tokens.elevation1,
  },
  // the fold: a lane's standing, or a day, named inside the card
  strip: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    borderTopWidth: { default: 1, ':first-child': 0 },
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    backgroundColor: tokens.surfaceMuted,
    paddingInline: { default: 16, [wide]: 20 },
    paddingBlock: { default: 9, [wide]: 10 },
  },
  stripWord: {
    fontSize: 12,
    fontWeight: 500,
    color: tokens.mutedForeground,
  },
  // the day's other half: the date beside a word, or the weekday beside a
  // date. Carried by spacing, which is what this page uses for two facts
  // that sit side by side rather than one qualifying the other.
  stripAside: {
    fontSize: 12,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  day: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
  },
  // the pager closes the card on the rows' own inset, ruled off like a row
  feedFoot: {
    display: 'flex',
    alignItems: 'center',
    minHeight: 44,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    paddingInline: { default: 16, [wide]: 20 },
    paddingBlock: 8,
  },
})
