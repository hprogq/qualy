// oxlint-disable-next-line typescript/triple-slash-reference -- Ambient CSS declarations must follow workspace source consumers without a runtime import.
/// <reference path="../styles/assets.d.ts" />
'use client'

import '@mantine/dates/styles.layer.css'

import * as stylex from '@stylexjs/stylex'
import { DatePicker } from '@mantine/dates'

import { FIRST_DAY_OF_WEEK } from '../lib/calendar.ts'
import { dateWordsIn } from '../lib/date-format.ts'
import { breakpoints } from '../theme/breakpoints.stylex.ts'
import { tokens } from '../theme/tokens.stylex.ts'

// A month laid open to choose a day in, with a stripe under each day for what
// it falls in: a stage, a term, somebody's turn. The stripes run on from day
// to day, so where one stops and the next begins is seen before any date is
// read.
//
// The day is a calendar date, as in the pickers beside this one: no instant,
// no zone.

const styles = stylex.create({
  // the widget sizes its cells by a variable of its own; on a phone they share
  // the width there is, and are as large as a finger wants them
  root: { width: { default: 'fit-content', [breakpoints.phone]: '100%' }, '--day-size': '38px' },
  across: { width: { default: null, [breakpoints.phone]: '100%' } },
  header: { maxWidth: 'none', marginBlockEnd: 4, gap: 0 },
  level: {
    order: -1,
    height: 32,
    flexGrow: 1,
    justifyContent: 'flex-start',
    paddingInline: 4,
    marginInlineStart: -4,
    borderRadius: 8,
    fontSize: 14,
    fontWeight: 600,
  },
  turn: { width: 32, height: 32, borderRadius: 8 },
  weekday: {
    width: { default: null, [breakpoints.phone]: 'auto' },
    height: 26,
    paddingBlock: 0,
    fontSize: 12.5,
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  day: {
    position: 'relative',
    isolation: 'isolate',
    display: 'block',
    width: { default: 38, [breakpoints.phone]: '100%' },
    height: { default: 42, [breakpoints.phone]: 48 },
    borderWidth: 0,
    borderRadius: 0,
    backgroundColor: 'transparent',
    fontSize: { default: 14, [breakpoints.phone]: 15.5 },
    fontVariantNumeric: 'tabular-nums',
    opacity: 1,
    color: {
      default: tokens.foreground,
      '[data-disabled]': `color-mix(in oklab, ${tokens.mutedForeground} 66%, transparent)`,
      '[data-selected]': tokens.primaryForeground,
    },
    fontWeight: { default: 400, '[data-selected]': 600, '[data-today]': 600 },
    '::before': {
      content: '',
      position: 'absolute',
      zIndex: -1,
      insetBlockStart: 0,
      insetInlineStart: { default: 3, [breakpoints.phone]: 'calc(50% - 18px)' },
      width: { default: 32, [breakpoints.phone]: 36 },
      height: { default: 32, [breakpoints.phone]: 36 },
      borderRadius: 18,
      backgroundColor: {
        default: 'transparent',
        ':not([data-disabled]):not([data-selected]):hover': tokens.hoverSurface,
        '[data-selected]': tokens.primary,
      },
      boxShadow: {
        default: 'none',
        '[data-today]:not([data-selected])': `inset 0 0 0 1.5px color-mix(in oklab, ${tokens.foreground} 40%, transparent)`,
      },
    },
  },
  number: {
    display: 'block',
    height: { default: 32, [breakpoints.phone]: 36 },
    lineHeight: { default: '32px', [breakpoints.phone]: '36px' },
    textAlign: 'center',
  },
  seat: { display: 'block', height: 6, paddingBlockStart: 2 },
  starts: { paddingInlineStart: 4 },
  ends: { paddingInlineEnd: 4 },
  stripe: { display: 'block', height: 4 },
  // round where it ends, and whole from day to day
  stripeStarts: { borderStartStartRadius: 2, borderEndStartRadius: 2 },
  stripeEnds: { borderStartEndRadius: 2, borderEndEndRadius: 2 },
  current: { backgroundColor: `color-mix(in oklab, ${tokens.success} 60%, ${tokens.surface})` },
  marked: { backgroundColor: tokens.warning },
  one: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 32%, transparent)` },
  other: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 17%, transparent)` },
})

/** one of the stretches the days fall in: the one now, the one being asked about, or the others by turns */
export type StripeTone = 'current' | 'marked' | 'one' | 'other'

export interface DayStripe {
  readonly tone: StripeTone
  /** the stretch, for whoever is read to */
  readonly name: string
  /** it begins on this day, or ends with it: the stripe stops short there */
  readonly starts: boolean
  readonly ends: boolean
}

const LOOK = {
  calendarHeader: stylex.props(styles.header).className ?? '',
  calendarHeaderLevel: stylex.props(styles.level).className ?? '',
  calendarHeaderControl: stylex.props(styles.turn).className ?? '',
  weekday: stylex.props(styles.weekday).className ?? '',
  day: stylex.props(styles.day).className ?? '',
  month: stylex.props(styles.across).className ?? '',
}

export function DayCalendar({
  value,
  onChange,
  month,
  onMonth,
  min,
  stripeOf,
  localeTag,
  previousLabel,
  nextLabel,
  monthLabel,
  yearLabel,
}: {
  /** a calendar date as YYYY-MM-DD, or null while none is chosen */
  value: string | null
  onChange: (next: string) => void
  /** the month that is open, by any day of it */
  month: string
  onMonth: (day: string) => void
  /** the first day on offer */
  min?: string | undefined
  stripeOf?: ((day: string) => DayStripe | null) | undefined
  localeTag?: string | undefined
  previousLabel: string
  nextLabel: string
  monthLabel: string
  yearLabel: string
}) {
  const words = dateWordsIn(localeTag)
  return (
    <DatePicker
      data-slot="day-calendar"
      value={value}
      onChange={(next) => {
        if (typeof next === 'string' && next !== '') onChange(next)
      }}
      date={month}
      onDateChange={onMonth}
      {...(min === undefined ? {} : { minDate: min })}
      firstDayOfWeek={FIRST_DAY_OF_WEEK}
      highlightToday
      hideOutsideDates
      withCellSpacing={false}
      classNames={LOOK}
      className={stylex.props(styles.root).className}
      {...words}
      getDayAriaLabel={(day) => {
        const stripe = stripeOf?.(day)
        const said = words.getDayAriaLabel(day)
        return stripe == null ? said : `${said}, ${stripe.name}`
      }}
      renderDay={(day) => {
        const stripe = stripeOf?.(day)
        return (
          <>
            <span {...stylex.props(styles.number)}>{Number(day.slice(8, 10))}</span>
            <span
              aria-hidden
              {...stylex.props(
                styles.seat,
                stripe?.starts === true && styles.starts,
                stripe?.ends === true && styles.ends,
              )}
            >
              {stripe != null && (
                <span
                  data-stripe={stripe.tone}
                  {...stylex.props(
                    styles.stripe,
                    stripe.starts && styles.stripeStarts,
                    stripe.ends && styles.stripeEnds,
                    styles[stripe.tone],
                  )}
                />
              )}
            </span>
          </>
        )
      }}
      ariaLabels={{
        previousMonth: previousLabel,
        nextMonth: nextLabel,
        previousYear: previousLabel,
        nextYear: nextLabel,
        previousDecade: previousLabel,
        nextDecade: nextLabel,
        monthLevelControl: monthLabel,
        yearLevelControl: yearLabel,
      }}
    />
  )
}
