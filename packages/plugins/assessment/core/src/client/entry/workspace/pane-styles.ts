import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// The styles more than one part of a question's pane is drawn with.

export const paneStyles = stylex.create({
  // why no claim can be started now, where the way to start one would be
  heldRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    margin: 0,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    paddingBlock: 14,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  heldIcon: { width: 14, height: 14, flexShrink: 0 },
  spacer: { flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
})
