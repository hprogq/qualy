import { useMemo, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { OutlineColumns, useStands, Words } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useArrival } from '@qualy/ui/use-arrival'
import { useWhen } from '@qualy/web-runtime/when'
import * as m from '#messages'

// How many of something there were on each day, as columns of small pieces: the
// ones that went wrong stand on top in another colour. A stretch of days is
// chosen by dragging over it.
//
// It is a picture and a shortcut. Whoever cannot see it, or has no pointer,
// has the same in the figures over it and in the field the days are chosen in.

const styles = stylex.create({
  chart: { position: 'relative', touchAction: 'pan-y', userSelect: 'none', cursor: 'crosshair' },
  looked: { cursor: 'default' },
  days: { display: 'flex', alignItems: 'flex-end', gap: 2 },
  tall: (height: number) => ({ height }),
  day: {
    display: 'flex',
    minWidth: 0,
    height: '100%',
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    flexDirection: 'column-reverse',
    gap: 1.5,
  },
  // the others step back once some of them are chosen
  out: { opacity: 0.32 },
  piece: {
    flexShrink: 0,
    borderRadius: 1.5,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 40%, ${tokens.surface})`,
  },
  none: {
    height: 2,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 9%, ${tokens.surface})`,
  },
  under: { backgroundColor: tokens.foreground },
  failed: { backgroundColor: tokens.warning },
  axis: {
    position: 'relative',
    height: 18,
    marginBlockStart: 6,
    fontSize: 12,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  mark: { position: 'absolute', insetBlockStart: 0, whiteSpace: 'nowrap' },
  from: (share: string) => ({ insetInlineStart: share }),
  last: { insetInlineEnd: 0 },
  // half as many of them have room in the hand
  between: { display: { default: 'inline', [breakpoints.phone]: 'none' } },
  says: {
    position: 'absolute',
    zIndex: 2,
    insetBlockEnd: 'calc(100% - 4px)',
    paddingBlock: 5,
    paddingInline: 10,
    borderRadius: 8,
    fontSize: 12,
    lineHeight: '17px',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    pointerEvents: 'none',
    transform: 'translateX(-50%)',
    color: tokens.primaryForeground,
    backgroundColor: tokens.primary,
  },
})

/** some of the days, both ends included, by where they stand */
export type DayRange = readonly [from: number, to: number]

export interface OnDay {
  readonly many: number
  readonly failed: number
}

const GAP = 1.5
/** a day in the middle of a stretch is named so many days after the one named before it */
const EVERY = 15

export function DayBars({
  days,
  starts,
  height = 58,
  says,
  range = null,
  today = false,
  onRange,
}: {
  days: readonly OnDay[]
  /** when each of them begins */
  starts: readonly number[]
  height?: number
  /** how many there were on a day, in the words of whatever they are */
  says: (day: OnDay) => string
  range?: DayRange | null
  /** the last of them, which is not over yet, is told apart */
  today?: boolean
  /** without it no days can be chosen, and the picture is only looked at */
  onRange?: (range: DayRange | null) => void
}) {
  const { day: dayWord } = useWhen()
  const arrival = useArrival()
  const box = useRef<HTMLDivElement | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const [drawn, setDrawn] = useState<{ readonly from: number; readonly to: number } | null>(null)
  const shown: DayRange | null =
    drawn === null ? range : [Math.min(drawn.from, drawn.to), Math.max(drawn.from, drawn.to)]
  const { rows, each, tall } = useMemo(() => {
    const most = Math.max(1, ...days.map(({ many }) => many))
    const rows = Math.min(14, Math.max(5, Math.floor(height / 6)))
    return { rows, each: Math.max(1, most / rows), tall: (height - (rows - 1) * GAP) / rows }
  }, [days, height])
  const at = (x: number): number => {
    const { left, width } = box.current!.getBoundingClientRect()
    return Math.min(days.length - 1, Math.max(0, Math.floor(((x - left) / width) * days.length)))
  }
  const share = (day: number) => `${String((day / days.length) * 100)}%`
  // the last of them is today, and is called that
  const named = Array.from(
    { length: Math.ceil(days.length / EVERY) },
    (_, index) => index * EVERY,
  ).filter((day) => days.length - day > days.length * 0.12)
  return (
    <div
      aria-hidden
      data-testid="day-bars"
      {...stylex.props(styles.chart, arrival, onRange === undefined && styles.looked)}
    >
      {over !== null && days[over] !== undefined && (
        <span
          {...stylex.props(
            styles.says,
            styles.from(`clamp(70px, ${share(over + 0.5)}, calc(100% - 70px))`),
          )}
        >
          {m.onDay({ day: dayWord(starts[over]!), said: says(days[over]) })}
        </span>
      )}
      <div
        ref={box}
        onPointerMove={(event) => {
          const day = at(event.clientX)
          setOver(day)
          if (drawn !== null) setDrawn({ from: drawn.from, to: day })
        }}
        onPointerLeave={() => setOver(null)}
        onPointerDown={(event) => {
          if (event.button !== 0 || onRange === undefined) return
          event.currentTarget.setPointerCapture(event.pointerId)
          const day = at(event.clientX)
          setDrawn({ from: day, to: day })
        }}
        onPointerUp={() => {
          if (shown !== null && drawn !== null) {
            // a press on the one day that is chosen lets go of it
            const same = range !== null && range[0] === shown[0] && range[1] === shown[1]
            onRange?.(same ? null : shown)
          }
          setDrawn(null)
        }}
        onPointerCancel={() => setDrawn(null)}
        {...stylex.props(styles.days, styles.tall(height))}
      >
        {days.map(({ many, failed }, day) => {
          const pieces = Math.min(rows, Math.ceil(many / each))
          const wrong = failed === 0 ? 0 : Math.max(1, Math.round(failed / each))
          return (
            <span
              key={day}
              {...stylex.props(
                styles.day,
                shown !== null && (day < shown[0] || day > shown[1]) && styles.out,
              )}
            >
              {many === 0 ? (
                <span {...stylex.props(styles.piece, styles.none)} />
              ) : (
                Array.from({ length: pieces }, (_, piece) => (
                  <span
                    key={piece}
                    {...stylex.props(
                      styles.piece,
                      styles.tall(tall),
                      (over === day || (today && day === days.length - 1)) && styles.under,
                      piece >= pieces - wrong && styles.failed,
                    )}
                  />
                ))
              )}
            </span>
          )
        })}
      </div>
      <div {...stylex.props(styles.axis)}>
        {named.map((day, index) => (
          <span
            key={day}
            {...stylex.props(
              styles.mark,
              styles.from(share(day)),
              index % 2 === 1 && styles.between,
            )}
          >
            {dayWord(starts[day]!)}
          </span>
        ))}
        <span {...stylex.props(styles.mark, styles.last)}>{m.today()}</span>
      </div>
    </div>
  )
}

/** the same before anybody knows how many there were: as tall, with room for its days under it */
export function DayBarsWait({ days = 30, height = 58 }: { days?: number; height?: number }) {
  useStands()
  return (
    <div aria-hidden>
      <OutlineColumns height={height} columns={days} />
      <Words w={52} h={9} xstyle={styles.axis} />
    </div>
  )
}
