import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// The styles more than one view of the sign-in page is drawn with.

export const pageStyles = stylex.create({
  panel: { display: 'flex', flexDirection: 'column' },
  subTitle: { margin: 0, marginTop: 20, fontSize: 24, fontWeight: 600, letterSpacing: '-0.025em' },
  primaries: { display: 'flex', flexDirection: 'column', gap: 10, marginTop: 32 },
  primaryName: {
    flex: 1,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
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
    marginTop: 24,
    paddingBlock: 14,
    paddingInline: '16px 10px',
    borderRadius: 12,
  },
  noticeDanger: {
    backgroundColor: `color-mix(in oklab, ${tokens.danger} 5%, ${tokens.background})`,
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
    borderRadius: 10,
    backgroundColor: { default: tokens.background, ':hover': tokens.surfaceMuted },
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
    fontFamily: 'inherit',
    fontSize: 14,
    fontWeight: 500,
    color: tokens.foreground,
    cursor: 'pointer',
  },
})
