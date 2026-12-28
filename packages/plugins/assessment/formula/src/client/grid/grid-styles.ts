import * as stylex from '@stylexjs/stylex'
import { gridStyles as shared } from '@qualy/web-table/grid-styles'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

const LIT = `color-mix(in oklab, ${tokens.foreground} 4%, ${tokens.surface})`
const LIT_HEAD = `color-mix(in oklab, ${tokens.foreground} 7%, ${tokens.surface})`

// What a table of examples has besides what every table that is written in
// has: what an example should come to and does stays at its far side, while
// the parameters go by between that and the name.
const own = stylex.create({
  // what stands at the far side is as wide as it is told: the one before it
  // has to know where to stop
  tail: (expected: string, actual: string, acts: string) => ({
    '--expected': expected,
    '--actual': actual,
    '--acts': acts,
  }),
  headTall: { height: 50, lineHeight: '17px' },
  headLit: { backgroundColor: LIT_HEAD, fontWeight: 500, color: tokens.foreground },
  headKey: {
    display: 'block',
    fontSize: 11.5,
    lineHeight: '15px',
    fontWeight: 400,
    color: `color-mix(in oklab, ${tokens.mutedForeground} 78%, transparent)`,
  },
  headPiece: {
    display: 'inline-block',
    width: 8,
    height: 8,
    marginInlineStart: 8,
    borderRadius: 2,
    verticalAlign: 1,
  },
  lit: { backgroundColor: LIT },
  gone: { color: tokens.mutedForeground },
  expected: {
    position: 'sticky',
    insetInlineEnd: 'calc(var(--actual) + var(--acts))',
    zIndex: 2,
    width: 'var(--expected)',
    minWidth: 'var(--expected)',
    maxWidth: 'var(--expected)',
    boxShadow: `-1px 0 0 ${tokens.border}`,
  },
  actual: {
    position: 'sticky',
    insetInlineEnd: 'var(--acts)',
    zIndex: 2,
    width: 'var(--actual)',
    minWidth: 'var(--actual)',
    maxWidth: 'var(--actual)',
  },
  actualValue: { fontWeight: 600 },
  actualWords: { fontWeight: 400, fontSize: 13, color: tokens.mutedForeground },
  bad: { color: tokens.danger },
  acts: {
    position: 'sticky',
    insetInlineEnd: 0,
    zIndex: 2,
    width: 'var(--acts)',
    minWidth: 'var(--acts)',
    maxWidth: 'var(--acts)',
    paddingInline: '10px 8px',
    borderInlineEndWidth: 0,
  },
  keys: { color: 'var(--keys)' },
  headStuck: { zIndex: 4 },
  // ---- the name, with what became of it and what is proposed of it ----
  named: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 10 },
  // before the box the name is written in, which begins behind it
  before: { position: 'relative', zIndex: 2, display: 'flex', flexShrink: 0 },
  nameWords: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
  },
  // no longer than a name is read, unless the column was made wider
  nameShort: { maxWidth: 248 },
  unnamed: { fontWeight: 400, color: tokens.mutedForeground },
  struck: {
    textDecorationLine: 'line-through',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 38%, transparent)`,
  },
  aside: { flexShrink: 0, marginInlineStart: 'auto', paddingInlineStart: 6 },
  was: {
    marginInlineEnd: 7,
    fontWeight: 400,
    color: tokens.mutedForeground,
    textDecorationLine: 'line-through',
  },
  moved: { fontWeight: 600 },
  boxMono: { fontSize: 13 },
  // ---- what a column is about, under the cell that is written in ----
  note: { display: 'block', width: 250, whiteSpace: 'normal', textAlign: 'start' },
  noteName: { fontSize: 14, fontWeight: 600 },
  noteKey: { marginInlineStart: 8, fontSize: 12, color: tokens.mutedForeground },
  noteRule: {
    display: 'block',
    marginBlockStart: 1,
    fontSize: 12.5,
    lineHeight: '19px',
    color: tokens.mutedForeground,
  },
  noteWords: {
    display: 'block',
    marginBlockStart: 5,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
  },
  noteWrong: { color: tokens.danger },
})

export const gridStyles = { ...shared, ...own }
