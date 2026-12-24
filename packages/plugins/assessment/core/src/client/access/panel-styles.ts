import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// The styles more than one part of the staff list is drawn with.

export const panelStyles = stylex.create({
  granted: { width: 16, height: 16, color: tokens.primary },
  withheld: { width: 16, height: 16, color: tokens.mutedForeground },
})
