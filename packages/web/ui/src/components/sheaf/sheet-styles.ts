import * as stylex from '@stylexjs/stylex'
import { layoutPreferenceRoot } from '../../theme/layout-preference.stylex.ts'
import { tokens } from '../../theme/tokens.stylex.ts'
import { sheaf } from './widths.stylex.ts'

// How several sheets of paper lie on one another: under a page (sheets.tsx), and
// for a moment over the one that comes after it (opening.tsx).

const REDUCE = '@media (prefers-reduced-motion: reduce)'
/** the page was asked for from a sheet for a few keys, and this is its first frame */
const FROM_NARROW = '[data-document-entrance="narrow"]'

/** the strongest a line gets, where the pointer is */
const LIT = `color-mix(in srgb, ${tokens.foreground} 44%, transparent)`
/** where a sheet begins under the bar, its line is drawn from below the bar on; any other has all of it */
const UNDER =
  'calc(var(--sheaf-top) - var(--up) + 20 * max(0px, calc(var(--sheaf-top) - var(--up) - 64px)))'

const TO_WIDTH = 'calc(100cqw - 2 * var(--sheaf-side) + 2 * var(--far, 0px))'
const FROM_WIDTH = 'calc(100cqw - 2 * var(--sheaf-from-side) + 2 * var(--from-far, 0px))'
const grow = stylex.keyframes({
  from: {
    transform: `translate3d(0, calc(var(--sheaf-from-top) - var(--sheaf-top)), 0) scaleX(tan(atan2(${FROM_WIDTH}, ${TO_WIDTH})))`,
  },
})

// How far a sheet looks out beside the front one. In a narrow window the two next to
// it keep their edges in sight, closer to one another than they would lie otherwise.
const nextTo = (side: string) => `min(max(61px, 4.236cqw), calc(${side} * 0.4))`
const secondTo = (side: string) => `min(max(152px, 10.556cqw), calc(${side} - 14px))`
const SIDE = 'var(--sheaf-side)'
const FROM_SIDE = 'var(--sheaf-from-side)'

export const sheetStyles = stylex.create({
  // the room the sheets are laid in; whoever lays them says how high it is
  room: { containerType: 'inline-size', containerName: 'sheaf' },
  // where the front one lies, and where it lay on the page before
  narrow: {
    '--sheaf-side': { default: sheaf.narrowSide, [sheaf.hand]: sheaf.handSide },
    '--sheaf-top': { default: sheaf.narrowTop, [sheaf.hand]: sheaf.handTop },
    '--sheaf-round': { default: '22px', [sheaf.hand]: '26px' },
  },
  wide: {
    '--sheaf-side': { default: sheaf.wideSide, [sheaf.hand]: sheaf.handSide },
    '--sheaf-top': { default: sheaf.wideTop, [sheaf.hand]: sheaf.handTop },
    '--sheaf-round': { default: '22px', [sheaf.hand]: '26px' },
    '--sheaf-from-side': { default: sheaf.narrowSide, [sheaf.hand]: sheaf.handSide },
    '--sheaf-from-top': { default: sheaf.narrowTop, [sheaf.hand]: sheaf.handTop },
  },
  scene: {
    position: 'absolute',
    inset: 0,
    overflow: 'clip',
    pointerEvents: 'none',
    backgroundColor: tokens.desk,
  },
  sheet: {
    position: 'absolute',
    insetInline: 'calc(var(--sheaf-side) - var(--far))',
    top: 'calc(var(--sheaf-top) - var(--up))',
    // shifted, it still runs off the foot of the window
    bottom: 'calc(-1 * var(--slide))',
    borderStartStartRadius: 'var(--round)',
    borderStartEndRadius: 'var(--round)',
    transformOrigin: '50% 0',
    transform: {
      default:
        'translate3d(calc(var(--sheaf-x, 0) * var(--slide)), calc(var(--sheaf-y, 0) * var(--slide)), 0)',
      [sheaf.hand]: 'none',
    },
  },
  // each further out by more than the one before it, and a little further back
  first: {
    '--far': { default: nextTo(SIDE), [sheaf.hand]: '-15px' },
    '--from-far': { default: nextTo(FROM_SIDE), [sheaf.hand]: '-15px' },
    '--up': { default: 'max(39px, calc(var(--sheaf-tall) * 0.0436))', [sheaf.hand]: '11px' },
    '--slide': '15px',
    '--round': { default: '29px', [sheaf.hand]: '24px' },
  },
  second: {
    '--far': { default: secondTo(SIDE), [sheaf.hand]: '-29px' },
    '--from-far': { default: secondTo(FROM_SIDE), [sheaf.hand]: '-29px' },
    '--up': { default: 'max(83px, calc(var(--sheaf-tall) * 0.092))', [sheaf.hand]: '21px' },
    '--slide': '35px',
    '--round': { default: '36px', [sheaf.hand]: '22px' },
  },
  third: {
    '--far': 'max(273px, 18.958cqw)',
    '--from-far': 'max(273px, 18.958cqw)',
    '--up': 'max(131px, calc(var(--sheaf-tall) * 0.1453))',
    '--slide': '59px',
    '--round': '43px',
    display: { default: 'block', [sheaf.hand]: 'none' },
  },
  fourth: {
    '--far': 'max(424px, 29.444cqw)',
    '--from-far': 'max(424px, 29.444cqw)',
    '--up': 'max(183px, calc(var(--sheaf-tall) * 0.2036))',
    '--slide': '87px',
    '--round': '50px',
    display: { default: 'block', [sheaf.hand]: 'none' },
  },
  firstTone: {
    backgroundColor: {
      default: `color-mix(in oklab, ${tokens.surface}, ${tokens.desk} 17%)`,
      [sheaf.hand]: `color-mix(in oklab, ${tokens.surface}, ${tokens.desk} 26%)`,
    },
  },
  secondTone: {
    backgroundColor: {
      default: `color-mix(in oklab, ${tokens.surface}, ${tokens.desk} 33%)`,
      [sheaf.hand]: `color-mix(in oklab, ${tokens.surface}, ${tokens.desk} 55%)`,
    },
  },
  thirdTone: { backgroundColor: `color-mix(in oklab, ${tokens.surface}, ${tokens.desk} 50%)` },
  fourthTone: { backgroundColor: `color-mix(in oklab, ${tokens.surface}, ${tokens.desk} 67%)` },
  line: {
    position: 'absolute',
    inset: 0,
    borderWidth: '1px 1px 0',
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderStartStartRadius: 'inherit',
    borderStartEndRadius: 'inherit',
    maskImage: {
      default: `linear-gradient(to bottom, transparent calc(50px - ${UNDER}), #000 calc(160px - ${UNDER}))`,
      [sheaf.hand]: 'none',
    },
  },
  lit: { borderColor: LIT },
  // the same lines once more, seen only as far as the light of the pointer reaches
  light: {
    position: 'absolute',
    inset: 0,
    display: { default: 'block', [sheaf.hand]: 'none' },
    opacity: 'var(--sheaf-near, 0)',
    maskImage:
      'radial-gradient(circle 250px at var(--sheaf-hand-x, 0px) var(--sheaf-hand-y, 0px), #000, rgb(0 0 0 / 0.69) 17%, rgb(0 0 0 / 0.44) 33%, rgb(0 0 0 / 0.25) 50%, rgb(0 0 0 / 0.11) 67%, rgb(0 0 0 / 0.03) 83%, transparent)',
  },
  front: {
    position: 'absolute',
    insetInline: 'var(--sheaf-side)',
    top: 'var(--sheaf-top)',
    bottom: 0,
    borderWidth: '1px 1px 0',
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderStartStartRadius: 'var(--sheaf-round)',
    borderStartEndRadius: 'var(--sheaf-round)',
    transformOrigin: '50% 0',
    backgroundColor: tokens.surface,
  },
  // out of the sheet of the page before: the front one leads, the others come after it
  grows: {
    animationName: {
      default: 'none',
      [stylex.when.ancestor(FROM_NARROW, layoutPreferenceRoot)]: {
        default: grow,
        [REDUCE]: 'none',
      },
    },
    animationDuration: 'calc(440ms + 45ms * var(--after, 0))',
    animationTimingFunction: 'cubic-bezier(0.3, 0.75, 0.15, 1)',
    animationFillMode: 'backwards',
  },
  after1: { '--after': 1 },
  after2: { '--after': 2 },
  after3: { '--after': 3 },
  after4: { '--after': 4 },
})

/** the sheets behind the front one, the furthest of them first */
export const BEHIND = [
  { key: 4, at: sheetStyles.fourth, tone: sheetStyles.fourthTone, after: sheetStyles.after4 },
  { key: 3, at: sheetStyles.third, tone: sheetStyles.thirdTone, after: sheetStyles.after3 },
  { key: 2, at: sheetStyles.second, tone: sheetStyles.secondTone, after: sheetStyles.after2 },
  { key: 1, at: sheetStyles.first, tone: sheetStyles.firstTone, after: sheetStyles.after1 },
] as const
