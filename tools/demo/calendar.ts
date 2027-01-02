import type { Term } from './rules.ts'

// When everything in the demonstration happens, counted back from the day it
// is made.
//
// The story is six semesters of one cohort and a selection, and it is always
// the present one: whoever makes the data in May gets a round that has been
// running since the end of April, deadlines that fall next week, and five
// semesters behind it with the names they really had. Nothing else in
// tools/demo says a year.
//
// The semesters keep the keys the rules were written under (`23-24-1` is the
// first of the six, whenever it was); what they are called is said here.

const DAY = 86_400_000
const CHINA = 8 * 3_600_000

/** the moment the story is told from: one for a seeding run, its parts and its checks */
export const NOW_VARIABLE = 'QUALY_DEMO_NOW'

/** the day of a moment in Beijing, as it is written in a date field */
export const dayOf = (at: Date | number) => new Date(Number(at) + CHINA).toISOString().slice(0, 10)
const midnight = (day: string) => Date.parse(`${day}T00:00:00+08:00`)
export const daysFrom = (day: string, days: number) => dayOf(midnight(day) + days * DAY)

/** the first Monday on or after a day: rounds are opened at the start of a week */
const mondayFrom = (day: string) => {
  const weekday = new Date(midnight(day) + CHINA).getUTCDay()
  return daysFrom(day, (8 - weekday) % 7)
}

/** half a year of teaching: the first half of an academic year or the second */
interface Semester {
  /** the calendar year its academic year begins in */
  readonly year: number
  readonly half: 1 | 2
}
const semesterOf = (day: string): Semester => {
  const [year, month] = day.split('-').map(Number) as [number, number]
  if (month >= 9) return { year, half: 1 }
  return month >= 3 ? { year: year - 1, half: 2 } : { year: year - 1, half: 1 }
}
const back = ({ year, half }: Semester, semesters: number): Semester => {
  const at = year * 2 + (half - 1) - semesters
  return { year: Math.floor(at / 2), half: ((at % 2) + 1) as 1 | 2 }
}
const startOf = ({ year, half }: Semester) => (half === 1 ? `${year}-09-01` : `${year + 1}-03-01`)

const KEYS = ['23-24-1', '23-24-2', '24-25-1', '24-25-2', '25-26-1', '25-26-2'] as const

/** how long a round that is still running has been open */
const RUNNING_FOR = 11
/** a semester has gone on for this long before anybody is assessed for it */
const WORTH_ASSESSING = 75

export interface SemesterPlan {
  /** 2025-2026-2 */
  readonly code: string
  /** 2026年春季学期 */
  readonly season: string
  /** 2025-2026学年第二学期 */
  readonly spoken: string
  /** the days its material may be of, both counted */
  readonly material: { readonly start: string; readonly end: string }
  /** the day filing opens */
  readonly opens: string
  /** whether it is a spring semester, whose round is opened in autumn when it is over */
  readonly spring: boolean
}

export const calendarOf = (now: Date) => {
  const today = dayOf(now)
  // a semester that has only just begun has nothing in it yet
  const last = semesterOf(daysFrom(today, -WORTH_ASSESSING))
  const planOf = (index: number): SemesterPlan => {
    const semester = back(last, KEYS.length - 1 - index)
    const { year, half } = semester
    const start = startOf(semester)
    const end = startOf(back(semester, -1))
    const running = index === KEYS.length - 1
    const opens = running ? daysFrom(today, -RUNNING_FOR) : mondayFrom(end)
    return {
      code: `${year}-${year + 1}-${half}`,
      season: half === 1 ? `${year}年秋季学期` : `${year + 1}年春季学期`,
      spoken: `${year}-${year + 1}学年第${half === 1 ? '一' : '二'}学期`,
      material: { start, end: end < opens ? end : daysFrom(opens, -1) },
      opens,
      spring: half === 2,
    }
  }
  const semesters = new Map<Term, SemesterPlan>(KEYS.map((key, index) => [key, planOf(index)]))
  // six semesters that end with a spring are a cohort's first three years;
  // ending with an autumn they are the six before its last spring
  const cohort = last.half === 2 ? last.year - 2 : last.year - 3
  const of = (term: Term) => semesters.get(term)!
  return {
    now,
    today,
    of,
    first: of(KEYS[0]),
    last: of(KEYS[KEYS.length - 1]!),
    /** the year the cohort came in, and the one it leaves in */
    cohort,
    leaves: cohort + 4,
    /** a year of the story as it was first written, told of the cohort that came in 2023 */
    year: (written: number) => written - 2023 + cohort,
  }
}
export type Calendar = ReturnType<typeof calendarOf>

const said = process.env[NOW_VARIABLE]
const now = said === undefined || said === '' ? new Date() : new Date(said)
if (Number.isNaN(now.getTime())) throw new Error(`${NOW_VARIABLE} must be a moment, as ISO 8601`)
if (now.getTime() > Date.now() + 60_000) {
  throw new Error(`${NOW_VARIABLE} is still to come; the product would be shown its own future`)
}

/** the calendar of this run */
export const CALENDAR = calendarOf(now)

/** the year a cohort came in, by the year it is known by in the story */
export const cohortYear = (written: number | string) => CALENDAR.year(Number(written))

const DIGITS = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九']
const spelled = (n: number) =>
  n <= 10
    ? n === 10
      ? '十'
      : DIGITS[n]!
    : `${n >= 20 ? DIGITS[Math.floor(n / 10)] : ''}十${n % 10 === 0 ? '' : DIGITS[n % 10]}`

/** a day as a certificate is dated: 二〇二六年五月, with its day where asked */
export const inCharacters = (day: string, withDay = false) => {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number]
  const written = `${[...String(year)].map((digit) => DIGITS[Number(digit)]).join('')}年${spelled(month)}月`
  return withDay ? `${written}${spelled(date)}日` : written
}
/** 2026 年 5 月, as it is typed */
export const typedMonth = (day: string) => {
  const [year, month] = day.split('-').map(Number) as [number, number]
  return `${year} 年 ${month} 月`
}

/** the contest whose certificate the third round was shown was held in the semester before it */
export const HELD_LAST_SEMESTER = daysFrom(CALENDAR.of('23-24-2').material.start, 75)

/** the day at the library that the running round's claims of service are about */
export const SERVED_ON = daysFrom(CALENDAR.last.material.start, 45)
