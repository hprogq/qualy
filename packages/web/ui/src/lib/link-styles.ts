import * as stylex from '@stylexjs/stylex'
import { tokens } from '../theme/tokens.stylex.ts'

/** a word that leads somewhere, among words that do not */
export const linkStyles = stylex.create({
  link: {
    flexShrink: 0,
    padding: 0,
    borderWidth: 0,
    borderRadius: 3,
    fontFamily: 'inherit',
    fontSize: 'inherit',
    lineHeight: 'inherit',
    color: 'inherit',
    backgroundColor: 'transparent',
    textDecorationLine: 'underline',
    textDecorationColor: {
      default: `color-mix(in oklab, ${tokens.foreground} 26%, transparent)`,
      ':hover': tokens.foreground,
    },
    textUnderlineOffset: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
})
