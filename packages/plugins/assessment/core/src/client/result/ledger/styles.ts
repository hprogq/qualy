import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// The styles more than one part of an account is drawn with.

/** the ledger never reads wider than a statement does */
const LEDGER_WIDTH = 820
const REDUCE = '@media (prefers-reduced-motion: reduce)'

export const ledgerStyles = stylex.create({
  measure: { width: '100%', marginInline: 'auto' },
  // inside a page that lines its own content up at the start
  measureStart: { marginInlineStart: 0 },
  measureNarrow: { maxWidth: LEDGER_WIDTH },
  negative: { color: tokens.danger },
  zero: { color: tokens.mutedForeground },
  pressable: {
    cursor: 'pointer',
    backgroundColor: {
      default: 'transparent',
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 35%, transparent)`,
    },
    transitionProperty: 'background-color',
    transitionDuration: { default: '120ms', [REDUCE]: '0s' },
    outline: { default: null, ':focus-visible': `2px solid ${tokens.focusRing}` },
    outlineOffset: -2,
  },
})

const inks = stylex.create({
  first: { backgroundColor: tokens.foreground },
  second: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 72%, ${tokens.surface})` },
  third: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 50%, ${tokens.surface})` },
  fourth: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 32%, ${tokens.surface})` },
})
const SHARE_INKS = [inks.first, inks.second, inks.third, inks.fourth] as const
export const inkAt = (index: number) => SHARE_INKS[index % SHARE_INKS.length]
