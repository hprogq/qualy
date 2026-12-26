import { type PointerEvent, type ReactNode, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Tooltip, TooltipContent, TooltipTrigger } from '@qualy/ui/tooltip'
import { spanWord } from '../claims/words.ts'
import { type Bar, type Drawn, placeOf, restingAt, roomFor, spanOf, spotIn } from './chart.ts'
import type { Stage } from './plan.ts'
import type { ChartView } from './use-chart-view.ts'
import { STANDING_WORDS, useStageTimes } from './words.ts'
import * as m from '#messages'

// One stage on its line of the chart: where it stands in what is looked at,
// how long it is, and the edge it can be taken by.

const BAR = 27
/** a stage that is thinner than this is pressed beside itself as well */
const PRESS = 36
const CARD = 268

const styles = stylex.create({
  bar: {
    position: 'absolute',
    insetBlockStart: 10,
    minWidth: 6,
    height: BAR,
    padding: 0,
    overflow: 'hidden',
    fontSize: 13,
    fontWeight: 500,
    lineHeight: `${String(BAR)}px`,
    textAlign: 'start',
    whiteSpace: 'nowrap',
    cursor: 'pointer',
    outline: 'none',
    fontVariantNumeric: 'tabular-nums',
    filter: { default: null, ':hover': 'saturate(1.12) brightness(0.98)' },
  },
  focus: { boxShadow: { default: null, ':focus-visible': `0 0 0 2px ${tokens.focusRing}` } },
  at: (from: string, wide: string) => ({ left: from, width: wide }),
  press: {
    position: 'absolute',
    insetBlockStart: 10 - (PRESS - BAR) / 2,
    width: PRESS,
    height: PRESS,
    marginInlineStart: -PRESS / 2,
    cursor: 'pointer',
  },
  round: (from: number, to: number) => ({
    borderStartStartRadius: from,
    borderEndStartRadius: from,
    borderStartEndRadius: to,
    borderEndEndRadius: to,
  }),
  over: {
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 11%, ${tokens.surface})`,
    color: tokens.surfaceMutedForeground,
  },
  now: {
    backgroundColor: `color-mix(in oklab, ${tokens.success} 25%, ${tokens.surface})`,
    // it stands on what is over of the stage, which is a good deal stronger
    color: tokens.foreground,
  },
  later: {
    backgroundColor: tokens.surface,
    boxShadow: {
      default: `inset 0 0 0 1px color-mix(in oklab, ${tokens.foreground} 30%, transparent)`,
      ':focus-visible': `0 0 0 2px ${tokens.focusRing}`,
    },
    color: tokens.foreground,
  },
  gone: {
    position: 'absolute',
    insetBlock: 0,
    insetInlineStart: 0,
    backgroundColor: `color-mix(in oklab, ${tokens.success} 55%, ${tokens.surface})`,
  },
  wide: (share: string) => ({ width: share }),
  says: { position: 'relative', paddingInlineStart: 10 },
  behind: (by: number) => ({ paddingInlineStart: by + 9 }),
  // it goes on as long as the round does, which nobody has said
  fade: {
    position: 'absolute',
    insetBlock: -1,
    insetInlineEnd: -1,
    width: 'min(64px, 80%)',
    backgroundImage: `linear-gradient(90deg, transparent, ${tokens.surface})`,
  },
  beside: {
    position: 'absolute',
    insetBlockStart: 12,
    fontSize: 13,
    lineHeight: `${String(BAR - 4)}px`,
    color: tokens.surfaceMutedForeground,
    whiteSpace: 'nowrap',
    pointerEvents: 'none',
    fontVariantNumeric: 'tabular-nums',
  },
  left: (at: string) => ({ left: at }),
  right: (at: string) => ({ right: at }),
  away: {
    position: 'absolute',
    insetBlockStart: 11,
    height: 25,
    gap: 5,
    paddingInline: 9,
    borderRadius: 7,
    fontSize: 12.5,
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
    backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.hoverSurface },
  },
  atStart: { insetInlineStart: 4 },
  atEnd: { insetInlineEnd: 4, flexDirection: 'row-reverse' },
  glyph: { width: 13, height: 13 },
  hold: {
    position: 'absolute',
    zIndex: 5,
    insetBlockStart: 10,
    display: 'grid',
    width: 12,
    height: BAR,
    marginInlineStart: -6,
    placeItems: 'center',
    cursor: 'ew-resize',
    touchAction: 'pan-y',
    '--nub': { default: 0, ':hover': 1, ':active': 1 },
  },
  // a finger needs more to take hold of, and has asked for it by touching the stage
  holdWide: { width: 36, marginInlineStart: -18, touchAction: 'none', '--nub': 1 },
  nub: {
    width: 4,
    height: 15,
    borderRadius: 2,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 46%, transparent)`,
    opacity: 'var(--nub)',
    transitionProperty: 'opacity',
    transitionDuration: '120ms',
  },
  flag: {
    position: 'absolute',
    zIndex: 6,
    insetBlockStart: -19,
    paddingBlock: 2,
    paddingInline: 9,
    borderRadius: 7,
    backgroundColor: tokens.primary,
    color: tokens.primaryForeground,
    fontSize: 12.5,
    lineHeight: '20px',
    whiteSpace: 'nowrap',
    pointerEvents: 'none',
    fontVariantNumeric: 'tabular-nums',
  },
  back: (by: string) => ({ transform: `translateX(${by})` }),
  tip: {
    display: 'block',
    textAlign: 'start',
    lineHeight: '20px',
    fontSize: 13,
    wordBreak: 'keep-all',
  },
  tipName: { display: 'flex', gap: 9, fontWeight: 600 },
  tipAside: { fontWeight: 400, opacity: 0.74 },
  card: {
    position: 'absolute',
    zIndex: 8,
    boxSizing: 'border-box',
    width: CARD,
    // clear of what is fixed to the foot of the page
    scrollMarginBlockEnd: 92,
    paddingBlock: '14px 12px',
    paddingInline: 16,
    borderRadius: 13,
    backgroundColor: tokens.surfaceElevated,
    boxShadow: tokens.elevation3,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
  },
  under: { insetBlockStart: 44 },
  above: { insetBlockEnd: 'calc(100% - 4px)' },
  cardName: { fontSize: 14, color: tokens.foreground },
  cardKeys: { display: 'flex', gap: 8, marginBlockStart: 10 },
  cardKey: { flexGrow: 1, flexShrink: 1, flexBasis: '0%', height: 40 },
})

const pc = (share: number) => `${share.toFixed(3)}%`

/** the times of a stage, for whoever points at it */
function Told({ stage }: { stage: Stage }) {
  const { span, long } = useStageTimes()
  const lasts = long(stage)
  return (
    <span {...stylex.props(styles.tip)}>
      <span {...stylex.props(styles.tipName)}>
        {stage.name}
        <span {...stylex.props(styles.tipAside)}>{STANDING_WORDS[stage.standing]()}</span>
      </span>
      <span {...stylex.props(styles.tip)}>{span(stage)}</span>
      {lasts !== null && <span {...stylex.props(styles.tip, styles.tipAside)}>{lasts}</span>}
    </span>
  )
}

const intoSight = (card: HTMLElement | null) =>
  card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })

export function ChartRow({
  stage,
  drawn,
  chart,
  width,
  now,
  touched,
  least,
  held,
  dragging,
  low,
  onTouch,
  onOpen,
  onTime,
  onHold,
  onDrop,
  flag,
  children,
}: {
  stage: Stage
  drawn: Drawn
  chart: ChartView
  width: number
  now: number
  /** a finger has asked about it: what it is stands beside it */
  touched: boolean
  /** it can be taken by its edge and moved, not before this; null where it cannot */
  least: number | null
  held: boolean
  /** its edge, or the edge of another one, is being moved */
  dragging: boolean
  /** it is one of the last, and what is told of it opens over it */
  low: boolean
  onTouch: (touched: boolean) => void
  onOpen: () => void
  /** its time can be set */
  onTime: (() => void) | null
  onHold: (at: number | null) => void
  onDrop: (at: number) => void
  /** what is said of the edge while it is moved */
  flag: string
  /** what else runs as long as it does, under its bar */
  children: (bar: Bar | null) => ReactNode
}) {
  const { long } = useStageTimes()
  const { view, whole } = chart
  const grip = useRef<{ readonly x: number; readonly from: number; readonly per: number } | null>(
    null,
  )
  // while an edge is moved the length is the one it would come to
  const lasts =
    dragging && drawn.at !== null && drawn.until !== null
      ? spanWord(drawn.until - drawn.at)
      : long(stage)
  const place = placeOf(drawn, view, whole, width, lasts)
  if (place === null) return null
  if (place.kind === 'away') {
    const before = place.side === 'before'
    const middle = (drawn.at! + (drawn.until ?? whole.to)) / 2
    const span = (drawn.until ?? whole.to) - drawn.at!
    // as close as one was looking, unless it is longer than that
    const wide = span > spanOf(view) * 0.7 ? span * 1.3 : spanOf(view)
    return (
      <>
        <Away
          stage={stage}
          before={before}
          onShow={() => chart.look({ from: middle - wide / 2, to: middle + wide / 2 })}
        />
        {/* its line stays as tall as it is while the stage is in sight */}
        {children(null)}
      </>
    )
  }
  const { bar } = place
  const cut = { from: bar.from < 0, to: bar.to > 100 }
  const thin = ((bar.seenTo - bar.seenFrom) / 100) * width < 18 ? 4 : 8
  const gone =
    stage.standing === 'now'
      ? Math.max(0, Math.min(1, (spotIn(view, now) - bar.seenFrom) / (bar.seenTo - bar.seenFrom)))
      : null
  // the line that says now does not run through the words: they stand behind it
  // where there is room for them there
  const wide = ((bar.seenTo - bar.seenFrom) / 100) * width
  const needle = gone === null || bar.says === null ? null : gone * wide
  const past =
    needle !== null &&
    needle > 4 &&
    needle < roomFor(bar.says!.words) &&
    wide - needle > roomFor(bar.says!.words)
      ? needle
      : null
  // a finger has nothing to hover with: its first touch asks what the stage is
  const onPress = (mouse: boolean) => (mouse || touched ? onOpen() : onTouch(true))
  const onEdge = (event: PointerEvent<HTMLElement>) => {
    event.stopPropagation()
    if (event.type === 'pointerdown') {
      event.preventDefault()
      grip.current = { x: event.clientX, from: drawn.at!, per: chart.perPixel() }
      event.currentTarget.setPointerCapture(event.pointerId)
      return
    }
    const taken = grip.current
    if (taken === null) return
    const at = restingAt(taken.from, (event.clientX - taken.x) * taken.per, taken.per, least!)
    if (event.type === 'pointermove') {
      if (at !== drawn.at || held) onHold(at)
      return
    }
    grip.current = null
    if (event.type === 'pointerup' && at !== taken.from) {
      onDrop(at)
      return
    }
    onHold(null)
    // let go of where it was taken, it was pressed and not moved
    if (event.type === 'pointerup' && Math.abs(event.clientX - taken.x) < 4) {
      onPress(event.pointerType === 'mouse')
    }
  }
  const seat = styles.at(pc(bar.seenFrom), pc(bar.seenTo - bar.seenFrom))
  return (
    <>
      {wide < PRESS && (
        <span
          aria-hidden
          onClick={() => onPress(chart.hand.current === 'mouse')}
          {...stylex.props(styles.press, styles.left(pc((bar.seenFrom + bar.seenTo) / 2)))}
        />
      )}
      <Tooltip {...(touched ? { open: false } : {})}>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={m.stages_barLabel({
              name: stage.name,
              standing: STANDING_WORDS[stage.standing](),
            })}
            data-stage-bar={stage.id}
            onClick={() => onPress(chart.hand.current === 'mouse')}
            {...stylex.props(
              styles.bar,
              styles.focus,
              stage.standing !== 'undated' && styles[stage.standing],
              styles.round(cut.from ? 0 : thin, cut.to || bar.open ? 0 : thin),
              seat,
            )}
          >
            {gone !== null && (
              <span aria-hidden {...stylex.props(styles.gone, styles.wide(pc(gone * 100)))} />
            )}
            {bar.says?.where === 'inside' && (
              <span {...stylex.props(styles.says, past !== null && styles.behind(past))}>
                {bar.says.words}
              </span>
            )}
            {bar.open && bar.to < 100.1 && <span aria-hidden {...stylex.props(styles.fade)} />}
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" multiline>
          <Told stage={stage} />
        </TooltipContent>
      </Tooltip>
      {bar.says !== null && bar.says.where !== 'inside' && (
        <span
          {...stylex.props(
            styles.beside,
            bar.says.where === 'after'
              ? styles.left(`calc(max(${pc(bar.seenTo)}, ${pc(bar.seenFrom)} + 6px) + 9px)`)
              : styles.right(`calc(${pc(100 - bar.seenFrom)} + 9px)`),
          )}
        >
          {bar.says.words}
        </span>
      )}
      {children(bar)}
      {least !== null && !cut.from && (
        <span
          aria-hidden
          data-stage-edge={stage.id}
          title={m.stages_dragStart({ name: stage.name })}
          onPointerDown={onEdge}
          onPointerMove={onEdge}
          onPointerUp={onEdge}
          onPointerCancel={onEdge}
          onDoubleClick={(event) => event.stopPropagation()}
          {...stylex.props(styles.hold, touched && styles.holdWide, styles.left(pc(bar.seenFrom)))}
        >
          <span {...stylex.props(styles.nub)} />
        </span>
      )}
      {held && (
        <span
          {...stylex.props(
            styles.flag,
            styles.left(pc(bar.seenFrom)),
            // it stays within the chart
            styles.back(bar.seenFrom < 10 ? '0' : bar.seenFrom > 88 ? '-100%' : '-50%'),
          )}
        >
          {flag}
        </span>
      )}
      {touched && (
        <div
          ref={intoSight}
          role="group"
          aria-label={stage.name}
          onPointerDown={(event) => event.stopPropagation()}
          {...stylex.props(
            styles.card,
            low ? styles.above : styles.under,
            styles.left(`max(0px, min(${pc(bar.seenFrom)}, 100% - ${String(CARD)}px))`),
          )}
        >
          <div {...stylex.props(styles.cardName)}>
            <Told stage={stage} />
          </div>
          <div {...stylex.props(styles.cardKeys)}>
            <Button
              variant="outline"
              onClick={onOpen}
              className={stylex.props(styles.cardKey).className}
            >
              {m.stages_look()}
            </Button>
            {onTime !== null && (
              <Button
                variant="outline"
                onClick={onTime}
                className={stylex.props(styles.cardKey).className}
              >
                {m.stages_changeTime()}
              </Button>
            )}
          </div>
        </div>
      )}
    </>
  )
}

/** a stage that is not in what is looked at: where it is, and the way there */
function Away({ stage, before, onShow }: { stage: Stage; before: boolean; onShow: () => void }) {
  const { day, dayUntil } = useStageTimes()
  const Glyph = before ? ChevronLeftIcon : ChevronRightIcon
  return (
    <Button
      variant="ghost"
      aria-label={m.stages_showStage({ name: stage.name })}
      onClick={onShow}
      className={stylex.props(styles.away, before ? styles.atStart : styles.atEnd).className}
    >
      <Glyph aria-hidden {...stylex.props(styles.glyph)} />
      {stage.until === null
        ? m.stages_from({ at: day(stage.at!) })
        : m.stages_fromTo({ from: day(stage.at!), to: dayUntil(stage.until) })}
    </Button>
  )
}
