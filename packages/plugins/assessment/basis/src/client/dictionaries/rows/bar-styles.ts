import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

/** what stands in the bar over a list, beside its title */
export const barStyles = stylex.create({
  find: { width: 176, flexShrink: 1, minWidth: 96 },
  // as wide as they are: the words looked for give way first
  keys: { display: 'inline-flex', flexShrink: 0, alignItems: 'center', gap: 8 },
  // where there is no room for it beside the others, it is one of the acts behind the last key
  wide: { display: { default: 'inline-flex', '@media (max-width: 1180px)': 'none' } },
  // and the most usual of them are known by their marks alone
  word: {
    position: { default: 'static', '@media (max-width: 860px)': 'absolute' },
    width: { default: 'auto', '@media (max-width: 860px)': 1 },
    height: { default: 'auto', '@media (max-width: 860px)': 1 },
    overflow: { default: 'visible', '@media (max-width: 860px)': 'hidden' },
    clipPath: { default: 'none', '@media (max-width: 860px)': 'inset(50%)' },
    whiteSpace: 'nowrap',
  },
  steps: { display: 'flex', flexShrink: 0, gap: 2 },
  glyph: { width: 16, height: 16 },
  clear: { width: 13, height: 13, marginInlineStart: 2 },
  told: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 8,
    marginInlineStart: 4,
    fontSize: 14,
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
  },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: tokens.warning },
})
