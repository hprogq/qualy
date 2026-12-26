import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

/** the keys that open a menu of what is being read, by what is chosen in it */
export const keys = stylex.create({
  key: {
    boxSizing: 'border-box',
    display: 'inline-flex',
    minWidth: 0,
    maxWidth: 320,
    height: 34,
    alignItems: 'center',
    gap: 6,
    paddingInline: '12px 10px',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 8,
    backgroundColor: { default: tokens.surface, ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  tall: { height: 36, borderRadius: 9 },
  open: { backgroundColor: tokens.surfaceMuted },
  // one of two across a phone
  wide: {
    width: '100%',
    maxWidth: 'none',
    height: 44,
    justifyContent: 'space-between',
    paddingInline: '14px 12px',
    borderRadius: 10,
    fontSize: 15,
  },
  strong: { fontWeight: 500 },
  glyph: { width: 15, height: 15, flexShrink: 0, color: tokens.mutedForeground },
})
