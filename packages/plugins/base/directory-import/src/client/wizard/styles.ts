import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// The styles more than one step of an import is drawn with.

export const wizardStyles = stylex.create({
  stack: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 14 },
  fills: { display: 'flex', minHeight: 0, minWidth: 0, flexGrow: 1, flexDirection: 'column' },
  spring: { flexGrow: 1 },
  quiet: { margin: 0, fontSize: 12, lineHeight: 1.55, color: tokens.mutedForeground },
  sectionTitle: { margin: 0, fontSize: 13, fontWeight: 600 },
  sectionHead: { display: 'flex', minWidth: 0, alignItems: 'baseline', gap: 8, flexWrap: 'wrap' },
  /** a white panel inside the flow's own body, which is already inset */
  card: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    overflow: 'hidden',
    borderRadius: 14,
    backgroundColor: tokens.surface,
    boxShadow: `0 0 0 1px ${tokens.border}`,
  },
  cardPad: { gap: 10, paddingInline: 14, paddingBlock: 14 },
  cardTitle: { fontSize: 13, fontWeight: 600 },
  sample: {
    overflowX: 'auto',
    borderRadius: 10,
    backgroundColor: tokens.surfaceInset,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 12 },
  th: {
    textAlign: 'start',
    whiteSpace: 'nowrap',
    paddingInline: 10,
    paddingBlock: 8,
    fontWeight: 500,
    color: tokens.mutedForeground,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  td: {
    paddingInline: 10,
    paddingBlock: 8,
    whiteSpace: 'nowrap',
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  /** a select standing as a grid item, which fills its track rather than its words */
  wide: { width: '100%' },
})
