import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// What the workbench's parts look like as a phone's tabs.

export const phoneStyles = stylex.create({
  part: { display: 'flex', minHeight: 0, flexGrow: 1, flexDirection: 'column' },
  // a quiet strip over a phone's list or code: what it holds, and one way on
  strip: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    minHeight: 36,
    paddingBlock: 6,
    paddingInline: 16,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    backgroundColor: tokens.surfaceInset,
    fontSize: 11,
    color: tokens.mutedForeground,
  },
  bad: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 5,
    fontWeight: 500,
    color: tokens.danger,
  },
  editor: {
    position: 'relative',
    display: 'flex',
    minHeight: '18rem',
    flexGrow: 1,
    flexDirection: 'column',
  },
})
