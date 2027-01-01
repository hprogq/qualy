import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

/** what the lists of this page draw their lines with, at a desk and in the hand */
export const rows = stylex.create({
  body: { overflowX: 'auto' },
  fill: { flexGrow: 1 },
  cut: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  line: { display: 'block' },
  under: { display: 'block', fontSize: 13, lineHeight: '18px', color: tokens.mutedForeground },
  lack: { color: tokens.warningForeground },
  gain: { color: tokens.successForeground },
  quiet: { color: tokens.mutedForeground },
  struck: {
    color: tokens.surfaceMutedForeground,
    textDecorationLine: 'line-through',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 55%, transparent)`,
  },
  wrap: { textWrap: 'var(--q-tidy-wrap)' },
  cure: {
    marginInlineStart: 9,
    padding: 0,
    borderRadius: 4,
    fontWeight: 500,
    color: tokens.foreground,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)`,
    textUnderlineOffset: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  acts: { display: 'flex', justifyContent: 'flex-end', gap: 6 },
  // ---- in the hand ----
  list: { display: 'flex', flexDirection: 'column', paddingInline: layout.pageGutter },
  one: {
    paddingBlock: 14,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 15,
    lineHeight: '23px',
  },
  top: { display: 'flex', alignItems: 'baseline', gap: 10 },
  topEnd: { flexShrink: 0, marginInlineStart: 'auto' },
  keys: { display: 'flex', gap: 8, marginBlockStart: 10 },
  key: {
    height: { default: 32, [breakpoints.phone]: 44 },
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
})
