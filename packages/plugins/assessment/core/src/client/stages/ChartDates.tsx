import { type PointerEvent, useMemo, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { formatDateTime, useLocale } from '@qualy/web-i18n'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { chartSizes } from './chart.stylex.ts'
import { datesOf, isRest, spanOf, spotIn, type Over } from './chart.ts'
import type { ChartView } from './use-chart-view.ts'
import { DAY } from './wall.ts'
import * as m from '#messages'

// The dates over the chart, in two lines, with where now is; and, once only a
// part of the round is looked at, where that part lies in all of it.

const styles = stylex.create({
  head: {
    // it stays over all the lines while they pass under it
    gridColumn: 1,
    gridRow: '1 / -1',
    alignSelf: 'start',
    position: 'sticky',
    zIndex: 7,
    insetBlockStart: 0,
    height: chartSizes.dates,
    backgroundColor: tokens.surface,
    boxShadow: `inset 0 -1px 0 0 ${tokens.divider}`,
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  over: {
    position: 'absolute',
    insetBlockStart: 6,
    padding: 0,
    paddingInlineStart: 1,
    color: 'inherit',
    whiteSpace: 'nowrap',
    cursor: { default: 'inherit', ':enabled': 'pointer' },
  },
  under: {
    position: 'absolute',
    insetBlockStart: 26,
    boxSizing: 'border-box',
    paddingInlineStart: 5,
    whiteSpace: 'nowrap',
  },
  centred: { paddingInlineStart: 0, textAlign: 'center' },
  rest: { color: `color-mix(in oklab, ${tokens.mutedForeground} 62%, transparent)` },
  at: (from: string, wide: string) => ({ left: from, width: wide }),
  now: {
    position: 'absolute',
    zIndex: 2,
    insetBlockStart: 25,
    paddingInline: 8,
    borderRadius: 6,
    pointerEvents: 'none',
    backgroundColor: tokens.primary,
    color: tokens.primaryForeground,
    fontSize: 12,
    whiteSpace: 'nowrap',
  },
  back: (by: string) => ({ transform: `translateX(${by})` }),
  needle: {
    position: 'absolute',
    insetBlock: '40px 0',
    width: 1.5,
    backgroundColor: tokens.foreground,
  },
  rail: { position: 'absolute', zIndex: 3, insetInline: 0, insetBlockEnd: 0, height: 12 },
  thumb: {
    position: 'absolute',
    insetBlock: 0,
    display: 'flex',
    minWidth: 26,
    alignItems: 'flex-end',
    touchAction: 'none',
    cursor: { default: 'grab', ':active': 'grabbing' },
  },
  bar: {
    flexGrow: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: {
      default: `color-mix(in oklab, ${tokens.foreground} 44%, transparent)`,
      ':hover': `color-mix(in oklab, ${tokens.foreground} 62%, transparent)`,
    },
  },
  // ---- under the dates, down through every line ----
  resting: {
    position: 'absolute',
    insetBlock: '24px 0',
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 3.5%, transparent)`,
    pointerEvents: 'none',
  },
  line: {
    position: 'absolute',
    insetBlock: '24px 0',
    width: 1,
    backgroundColor: tokens.divider,
    pointerEvents: 'none',
  },
})

const pc = (share: number) => `${share.toFixed(3)}%`

/** the days of rest and the months, as grounds and lines the stages stand on */
export function ChartGround({ chart, width }: { chart: ChartView; width: number }) {
  const { view } = chart
  const { rest, lines } = useMemo(() => datesOf(view, width), [view, width])
  return (
    <>
      {rest.map((at) => {
        // what lies past the edges is not drawn there
        const from = Math.max(0, spotIn(view, at))
        const to = Math.min(100, spotIn(view, at + 2 * DAY))
        return (
          <span
            key={at}
            aria-hidden
            {...stylex.props(styles.resting, styles.at(pc(from), pc(Math.max(0, to - from))))}
          />
        )
      })}
      {lines.map((at) => (
        <span
          key={at}
          aria-hidden
          {...stylex.props(styles.line, styles.at(pc(spotIn(view, at)), '1px'))}
        />
      ))}
    </>
  )
}

export function ChartDates({
  chart,
  width,
  now,
  nowSaid,
}: {
  chart: ChartView
  width: number
  now: number
  nowSaid: string
}) {
  const locale = useLocale()
  const { view, whole, near } = chart
  const { scale, over, under } = useMemo(() => datesOf(view, width), [view, width])
  // what the wall shows is kept as if it were read in Greenwich
  const say = (at: number, style: Parameters<typeof formatDateTime>[2]) =>
    formatDateTime(new Date(at), locale, style, 'UTC')
  const named = ({ at, full }: Over) => {
    switch (scale.over) {
      case 'year':
        return say(at, 'calendar-year')
      case 'day':
        return `${say(at, 'short-month-day')} ${say(at, 'weekday-short')}`
      default:
        return say(at, full ? 'calendar-month' : 'month-short')
    }
  }
  const dated = (at: number) => {
    switch (scale.under) {
      case 'hours':
        return say(at, 'clock')
      case 'month':
        return say(at, 'month-short')
      case 'year':
        return ''
      default:
        return String(new Date(at).getUTCDate())
    }
  }
  const spot = spotIn(view, now)
  const slide = useRef<{ readonly x: number; readonly from: number } | null>(null)
  const onThumb = (event: PointerEvent<HTMLElement>) => {
    event.stopPropagation()
    if (event.type === 'pointerdown') {
      event.preventDefault()
      slide.current = { x: event.clientX, from: view.from }
      event.currentTarget.setPointerCapture(event.pointerId)
    } else if (event.type === 'pointermove') {
      if (slide.current === null) return
      const room = event.currentTarget.parentElement!.getBoundingClientRect().width
      chart.move(slide.current.from + ((event.clientX - slide.current.x) / room) * spanOf(whole))
    } else slide.current = null
  }
  return (
    <div {...stylex.props(styles.head)}>
      {over.map((one) => (
        <button
          key={one.at}
          type="button"
          tabIndex={-1}
          // a month that fills the most of it already is as close as it gets
          disabled={scale.over !== 'month' || one.to - one.from >= spanOf(view) * 0.8}
          onClick={() => chart.look({ from: one.at - DAY / 2, to: one.at + 32 * DAY })}
          {...stylex.props(styles.over, styles.at(pc(spotIn(view, one.from)), 'auto'))}
        >
          {named(one)}
        </button>
      ))}
      {under.map((at) => {
        const day = scale.under === 'day'
        return (
          <span
            key={at}
            {...stylex.props(
              styles.under,
              day && styles.centred,
              day && isRest(at) && styles.rest,
              styles.at(pc(spotIn(view, at)), day ? pc((DAY / spanOf(view)) * 100) : 'auto'),
            )}
          >
            {dated(at)}
          </span>
        )
      })}
      {spot >= 0 && spot <= 100 && (
        <>
          <span aria-hidden {...stylex.props(styles.needle, styles.at(pc(spot), '1.5px'))} />
          <span
            data-testid="chart-now"
            {...stylex.props(
              styles.now,
              styles.at(pc(spot), 'auto'),
              styles.back(spot < 8 ? '0' : spot > 92 ? '-100%' : '-50%'),
            )}
          >
            {nowSaid}
          </span>
        </>
      )}
      {near && (
        <span {...stylex.props(styles.rail)}>
          <span
            role="scrollbar"
            aria-label={m.stages_chartSlide()}
            aria-controls="stages-chart"
            aria-orientation="horizontal"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(
              ((view.from - whole.from) / Math.max(1, spanOf(whole) - spanOf(view))) * 100,
            )}
            onPointerDown={onThumb}
            onPointerMove={onThumb}
            onPointerUp={onThumb}
            onPointerCancel={onThumb}
            {...stylex.props(
              styles.thumb,
              styles.at(
                pc(((view.from - whole.from) / spanOf(whole)) * 100),
                pc((spanOf(view) / spanOf(whole)) * 100),
              ),
            )}
          >
            <span {...stylex.props(styles.bar)} />
          </span>
        </span>
      )}
    </div>
  )
}
