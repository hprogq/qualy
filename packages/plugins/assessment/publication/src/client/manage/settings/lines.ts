import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// The lines a setting is chosen from, and the small names over them: the same
// in every part of the settings and in the dialogs that ask for as much.

export const lines = stylex.create({
  group: { display: 'flex', flexDirection: 'column', gap: 16 },
  label: { display: 'block', fontSize: 13, color: tokens.mutedForeground },
  list: { gap: 0, marginBlockStart: 4, marginInline: -8 },
  // past what can be read at once it scrolls by itself
  long: {
    maxHeight: 236,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
  },
  line: {
    boxSizing: 'border-box',
    display: 'flex',
    width: '100%',
    minHeight: { default: 38, [breakpoints.phone]: 46 },
    alignItems: 'center',
    gap: 11,
    paddingBlock: 6,
    paddingInline: 8,
    borderRadius: 8,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    cursor: 'pointer',
  },
  off: { cursor: 'default', color: tokens.mutedForeground },
  words: { minWidth: 0, overflowWrap: 'anywhere', lineHeight: '20px' },
  about: {
    marginInlineStart: 'auto',
    flexShrink: 0,
    fontSize: 13,
    textAlign: 'end',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  under: {
    display: 'block',
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  note: {
    margin: 0,
    marginBlockStart: 4,
    fontSize: 12.5,
    lineHeight: '19px',
    color: tokens.mutedForeground,
  },
})
