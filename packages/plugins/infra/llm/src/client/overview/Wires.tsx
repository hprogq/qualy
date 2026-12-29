import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { grid } from './grid.ts'
import { cardOf, portOf, seatOf } from './wire-names.ts'

// The wires between two columns of cards, and the ports they end in. The
// browser itself lays them from card to card, by the names the cards have for
// it: they are where they belong in the first picture a server sends, and
// stay there however the text beside them runs, with nothing measured.

const REDUCE = '@media (prefers-reduced-motion: reduce)'
const wire = `color-mix(in oklab, ${tokens.foreground} 46%, ${tokens.surface})`
/** a port, with the ring of ground around it that keeps the edge clear */
const PORT = 15
/** how far from the middle of a port its wire begins */
const CLEAR = 7
/** no nearer to a corner of its card than this */
const CORNER = 32
/** room over and under a wire for half of its own width */
const ROOM = 3
/** both ends of a level wire are at one height, and it is to be seen all the same */
const LEVEL = 0.1

/** how an ability stands towards whoever would work for it */
export type Wired = 'on' | 'due' | 'held' | 'none'

/** where the port of a provider stands on its card: level with the abilities it answers for */
const levelWith = (card: string, from: readonly number[]) => {
  const top = `calc(anchor(${card} top) + ${String(CORNER)}px)`
  if (from.length === 0) return top
  const middle = from.map((at) => `anchor(${portOf(at)} center)`).join(' + ')
  const bottom = `calc(anchor(${card} bottom) - ${String(CORNER)}px)`
  return `clamp(${top}, calc((${middle}) / ${String(from.length)}), ${bottom})`
}

const styles = stylex.create({
  port: {
    position: 'absolute',
    zIndex: 3,
    width: PORT,
    height: PORT,
    borderRadius: '50%',
    pointerEvents: 'none',
    '::after': {
      content: '""',
      position: 'absolute',
      inset: 3,
      borderRadius: '50%',
      backgroundColor: wire,
      transitionProperty: 'background-color, box-shadow, inset',
      transitionDuration: { default: '180ms', [REDUCE]: '0s' },
    },
  },
  off: {
    '::after': {
      backgroundColor: tokens.surface,
      boxShadow: `inset 0 0 0 1.5px color-mix(in oklab, ${tokens.foreground} 26%, ${tokens.surface})`,
    },
  },
  due: {
    '::after': {
      backgroundColor: tokens.surface,
      boxShadow: `inset 0 0 0 1.5px ${tokens.warning}`,
    },
  },
  /** what the reader is at ends here */
  lit: { '::after': { inset: 1.5 } },
  litOn: { '::after': { backgroundColor: tokens.foreground } },
  // ---- on the edge of an ability, and half of it on the ground beside a provider ----
  from: {
    insetBlockStart: '50%',
    insetInlineEnd: PORT / -2,
    marginBlockStart: PORT / -2,
    backgroundColor: tokens.surface,
  },
  named: (name: string) => ({ anchorName: name }),
  to: (card: string, top: string, name: string) => ({
    anchorName: name,
    top,
    left: `anchor(${card} left)`,
  }),
  toPlace: {
    marginBlockStart: PORT / -2,
    marginInlineStart: PORT / -2,
    backgroundImage: `linear-gradient(90deg, ${tokens.surfaceInset} 50%, ${tokens.surface} 50%)`,
  },
  // ---- a wire ----
  // laid the way the wire does not go it has no height, and what is in it is not seen
  box: {
    position: 'absolute',
    zIndex: 1,
    overflow: 'hidden',
    pointerEvents: 'none',
    transitionProperty: 'opacity',
    transitionDuration: { default: '180ms', [REDUCE]: '0s' },
  },
  boxLit: { zIndex: 2 },
  boxQuiet: { opacity: 0.28 },
  laid: (left: string, right: string, top: string, bottom: string) => ({
    left,
    right,
    top,
    bottom,
  }),
  drawing: {
    position: 'absolute',
    insetBlockStart: ROOM,
    insetInlineStart: 0,
    display: 'block',
    width: '100%',
    height: `calc(100% - ${String(2 * ROOM)}px)`,
    overflow: 'visible',
    fill: 'none',
  },
  drawingLevel: { height: `calc(100% - ${String(2 * ROOM - LEVEL)}px)` },
  // it is drawn from the ability to the provider, and let go of the other way
  drawn: {
    clipPath: `inset(-${String(ROOM)}px 100% -${String(ROOM)}px 0)`,
    transitionProperty: 'clip-path',
    transitionDuration: { default: '460ms', [REDUCE]: '0s' },
    transitionTimingFunction: 'cubic-bezier(0.3, 0.7, 0.2, 1)',
  },
  drawnOn: { clipPath: `inset(-${String(ROOM)}px 0 -${String(ROOM)}px 0)` },
  line: {
    stroke: wire,
    strokeWidth: 1.5,
    transitionProperty: 'stroke, stroke-width',
    transitionDuration: { default: '180ms', [REDUCE]: '0s' },
  },
  lineLit: { stroke: tokens.foreground, strokeWidth: 2.5 },
  dots: {
    stroke: `color-mix(in oklab, ${tokens.foreground} 20%, transparent)`,
    strokeWidth: 1.5,
    strokeLinecap: 'round',
    strokeDasharray: '0.1 5',
    opacity: 0,
    transitionProperty: 'opacity, stroke-width',
    transitionDuration: { default: '240ms', [REDUCE]: '0s' },
  },
  dotsDue: { stroke: tokens.warning },
  dotsOn: { opacity: 1 },
  dotsLit: { strokeWidth: 2.5 },
  // as wide as a pointer finds without looking for it
  reach: { stroke: 'transparent', strokeWidth: 15, pointerEvents: 'stroke' },
})

export type Tone = 'on' | 'due' | 'off'

const toned = (tone: Tone, lit: boolean) =>
  [
    styles.port,
    tone === 'off' && styles.off,
    tone === 'due' && styles.due,
    lit && styles.lit,
    lit && tone === 'on' && styles.litOn,
    grid.wired,
  ] as const

/** the end of a wire at an ability, on the card it belongs to */
export function FromPort({
  at,
  tone,
  lit,
}: {
  readonly at: number
  readonly tone: Tone
  readonly lit: boolean
}) {
  return (
    <span
      aria-hidden
      data-port={portOf(at)}
      {...stylex.props(toned(tone, lit), styles.from, styles.named(portOf(at)))}
    />
  )
}

/** the end at a provider, beside the card and not in it: it stands by the abilities */
export function ToPort({
  at,
  from,
  tone,
  lit,
}: {
  readonly at: number
  /** the abilities it answers for now */
  readonly from: readonly number[]
  readonly tone: Tone
  readonly lit: boolean
}) {
  const card = cardOf(at)
  return (
    <span
      aria-hidden
      data-port={seatOf(at)}
      {...stylex.props(
        toned(tone, lit),
        styles.toPlace,
        styles.to(card, levelWith(card, from), seatOf(at)),
      )}
    />
  )
}

const DOWN = 'M0 0C50 0 50 100 100 100'
const UP = 'M0 100C50 100 50 0 100 0'

/** where the end of a wire may be: under its beginning, or over it; the other one has no height */
const laid = (from: string, to: string, down: boolean) => {
  const [over, under] = down ? [from, to] : [to, from]
  return styles.laid(
    `calc(anchor(${from} center) + ${String(CLEAR)}px)`,
    `calc(anchor(${to} center) + ${String(CLEAR)}px)`,
    `calc(anchor(${over} center) - ${String(ROOM)}px)`,
    `calc(anchor(${under} center) - ${String(ROOM)}px)`,
  )
}

export function Wire({
  from,
  to,
  stands,
  lit,
  quiet,
  onNear,
}: {
  readonly from: number
  readonly to: number
  readonly stands: Wired
  /** the reader is at it, or at one of its ends */
  readonly lit: boolean
  /** they are at another one */
  readonly quiet: boolean
  readonly onNear: (near: boolean) => void
}) {
  const dotted = stands === 'due' || stands === 'held'
  return [true, false].map((down) => {
    const way = { d: down ? DOWN : UP, vectorEffect: 'non-scaling-stroke' } as const
    const drawing = { viewBox: '0 0 100 100', preserveAspectRatio: 'none' } as const
    return (
      <span
        key={String(down)}
        aria-hidden
        data-wire={stands}
        data-lit={lit || undefined}
        {...stylex.props(
          styles.box,
          lit && styles.boxLit,
          quiet && styles.boxQuiet,
          laid(portOf(from), seatOf(to), down),
          grid.wired,
        )}
      >
        <svg
          {...drawing}
          {...stylex.props(
            styles.drawing,
            down && styles.drawingLevel,
            styles.drawn,
            stands === 'on' && styles.drawnOn,
          )}
        >
          <path {...way} {...stylex.props(styles.line, lit && styles.lineLit)} />
        </svg>
        <svg {...drawing} {...stylex.props(styles.drawing, down && styles.drawingLevel)}>
          <path
            {...way}
            {...stylex.props(
              styles.dots,
              stands === 'due' && styles.dotsDue,
              dotted && styles.dotsOn,
              lit && styles.dotsLit,
            )}
          />
          {stands !== 'none' && (
            <path
              {...way}
              onPointerEnter={(event) => event.pointerType !== 'touch' && onNear(true)}
              onPointerLeave={() => onNear(false)}
              {...stylex.props(styles.reach)}
            />
          )}
        </svg>
      </span>
    )
  })
}
