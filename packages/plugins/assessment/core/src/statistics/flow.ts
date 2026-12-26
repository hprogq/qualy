import { FLOW_KINDS, type FlowKind, type FlowStep, SLOT } from './reviews-db.ts'

// How far a round's reviews have got, as a row of columns: how many claims
// stood where at the end of each, and how many are likely to at the pace of
// the last three days.

export type Standing = Readonly<Record<FlowKind, number>>

export interface FlowColumn extends Standing {
  /** the end of what it tells */
  readonly at: number
}

export interface Flow {
  /** where the first column begins, and how much time each of them is */
  readonly from: number
  readonly width: number
  /** until now, or until the round had nothing left to tell */
  readonly columns: readonly FlowColumn[]
  /** and on from there, as far as what is still open is likely to take */
  readonly ahead: readonly FlowColumn[]
  readonly now: Standing
  /** how many were concluded in a day, over the last three */
  readonly pace: number
  /** when the last of the open ones is likely to be concluded; null where nothing says so */
  readonly clearedAt: number | null
  /** when the last one was, where none is open; null where some are */
  readonly concludedAt: number | null
}

const HOUR = 3_600_000
const DAY = 24 * HOUR
const WIDTHS = [
  SLOT,
  2 * SLOT,
  ...[1, 2, 3, 6, 12].map((hours) => hours * HOUR),
  ...[1, 2, 7, 14, 28, 56, 112, 364].map((days) => days * DAY),
]
/** how many columns there is room for */
const ROOM = 52
/** the time the pace is taken over */
const LATELY = 3 * DAY

/** how far a zone's clock is ahead of the universal one */
const aheadOf = (timezone: string, at: number): number => {
  const clock = new Intl.DateTimeFormat('sv-SE', {
    timeZone: timezone,
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(at)
  return Date.parse(`${clock.replace(' ', 'T')}Z`) - Math.floor(at / 1000) * 1000
}

const add = (sum: Record<FlowKind, number>, { kind, by }: FlowStep) => {
  sum[kind] += by
}
const nothing = (): Record<FlowKind, number> =>
  Object.fromEntries(FLOW_KINDS.map((kind) => [kind, 0])) as Record<FlowKind, number>
const isOpen = ({ reviewing, waiting }: Standing) => reviewing + waiting
const isDone = ({ passed, refused }: Standing) => passed + refused

/** null where nothing was ever handed in */
export const flowOf = (
  steps: readonly FlowStep[],
  { until, timezone }: { readonly until: number; readonly timezone: string },
): Flow | null => {
  const [first] = steps
  if (first === undefined) return null
  const from = first.slot * SLOT
  const now = nothing()
  for (const step of steps) add(now, step)

  let concludedAt: number | null = null
  const sum = nothing()
  const lately = nothing()
  for (const step of steps) {
    const before = isOpen(sum)
    add(sum, step)
    if (step.slot * SLOT < until - LATELY) add(lately, step)
    if (before > 0 && isOpen(sum) === 0) concludedAt = step.slot * SLOT
  }
  const over = isOpen(now) === 0
  // what has long been settled is told until a while after it was, and not
  // as one line that goes on for as long as the round is kept
  const settled = (steps.at(-1)!.slot + 1) * SLOT
  const end = over ? Math.min(until, settled + (settled - from) * 0.35 + DAY / 2) : until

  const pace = Math.max(
    0,
    (isDone(now) - isDone(lately)) / (Math.max(HOUR, Math.min(LATELY, until - from)) / DAY),
  )
  const clearedAt = over || pace === 0 ? null : until + (isOpen(now) / pace) * DAY

  // what is still to come is shown no further than what there was goes back:
  // a forecast that takes most of the page says more than anybody knows
  const further = clearedAt === null ? 0 : Math.min(clearedAt - end, Math.max(DAY, end - from))
  const shift = aheadOf(timezone, from)
  const beginFor = (width: number) => Math.floor((from + shift) / width) * width - shift
  const columnsFor = (width: number) => Math.max(1, Math.ceil((end - beginFor(width)) / width))
  const aheadFor = (width: number) => Math.ceil(further / width)
  const width = WIDTHS.find((one) => columnsFor(one) + aheadFor(one) <= ROOM) ?? WIDTHS.at(-1)!
  const begin = beginFor(width)
  const many = columnsFor(width)

  const columns: FlowColumn[] = []
  const running = nothing()
  let next = 0
  for (let column = 1; column <= many; column += 1) {
    const at = column === many ? end : begin + column * width
    while (next < steps.length && (column === many || steps[next]!.slot * SLOT < at)) {
      add(running, steps[next]!)
      next += 1
    }
    columns.push({ at, ...running })
  }

  return {
    from: begin,
    width,
    columns,
    ahead: Array.from({ length: aheadFor(width) }, (_, column): FlowColumn => {
      const at = begin + (many + column + 1) * width
      const more = Math.min(isOpen(now), (pace * (at - until)) / DAY)
      const done = Math.max(1, isDone(now))
      return {
        at,
        // as many of them passed as of those concluded so far
        passed: now.passed + (more * now.passed) / done,
        refused: now.refused + (more * now.refused) / done,
        reviewing: isOpen(now) - more,
        waiting: 0,
      }
    }),
    now,
    pace,
    clearedAt,
    concludedAt: over ? concludedAt : null,
  }
}
