import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// A pane rather than a boxed field: a head naming what is below it, and the
// editor taking every pixel the pane is given. Whoever places it decides the
// pane's height; standing on its own it keeps a floor, so it is never a line
// tall.
export const editorStyles = stylex.create({
  frame: {
    containerType: 'inline-size',
    display: 'flex',
    height: '100%',
    minHeight: 0,
    flexDirection: 'column',
    backgroundColor: tokens.surface,
  },
  head: {
    display: 'flex',
    height: 38,
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    paddingInline: 16,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  // named like the columns beside it, so the three heads read as one row
  label: { flexShrink: 0, fontSize: 13, fontWeight: 600, color: tokens.foreground },
  labelIcon: { display: 'inline-flex', flexShrink: 0, color: tokens.mutedForeground },
  spring: { flexGrow: 1 },
  editor: { flexGrow: 1, minHeight: 240, overflow: 'hidden' },
})
