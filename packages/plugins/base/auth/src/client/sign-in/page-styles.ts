import * as stylex from '@stylexjs/stylex'
import { sheaf } from '@qualy/ui/sheaf/widths.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// The styles more than one view of the sign-in page is drawn with. What stands
// between the parts of a view is less in a lower window (`--sheaf-tall`), so that
// all of it is in sight on a small laptop and on a small phone.

export const pageStyles = stylex.create({
  panel: { display: 'flex', flexDirection: 'column' },
  // every page in this frame is called by one large line
  title: {
    margin: 0,
    fontSize: 28,
    lineHeight: 1.36,
    fontWeight: 600,
    letterSpacing: '-0.02em',
    textWrap: 'balance',
    overflowWrap: 'break-word',
  },
  // and the first of them, which has the product's name in it, by a larger one
  titleFirst: { fontSize: 34, letterSpacing: '-0.03em' },
  // the way back, whether it is a key or a link
  back: {
    alignSelf: 'flex-start',
    display: 'inline-flex',
    // as high as a thumb wants it, and no higher in the page for that
    height: { default: 30, [sheaf.hand]: 44 },
    marginBlock: { default: '-6px 0', [sheaf.hand]: '-13px 0' },
    alignItems: 'center',
    gap: 6,
    marginInlineStart: -7,
    paddingInline: '6px 9px',
    borderWidth: 0,
    borderRadius: 8,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    fontFamily: 'inherit',
    fontSize: { default: 14, [sheaf.hand]: 15 },
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    textDecoration: 'none',
    cursor: 'pointer',
  },
  underBack: { marginTop: { default: 3, [sheaf.hand]: 2 } },
  primaries: {
    display: 'flex',
    flexDirection: 'column',
    gap: { default: 11, [sheaf.hand]: 10 },
    marginTop: 'clamp(22px, calc(var(--sheaf-tall) * 0.041), 38px)',
  },
  primaryName: {
    flex: 1,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  // what cannot be pressed while something else is on its way
  waits: { opacity: 0.42, cursor: 'default' },
  // the way in this browser took last time, said quietly beside its name
  last: {
    flexShrink: 0,
    paddingBlock: 2,
    paddingInline: 7,
    borderRadius: tokens.radiusPill,
    backgroundColor: `color-mix(in oklab, currentColor 8%, transparent)`,
    fontSize: 11.5,
    fontWeight: 500,
    lineHeight: '16px',
    opacity: 0.75,
  },
  notice: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 12,
    marginTop: 'clamp(16px, calc(var(--sheaf-tall) * 0.027), 24px)',
    paddingBlock: 14,
    paddingInline: '16px 10px',
    borderRadius: 14,
  },
  noticeDanger: {
    backgroundColor: `color-mix(in oklab, ${tokens.danger} 5%, ${tokens.surface})`,
    boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${tokens.danger} 24%, transparent)`,
  },
  noticeIcon: { flexShrink: 0, marginTop: 1 },
  noticeDangerIcon: { color: tokens.danger },
  noticeWords: { display: 'flex', flex: 1, minWidth: 0, flexDirection: 'column', gap: 4 },
  noticeTitle: { fontSize: 14, fontWeight: 600 },
  retry: {
    marginTop: 18,
    display: 'inline-flex',
    height: 40,
    alignItems: 'center',
    paddingInline: 16,
    borderWidth: 0,
    borderRadius: 11,
    backgroundColor: { default: tokens.surface, ':hover': tokens.surfaceMuted },
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
    fontFamily: 'inherit',
    fontSize: 14,
    fontWeight: 500,
    color: tokens.foreground,
    cursor: 'pointer',
  },
})
