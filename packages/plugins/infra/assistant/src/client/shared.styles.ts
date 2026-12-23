import * as stylex from '@stylexjs/stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'

// what more than one part of the panel is drawn with
export const shared = stylex.create({
  // As tall as the shell's top bar beside it, so the two rules under them
  // run as one line across the window. The title starts on the column the
  // conversation starts on; the last key's glyph ends where it ends.
  head: {
    height: layout.topBarHeight,
    borderBottomStyle: 'solid',
    borderBottomWidth: 1,
    borderBottomColor: t.border,
    paddingLeft: { default: 16, [breakpoints.phone]: 4 },
    paddingRight: 8,
    gap: 2,
    flexShrink: 0,
  },
  // a view inside the panel: its way back stands where the title began
  headBack: { paddingLeft: 8 },
  chipWords: {
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
    lineHeight: 1.35,
    paddingRight: 4,
  },
  quiet: { color: t.mutedForeground, paddingBlock: 24, textAlign: 'center' },
  row: { display: 'flex', alignItems: 'center', gap: 7 },
  grow: { flexGrow: 1, minWidth: 0 },
  title: { fontSize: 14, fontWeight: 600 },
  scroll: {
    overflowY: 'auto',
    flexGrow: 1,
    minHeight: 0,
    padding: 16,
    overscrollBehavior: 'contain',
  },
  bubble: {
    backgroundColor: t.surfaceMuted,
    paddingBlock: 9,
    paddingInline: 13,
    borderRadius: 14,
    marginLeft: 'auto',
    width: 'fit-content',
    maxWidth: '85%',
    marginBottom: 16,
    whiteSpace: 'pre-wrap',
    maxHeight: 260,
    overflowY: 'auto',
  },
  box: {
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: t.border,
    borderRadius: 12,
    padding: 12,
    marginBlock: 10,
  },
  dot: { width: 8, height: 8, borderRadius: 8, backgroundColor: t.warning, flexShrink: 0 },
  amber: {
    color: t.warningForeground,
    borderColor: t.warning,
    backgroundColor: 'color-mix(in srgb, var(--q-warning) 16%, var(--q-surface))',
  },
  badge: {
    paddingInline: 8,
    paddingBlock: 3,
    borderRadius: 6,
    fontSize: 12,
    flexShrink: 0,
    backgroundColor: t.surfaceMuted,
  },
  green: {
    color: t.successForeground,
    backgroundColor: 'color-mix(in srgb, var(--q-success) 12%, var(--q-surface))',
  },
  fx: {
    height: 32,
    width: 32,
    display: 'grid',
    placeItems: 'center',
    borderRadius: 8,
    backgroundColor: t.surfaceMuted,
    flexShrink: 0,
  },
  label: { fontWeight: 500, lineHeight: 1.45 },
  step: {
    minHeight: 26,
    gap: 8,
    fontSize: 13,
    color: t.surfaceMutedForeground,
  },
  stepIcon: { flexShrink: 0, color: t.mutedForeground },
  stepFailed: { color: t.warningForeground },
  stepWords: { flexShrink: 0 },
  steps: { display: 'flex', flexDirection: 'column', gap: 6, marginBlock: 10 },
  pair: { display: 'flex', flexDirection: 'column', gap: 2 },
  question: { fontSize: 13, color: t.mutedForeground, lineHeight: 1.5 },
  reply: { whiteSpace: 'pre-wrap', lineHeight: 1.6 },
  clip: { whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' },
  success: { color: t.successForeground },
  holding: { padding: 14 },
  facts: { marginTop: 12 },
  // Yes and no are the same size. Columns, because a flexible key starts from
  // its own padding and so comes out wider than two that are joined.
  cardActions: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
    gap: 8,
    marginTop: 14,
  },
  // as tall as a finger needs on a phone, said by the stylesheet so the
  // first frame already is
  cardKey: { height: { default: 32, [breakpoints.phone]: 40 } },
  file: { display: 'none' },
})
