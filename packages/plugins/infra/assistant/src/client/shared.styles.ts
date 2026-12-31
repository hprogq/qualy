import * as stylex from '@stylexjs/stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { panel } from './panel.stylex.ts'

/** what comes whole comes into focus where it will stand */
const sharp = stylex.keyframes({
  from: { opacity: 0, filter: 'blur(7px)', transform: 'translateY(6px)' },
})
const rising = stylex.keyframes({ from: { opacity: 0, transform: 'translateY(7px)' } })

// What more than one part of the panel is drawn with.
//
// What is read is 15 and what is said beside it 13, at a desk and in a hand
// alike; what was looked at on the way is a little larger in a hand. The left
// edge of everything that is said is one line.
export const shared = stylex.create({
  row: { display: 'flex', alignItems: 'center', gap: 7 },
  grow: { flexGrow: 1, minWidth: 0 },
  clip: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  mute: { color: t.mutedForeground },
  small: { fontSize: 13, lineHeight: '20px' },
  file: { display: 'none' },
  // ---- the head of the panel, and of what is looked at in its place
  head: {
    display: 'flex',
    height: { default: 56, [breakpoints.phone]: 48 },
    flexShrink: 0,
    alignItems: 'center',
    gap: { default: 2, [breakpoints.phone]: 0 },
    paddingInline: { default: '12px 10px', [breakpoints.phone]: '8px 6px' },
  },
  title: {
    minWidth: 0,
    margin: 0,
    paddingInlineStart: { default: 2, [breakpoints.phone]: 0 },
    fontSize: { default: 15, [breakpoints.phone]: 16 },
    lineHeight: '22px',
    fontWeight: 600,
  },
  key: {
    width: { default: 34, [breakpoints.phone]: 44 },
    height: { default: 34, [breakpoints.phone]: 44 },
    borderRadius: { default: 8, [breakpoints.phone]: 12 },
    color: {
      default: t.surfaceMutedForeground,
      ':hover': t.foreground,
      [breakpoints.phone]: t.foreground,
    },
  },
  smallKey: {
    width: { default: 28, [breakpoints.phone]: 40 },
    height: { default: 28, [breakpoints.phone]: 44 },
    borderRadius: 7,
    color: { default: t.surfaceMutedForeground, ':hover': t.foreground },
  },
  // ---- what stands under it and scrolls
  body: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'none',
    paddingInline: { default: 20, [breakpoints.phone]: 16 },
  },
  quiet: { color: t.mutedForeground, paddingBlock: 24, textAlign: 'center' },
  // ---- keys that are words
  link: {
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    color: t.foreground,
    font: 'inherit',
    fontWeight: 500,
    textAlign: 'start',
    textDecorationLine: 'underline',
    textDecorationColor: {
      default: `color-mix(in oklab, ${t.foreground} 28%, transparent)`,
      ':hover': 'currentColor',
    },
    textUnderlineOffset: 4,
    cursor: 'pointer',
  },
  dot: { width: 8, height: 8, flexShrink: 0, borderRadius: '50%', backgroundColor: t.warning },
  due: { color: t.warningForeground },
  ok: { color: t.success },
  // ---- something it would do, or did: an edge of its own, which a chosen
  // line inside it never covers
  card: {
    overflow: 'hidden',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: t.border,
    borderRadius: 14,
    backgroundColor: t.surface,
    outlineStyle: 'none',
  },
  cardHead: {
    display: 'flex',
    height: { default: 48, [breakpoints.phone]: 50 },
    alignItems: 'center',
    gap: 12,
    paddingInline: 15,
  },
  cardName: {
    minWidth: 0,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    fontWeight: 600,
    color: t.foreground,
  },
  cardAct: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    fontSize: 13,
    color: t.mutedForeground,
  },
  cardIcon: {
    width: 18,
    height: 18,
    flexShrink: 0,
    marginInline: '-2px -1px',
    strokeWidth: 1.7,
    color: t.surfaceMutedForeground,
  },
  rule: {
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: t.divider,
  },
  foot: {
    display: 'flex',
    flexWrap: { default: 'nowrap', [breakpoints.phone]: 'wrap' },
    alignItems: 'center',
    gap: 8,
    paddingBlock: { default: 12, [breakpoints.phone]: '14px 15px' },
    paddingInline: 15,
  },
  /** what holds the keys of a foot at its end, which in a hand take all of it */
  spring: { flexGrow: 1, display: { default: null, [breakpoints.phone]: 'none' } },
  act: {
    height: { default: 34, [breakpoints.phone]: 44 },
    // two of them share a row of a hand evenly, whatever is in them
    flexGrow: { default: null, [breakpoints.phone]: 1 },
    flexBasis: { default: null, [breakpoints.phone]: 'calc(50% - 4px)' },
    paddingInline: 13,
    borderRadius: { default: 9, [breakpoints.phone]: 10 },
    fontSize: { default: 14, [breakpoints.phone]: 15 },
  },
  // ---- how things come
  sharp: {
    animationName: { default: sharp, [panel.still]: 'none' },
    animationDuration: '340ms',
    animationTimingFunction: 'cubic-bezier(0.2, 0.7, 0.2, 1)',
    animationFillMode: 'backwards',
  },
  rises: {
    animationName: { default: rising, [panel.still]: 'none' },
    animationDuration: '260ms',
    animationTimingFunction: panel.go,
    animationFillMode: 'backwards',
  },
})
