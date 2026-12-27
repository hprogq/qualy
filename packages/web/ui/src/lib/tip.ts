import * as stylex from '@stylexjs/stylex'

import { tokens } from '../theme/tokens.stylex.ts'

// The widget draws a tip from its own grey ramp - a bluish near-black in
// the light scheme, a bluish near-white under pure black in the dark. The
// product's inverse is its primary and the primary's own foreground: ink
// with paper on it, and paper with ink on it. The arrow inherits the ground.
export const tip = stylex.create({
  surface: {
    maxWidth: 'min(320px, calc(100vi - 24px))',
    fontSize: 12,
    '--tooltip-bg': tokens.primary,
    '--tooltip-color': tokens.primaryForeground,
  },
  words: {
    textAlign: 'center',
    overflowWrap: 'anywhere',
  },
})
