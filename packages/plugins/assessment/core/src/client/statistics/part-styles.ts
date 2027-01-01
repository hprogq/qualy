import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { sheet } from './widths.stylex.ts'

/** the parts of a side of the page, one under another */
export const part = stylex.create({
  part: { paddingBlock: '24px 26px', paddingInline: 36 },
  phone: { paddingBlock: '20px 22px', paddingInline: 16 },
  ruled: {
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  /** the first of them, which is the picture of the whole */
  first: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 48,
    rowGap: 24,
    paddingBlock: 20,
    backgroundColor: tokens.surfaceInset,
  },
  chart: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: 560, [sheet.tight]: '100%' },
  },
  chartPhone: { flexBasis: '100%' },
  beside: {
    minWidth: 0,
    flexGrow: { default: 0, [sheet.tight]: 1 },
    flexShrink: 0,
    flexBasis: { default: 244, [sheet.tight]: '100%' },
    paddingBlockStart: 2,
  },
  besidePhone: { flexGrow: 1, flexBasis: '100%' },
  heading: { margin: 0, fontSize: 17, lineHeight: '26px', fontWeight: 600 },
  row: {
    display: 'flex',
    minHeight: 32,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 14,
    rowGap: 10,
  },
  gap: { flexGrow: 1 },
  quiet: { fontSize: 13, color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  foot: {
    margin: 0,
    marginBlockStart: 12,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  facts: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 18,
    rowGap: 2,
    margin: 0,
    fontSize: 13,
  },
  fact: { display: 'flex', gap: 7 },
  term: { color: tokens.mutedForeground },
  value: { margin: 0, fontWeight: 500, fontVariantNumeric: 'tabular-nums' },
})

/** the tables of the page: a line under a line, and figures at the end of their column */
export const table = stylex.create({
  table: { width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' },
  head: {
    paddingBlock: '0 8px',
    paddingInline: 0,
    fontSize: 13,
    fontWeight: 400,
    textAlign: 'start',
    verticalAlign: 'bottom',
    color: tokens.mutedForeground,
  },
  cell: {
    padding: 0,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  end: { textAlign: 'end', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
  /** the head of such a column, on as many lines as its words take */
  headEnd: { paddingInlineStart: 10, textAlign: 'end', overflowWrap: 'break-word' },
  strong: { fontWeight: 500 },
  soft: { color: tokens.mutedForeground },
  /** the ones nobody looks for first, while there is no room for all */
  less: { display: { default: 'table-cell', [sheet.tight]: 'none' } },
  clip: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  wide: (width: string) => ({ width }),
})
