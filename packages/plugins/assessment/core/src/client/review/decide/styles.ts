import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// The styles more than one of the decision panels is drawn with.

export const decideStyles = stylex.create({
  // a key cap on a solid button borrows that button's own ink
  onSolid: {
    backgroundColor: 'color-mix(in oklab, currentColor 20%, transparent)',
    color: 'currentColor',
  },
  quietNote: {
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  footerRow: {
    display: 'flex',
    width: '100%',
    alignItems: 'center',
    gap: 12,
  },
  spacer: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
  panel: {
    display: 'flex',
    flexDirection: 'column',
    gap: 20,
  },
  halfHead: { display: 'flex', flexShrink: 0, alignItems: 'baseline', gap: 8, paddingBottom: 10 },
  halfTitle: { margin: 0, fontSize: 13, fontWeight: 600, color: tokens.surfaceMutedForeground },
  halfNote: {
    display: 'inline-flex',
    gap: 8,
    margin: 0,
    whiteSpace: 'nowrap',
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  linkTag: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    height: 18,
    paddingInline: 6,
    borderRadius: 4,
    fontSize: 11,
    fontWeight: 400,
    backgroundColor: tokens.surfaceMuted,
    color: tokens.surfaceMutedForeground,
    cursor: 'default',
  },
  frame: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    borderRadius: `calc(${tokens.radiusLg} + 4px)`,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    padding: 16,
  },
})

export const recognitionStyles = stylex.create({
  quietNote: { margin: 0, fontSize: 12, color: 'var(--q-surface-muted-foreground)' },
})
