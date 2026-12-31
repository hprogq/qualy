import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { paperTable } from './shape.stylex.ts'

// What the lists of the questions have in common, whichever columns each has:
// a strip of names that stays, lines cut by the faintest rule, and a name that
// is underlined while its line is pointed at or open.

export const lines = stylex.create({
  room: {
    containerName: paperTable.name,
    containerType: 'inline-size',
    minWidth: 0,
    paddingBlockEnd: 32,
  },
  head: {
    position: 'sticky',
    zIndex: 4,
    insetBlockStart: 0,
    display: 'grid',
    height: 38,
    alignItems: 'center',
    paddingInline: { default: 28, [paperTable.narrow]: 20 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    fontSize: 13,
    fontWeight: 600,
    whiteSpace: 'nowrap',
    backgroundColor: tokens.surfaceInset,
  },
  row: {
    position: 'relative',
    display: 'grid',
    minHeight: 44,
    alignItems: 'center',
    paddingInline: { default: 28, [paperTable.narrow]: 20 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '20px',
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceInset },
  },
  opens: { cursor: 'pointer' },
  open: { backgroundColor: { default: tokens.surfaceInset, ':hover': tokens.surfaceInset } },
  quiet: { color: tokens.mutedForeground },
  cell: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
  },
  cellQuiet: { color: tokens.mutedForeground },
  figure: { textAlign: 'end', fontVariantNumeric: 'tabular-nums', color: 'inherit' },
  strong: { fontWeight: 600 },
  dash: { color: tokens.mutedForeground },
  due: { color: tokens.warningForeground },
  // ---- a name, and what stands beside it ----
  names: { display: 'flex', minWidth: 0, alignItems: 'center' },
  name: {
    display: 'block',
    minWidth: 0,
    flexShrink: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    textAlign: 'start',
    fontWeight: 500,
    borderRadius: 5,
    textDecorationLine: {
      default: 'none',
      [stylex.when.ancestor(':hover')]: 'underline',
    },
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 28%, transparent)`,
    textUnderlineOffset: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  nameOpen: { textDecorationLine: 'underline' },
  nameGroup: { fontWeight: 600 },
  beside: {
    flexShrink: 0,
    marginInlineStart: 10,
    fontSize: 13,
    color: tokens.mutedForeground,
    whiteSpace: 'nowrap',
  },
  tag: { display: 'inline-flex', flexShrink: 0, marginInlineStart: 9 },
  none: {
    paddingBlock: 48,
    paddingInline: 28,
    textAlign: 'center',
    fontSize: 14,
    color: tokens.mutedForeground,
  },
  mark: { borderRadius: 2, color: 'inherit', backgroundColor: 'var(--q-found, Mark)' },
})
