import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { tableShape } from './shape.stylex.ts'

// The styles more than one row of the table is drawn with.

/** what stands before a name: the seat of the fold control or the grip, and the gap after each part (depth.ts) */
const SEAT = 22
const LEAD_GAP = 4

export const tableStyles = stylex.create({
  menuColumn: { width: 176 },
  row: {
    display: 'grid',
    gridTemplateColumns: {
      default: tableShape.columns,
      [tableShape.middling]: tableShape.columnsMiddling,
      [tableShape.stacked]: 'minmax(0, 1fr) auto auto',
    },
    alignItems: 'center',
    columnGap: { default: 16, [tableShape.stacked]: 10 },
    rowGap: { default: null, [tableShape.stacked]: 3 },
    minHeight: { default: 42, [tableShape.stacked]: 48 },
    paddingInline: 16,
    paddingBlock: { default: 0, [tableShape.stacked]: 8 },
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    cursor: 'pointer',
    outlineOffset: -2,
    backgroundColor: {
      default: 'transparent',
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 55%, transparent)`,
    },
  },
  rowSelected: {
    backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted },
  },
  lead: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: LEAD_GAP,
    gridColumn: { default: null, [tableShape.stacked]: 1 },
    gridRow: { default: null, [tableShape.stacked]: 1 },
  },
  seat: {
    display: 'flex',
    width: SEAT,
    height: 22,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    color: tokens.mutedForeground,
  },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13.5,
  },
  // The name is the way into the row: a real button, so the row's other
  // buttons stand beside it rather than inside something that is itself a
  // control. The rest of the row still answers a pointer.
  open: {
    display: 'block',
    minWidth: 0,
    margin: 0,
    padding: 0,
    borderWidth: 0,
    borderRadius: 4,
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    lineHeight: 'inherit',
    textAlign: 'start',
    color: 'inherit',
    cursor: 'pointer',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  cellSource: {
    display: { default: 'block', [tableShape.middling]: 'none', [tableShape.stacked]: 'none' },
  },
  // Narrow, what the columns would have said goes on a line under the name,
  // each fact carrying its column's word, since there is no head above it.
  facts: {
    display: { default: 'none', [tableShape.stacked]: 'block' },
    gridColumn: '1 / -1',
    gridRow: 2,
    minWidth: 0,
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  acts: {
    display: 'inline-flex',
    justifySelf: 'end',
    alignItems: 'center',
    gap: 2,
    gridColumn: { default: null, [tableShape.stacked]: 3 },
    gridRow: { default: null, [tableShape.stacked]: 1 },
    opacity: {
      default: 0,
      [stylex.when.ancestor(':hover')]: 1,
      [stylex.when.ancestor(':focus-within')]: 1,
      '@media (hover: none)': 1,
    },
    transitionProperty: 'opacity',
    transitionDuration: '120ms',
  },
  quietButton: { color: tokens.mutedForeground },
})
