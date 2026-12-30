import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { rounds as at } from './rounds.stylex.ts'

// How the round in front is set, for the round itself and for the outline that
// stands there before it: smaller where the window is low.

export const front = stylex.create({
  front: {
    position: 'relative',
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    paddingBlock: 12,
    paddingInline: 28,
    textAlign: 'center',
  },
  frontHand: { paddingBlock: '10px 22px', paddingInline: 18 },
  // over the circles that go out behind it
  words: {
    position: 'relative',
    display: 'flex',
    width: '100%',
    flexDirection: 'column',
    alignItems: 'center',
    marginBlockStart: { default: 32, [at.mid]: 26, [at.low]: 20 },
  },
  wordsHand: { marginBlockStart: 26 },
  // as tall as a name of two lines, and as wide and tall as the key
  nameRoom: {
    display: 'flex',
    height: { default: 104, [at.mid]: 88, [at.low]: 76 },
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'space-evenly',
  },
  nameRoomHand: { height: 74 },
  keyRoom: {
    width: 138,
    height: { default: 48, [at.mid]: 46, [at.low]: 44 },
    marginBlockStart: { default: 27, [at.mid]: 22, [at.low]: 18 },
    borderRadius: 12,
  },
  keyRoomHand: { width: '100%', height: 50, marginBlockStart: 22, borderRadius: 13 },
  name: {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 3,
    overflow: 'hidden',
    maxWidth: '15em',
    margin: 0,
    fontSize: { default: 36, [at.mid]: 30, [at.low]: 27 },
    lineHeight: { default: '52px', [at.mid]: '44px', [at.low]: '38px' },
    fontWeight: 600,
    letterSpacing: '-0.026em',
    textWrap: 'balance',
  },
  nameHand: { fontSize: 25, lineHeight: '37px', letterSpacing: '-0.022em' },
  counts: {
    marginBlockStart: { default: 15, [at.mid]: 13, [at.low]: 11 },
    fontSize: 15,
    lineHeight: '24px',
  },
  countsHand: { columnGap: 24, marginBlockStart: 11, fontSize: 14.5, lineHeight: '23px' },
  key: {
    display: 'inline-flex',
    boxSizing: 'border-box',
    height: { default: 48, [at.mid]: 46, [at.low]: 44 },
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    marginBlockStart: { default: 27, [at.mid]: 22, [at.low]: 18 },
    paddingInlineStart: 26,
    paddingInlineEnd: 22,
    borderRadius: 12,
    fontSize: 16,
    fontWeight: 500,
    textDecoration: 'none',
    whiteSpace: 'nowrap',
    color: tokens.primaryForeground,
    backgroundColor: {
      default: tokens.primary,
      ':hover': `color-mix(in oklab, ${tokens.primary} 88%, ${tokens.surface})`,
    },
    outline: 'none',
    boxShadow: {
      default: 'none',
      ':active': 'inset 0 0 0 999px color-mix(in oklab, currentColor 8%, transparent)',
      ':focus-visible': `0 0 0 2px ${tokens.surface}, 0 0 0 4px ${tokens.focusRing}`,
    },
  },
  keyHand: { width: '100%', height: 50, marginBlockStart: 22, borderRadius: 13 },
  arrow: { width: 17, height: 17 },
})

/** how large it is drawn: by the height there is at a desk, and one size in the hand */
export const drawn = stylex.create({
  ring: {
    display: 'block',
    width: { default: 288, [at.mid]: 244, [at.low]: 208 },
    height: { default: 288, [at.mid]: 244, [at.low]: 208 },
  },
  hand: { width: 208, height: 208 },
})
