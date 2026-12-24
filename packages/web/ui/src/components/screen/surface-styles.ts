import * as stylex from '@stylexjs/stylex'

// The styles more than one of these parts is drawn with.

export const surfaceStyles = stylex.create({
  spacer: { flexGrow: 1, flexShrink: 1, flexBasis: '0%', minWidth: 4 },
  // ---- tables ----------------------------------------------------------
  bones: { display: 'flex', flexDirection: 'column' },
})
