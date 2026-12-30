import { isDateString } from '@qualy/value-schema'
import type { Note } from '../finding.ts'
import type { TimeAnswer } from './answers.ts'
import { datesOf } from './compare.ts'

// How long something lasted, held against how long it had to.
//
// A model reads the days off the material and the length off the rule, and is
// asked for no sum. Asked for one, two of them called four months and five
// days less than four months in 19 answers of 24.
//
// A day that is written only as far as its month may be any of that month,
// and a month may have 28 days or 31. Where that makes a difference nothing
// is said for sure.

const DAY = 86_400_000

export interface Length {
  readonly count: number
  readonly unit: 'year' | 'month' | 'week' | 'day'
}

const UNITS = {
  年: 'year',
  个月: 'month',
  月: 'month',
  周: 'week',
  星期: 'week',
  天: 'day',
  日: 'day',
} as const

/** a length as a rule asks for it: 4个月, 1年6个月; null for what is none, as so many hours are */
export const lengthOf = (said: string | null | undefined): Length | null => {
  const parts = [
    ...(said ?? '').normalize('NFKC').matchAll(/(\d{1,4})\s*(年|个月|月|周|星期|天|日)/gu),
  ].map(([, count, unit]) => ({ count: Number(count), unit: UNITS[unit as keyof typeof UNITS] }))
  const [first] = parts
  if (first === undefined || parts.some(({ count }) => count === 0)) return null
  if (parts.length === 1) return first
  // the longer of its units is told in the shorter: a month is no number of days
  const [long, short, each] =
    first.unit === 'year' ? (['year', 'month', 12] as const) : (['week', 'day', 7] as const)
  return parts.every(({ unit }) => unit === long || unit === short)
    ? {
        count: parts.reduce((sum, { count, unit }) => sum + count * (unit === long ? each : 1), 0),
        unit: short,
      }
    : null
}

/** from one day to another: the first of it, and the first that is no longer part of it */
type Stretch = readonly [first: number, end: number]

const numbered = (day: string): number | null =>
  isDateString(day) ? Date.parse(`${day}T00:00:00Z`) / DAY : null

const lastOfMonth = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0))

/** the first and the last day a date may mean, as far as it is written */
const mayBe = (said: string): readonly [number, number] | null => {
  const [year, month] = said.split('-').map(Number) as [number, number | undefined]
  const from = numbered(`${said}-01-01`.slice(0, 10))
  const until =
    said.length === 10
      ? from
      : numbered(
          lastOfMonth(year, (month ?? 12) - 1)
            .toISOString()
            .slice(0, 10),
        )
  return from === null || until === null ? null : [from, until]
}

/** the day so many months after another, and the last of its month where that has no such day */
const monthsAfter = (day: number, months: number): number => {
  const from = new Date(day * DAY)
  const month = from.getUTCMonth() + months
  const last = lastOfMonth(from.getUTCFullYear(), month).getUTCDate()
  return Date.UTC(from.getUTCFullYear(), month, Math.min(from.getUTCDate(), last)) / DAY
}

/** what lies over one another or side by side is one, and was not there twice */
const together = (stretches: readonly Stretch[]): readonly Stretch[] =>
  stretches
    .filter(([first, end]) => end > first)
    .toSorted(([a], [b]) => a - b)
    .reduce<readonly Stretch[]>((sum, [first, end]) => {
      const last = sum.at(-1)
      return last !== undefined && first <= last[1]
        ? [...sum.slice(0, -1), [last[0], Math.max(last[1], end)]]
        : [...sum, [first, end]]
    }, [])

/** the whole months in a stretch, and the days that are left of it */
const monthsIn = ([first, end]: Stretch): { readonly months: number; readonly days: number } => {
  let months = 0
  while (monthsAfter(first, months + 1) <= end) months += 1
  return { months, days: end - monthsAfter(first, months) }
}

/** by how many days they are longer than so long, a month made of what is left of several being so many of them */
const longerBy = (
  stretches: readonly Stretch[],
  { count, unit }: Length,
  month: number,
): number => {
  const days = stretches.reduce((sum, [first, end]) => sum + end - first, 0)
  if (unit === 'day' || unit === 'week') return days - count * (unit === 'week' ? 7 : 1)
  const months = count * (unit === 'year' ? 12 : 1)
  const [only, ...others] = stretches
  if (only !== undefined && others.length === 0) return only[1] - monthsAfter(only[0], months)
  const parts = stretches.map(monthsIn)
  return parts.reduce((sum, one) => sum + one.days + one.months * month, -months * month)
}

const [SHORT_MONTH, LONG_MONTH] = [28, 31]

type Lasted = Extract<Note, { readonly _tag: 'lasted' }>

/** a rule may ask for no less and for no more: what it is not kept in comes first */
const FIRST: readonly Lasted['says'][] = ['no', 'unclear', 'yes']

/** what comes of the days and the lengths of an answer; null where they are not enough to tell */
export const lastedAs = ({ spans, least, most }: TimeAnswer): Lasted | null => {
  const read = (spans ?? []).map((said) => {
    // one date by itself has no length
    const dates = said.includes('/') ? datesOf(said) : null
    const [begins, ends] = dates === null ? [null, null] : [mayBe(dates[0]), mayBe(dates[1])]
    return dates === null || begins === null || ends === null || ends[1] < begins[0]
      ? null
      : { from: dates[0], until: dates[1], begins, ends }
  })
  const known = read.filter((one) => one !== null)
  if (known.length === 0 || known.length < read.length) return null
  // both of its days are part of it
  const shortest = together(known.map(({ begins, ends }) => [begins[1], ends[0] + 1]))
  const longest = together(known.map(({ begins, ends }) => [begins[0], ends[1] + 1]))
  const found = (
    [
      ['least', lengthOf(least)],
      ['most', lengthOf(most)],
    ] as const
  ).flatMap(([limit, length]): Lasted[] => {
    if (length === null) return []
    const [surely, maybe] =
      limit === 'least'
        ? [longerBy(shortest, length, LONG_MONTH) >= 0, longerBy(longest, length, SHORT_MONTH) >= 0]
        : [longerBy(longest, length, SHORT_MONTH) <= 0, longerBy(shortest, length, LONG_MONTH) <= 0]
    return [
      {
        _tag: 'lasted',
        spans: known.map(({ from, until }) => ({ from, until })),
        limit,
        ...length,
        says: surely ? 'yes' : maybe ? 'unclear' : 'no',
      },
    ]
  })
  return found.toSorted((a, b) => FIRST.indexOf(a.says) - FIRST.indexOf(b.says))[0] ?? null
}
