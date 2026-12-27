import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

const TWO = '@container folio (min-width: 1040px)'

/** the lines a tab beside the code is made of */
export const lineStyles = stylex.create({
  list: { minHeight: 0, flexGrow: 1, margin: 0, padding: 0, overflowY: 'auto', listStyle: 'none' },
  // of a list that has something after its last line
  lines: { margin: 0, padding: 0, listStyle: 'none' },
  // in line with the head of the tabs, whatever the room
  seat: { marginInline: { default: 28, [TWO]: 24, [breakpoints.phone]: 16 } },
  line: {
    display: 'grid',
    minHeight: 42,
    alignItems: 'center',
    gap: 12,
    marginInline: { default: 28, [TWO]: 24, [breakpoints.phone]: 16 },
    paddingBlock: 6,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  three: { gridTemplateColumns: 'minmax(0, 1.05fr) minmax(0, 1.15fr) minmax(0, 1.2fr)' },
  // it leads somewhere, or puts something else in sight
  leads: {
    display: 'flex',
    width: 'auto',
    minHeight: 56,
    alignItems: 'center',
    paddingBlock: 8,
    color: 'inherit',
    textAlign: 'start',
    textDecoration: 'none',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    borderRadius: { default: null, ':focus-visible': 6 },
  },
  words: { minWidth: 0, flexGrow: 1 },
  cut: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  title: { fontWeight: 500 },
  key: { fontSize: 12.5, color: tokens.mutedForeground },
  quiet: { color: tokens.surfaceMutedForeground },
  name: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
    textDecorationLine: { default: 'none', [stylex.when.ancestor(':hover')]: 'underline' },
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 30%, transparent)`,
    textUnderlineOffset: 3,
  },
  under: { display: 'block', fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
  when: { flexShrink: 0, fontSize: 13, color: tokens.mutedForeground },
  onward: { flexShrink: 0, color: tokens.mutedForeground },
  none: {
    margin: 0,
    paddingBlock: 14,
    paddingInline: { default: 28, [breakpoints.phone]: 16 },
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  tabs: { paddingInline: { default: '28px 14px', [TWO]: '24px 14px' } },
})
