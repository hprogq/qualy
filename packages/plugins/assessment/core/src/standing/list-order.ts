import { orderOf, type TableOrder } from '@qualy/table'
import type { TimelineEntry } from '../phase/engine/timeline.ts'

// Which round somebody goes into first, and what the table of them may be put
// in the order of.
//
// Those under way come before those between two stages, then the ones still
// being set up, then those that are over: that much holds in every order but
// that of a name or a number of people. Pure, and what the browser heads its
// columns by.

export const ROUND_SORTS = ['name', 'deadline', 'tasks', 'unread', 'people'] as const
export type RoundSort = (typeof ROUND_SORTS)[number]

/** whatever ends soonest first, until somebody asks for another */
export const USUAL_ORDER = { column: 'deadline', down: false } as const satisfies TableOrder

const KNOWN: ReadonlySet<string> = new Set(ROUND_SORTS)

/** the order an address asks for; anything it cannot mean is the usual one */
export const roundOrderOf = (text: string | undefined) =>
  orderOf(text, KNOWN, USUAL_ORDER) as { readonly column: RoundSort; readonly down: boolean }

/** what a place in the order is told from */
export interface Placed {
  readonly id: string
  readonly name: string
  readonly status: 'draft' | 'active' | 'archived'
  readonly createdAt: number
  readonly endedAt: number | null
  readonly participantCount: number
  readonly timeline: readonly TimelineEntry[]
  readonly tasks: number
  readonly unread: number
}

type Order<Row> = (one: Row, other: Row) => number

const at = (entry: TimelineEntry | undefined): number | null =>
  entry === undefined || entry.entry.kind === 'pending' ? null : entry.entry.at

const hereOf = ({ timeline }: Placed) => timeline.findIndex(({ status }) => status === 'current')

/** when the stage in hand ends; null while nobody has said, and where none is in hand */
export const dueOf = (round: Placed): number | null => {
  const here = hereOf(round)
  return here === -1 ? null : at(round.timeline[here + 1])
}

/** when the next stage begins, of a round with none in hand */
const beginsOf = ({ timeline }: Placed) => at(timeline.find(({ status }) => status === 'future'))

/** the four kinds, in the order they stand in */
const KIND = { underWay: 0, between: 1, draft: 2, over: 3 } as const

const kindOf = (round: Placed): number =>
  round.status === 'archived'
    ? KIND.over
    : round.status === 'draft'
      ? KIND.draft
      : hereOf(round) === -1
        ? KIND.between
        : KIND.underWay

/** the earlier first, and what has no moment after everything that has one */
const sooner = (one: number | null, other: number | null): number =>
  one === other ? 0 : one === null ? 1 : other === null ? -1 : one - other

const newest: Order<Placed> = (one, other) =>
  other.createdAt - one.createdAt || (one.id < other.id ? 1 : one.id > other.id ? -1 : 0)

const byDeadline =
  (down: boolean): Order<Placed> =>
  (one, other) => {
    const kind = kindOf(one)
    const apart = kind - kindOf(other)
    if (apart !== 0) return apart
    if (kind === KIND.underWay) {
      const [mine, theirs] = [dueOf(one), dueOf(other)]
      const which = down && mine !== null && theirs !== null ? theirs - mine : sooner(mine, theirs)
      return which || newest(one, other)
    }
    if (kind === KIND.between) return sooner(beginsOf(one), beginsOf(other)) || newest(one, other)
    return kind === KIND.draft
      ? newest(one, other)
      : // the last to end first; one nobody wrote down the end of is the oldest there is
        (other.endedAt ?? 0) - (one.endedAt ?? 0) || newest(one, other)
  }

const usual = byDeadline(false)

/**
 * The one to go into first: where something waits to be done, then where
 * there is something to read, and of those whichever ends soonest.
 */
export const byCall: Order<Placed> = (one, other) => {
  if (kindOf(one) !== KIND.underWay || kindOf(other) !== KIND.underWay) return usual(one, other)
  return (
    Number(other.tasks > 0) - Number(one.tasks > 0) ||
    Number(other.unread > 0) - Number(one.unread > 0) ||
    usual(one, other)
  )
}

// a year, a term and a class are read as numbers in a name
const names = new Intl.Collator('zh-Hans', { numeric: true })

export const inOrderOf = ({
  column,
  down,
}: {
  readonly column: RoundSort
  readonly down: boolean
}): Order<Placed> => {
  if (column === 'deadline') return byDeadline(down)
  const way = down ? -1 : 1
  const by: Order<Placed> =
    column === 'name'
      ? (one, other) => names.compare(one.name, other.name)
      : column === 'people'
        ? (one, other) => one.participantCount - other.participantCount
        : (one, other) => one[column] - other[column]
  return (one, other) => way * by(one, other) || usual(one, other)
}
