import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// The styles more than one part of a claim's account is drawn with.

export const historyStyles = stylex.create({
  headRow: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 8,
  },
  spacer: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
  quietNote: {
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  card: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surfaceMuted,
    padding: 12,
  },
  // A field's name beside what was filed under it, the names one column as
  // wide as the longest of them needs, up to a limit past which a long name
  // wraps rather than being cut: a name that ends in "…" is a field nobody
  // can tell apart from its neighbour. On a phone the name stands over its
  // value, the way the claim's own details read.
  grid: {
    display: { default: 'grid', [breakpoints.phone]: 'flex' },
    flexDirection: { default: null, [breakpoints.phone]: 'column' },
    gridTemplateColumns: 'fit-content(9rem) minmax(0, 1fr)',
    columnGap: 16,
    rowGap: { default: 8, [breakpoints.phone]: 10 },
    fontSize: 14,
    lineHeight: 1.5,
  },
  gridRow: {
    gridColumn: 'span 2',
    display: { default: 'grid', [breakpoints.phone]: 'flex' },
    flexDirection: { default: null, [breakpoints.phone]: 'column' },
    gap: { default: null, [breakpoints.phone]: 2 },
    gridTemplateColumns: 'subgrid',
  },
  detail: {
    minWidth: 0,
    overflowWrap: 'anywhere',
  },
  softNote: {
    fontSize: 12,
    lineHeight: 1.625,
    textWrap: 'pretty',
    color: tokens.mutedForeground,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: 500,
  },
})
