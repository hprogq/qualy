import { along, seatsOf } from '@qualy/plugin-assessment/client/seats'

// A round from its first stage to its end as a strip of pieces, and which of
// them its publications lie over. The one being read is told apart from the
// others, and what of it is behind from what is to come.
//
// Pure: the drawing says how many pieces there are and how wide each is, and
// places the words over them.

const DAY = 86_400_000

export interface Stretch {
  /** null where it opens once somebody confirms it */
  readonly from: number | null
  /** null where nobody has said when it ends */
  readonly to: number | null
}

export interface LinePiece {
  readonly tone: 'past' | 'own' | 'other' | 'none'
  /** a stage begins here */
  readonly tall: boolean
}

export interface LineWord {
  readonly text: string
  /** the piece it stands over, and how many it may be as wide as */
  readonly at: number
  readonly wide: number
  readonly strong: boolean
  /** it stands at the end of the strip rather than from its piece on */
  readonly ends: boolean
}

export interface RoundLine {
  readonly pieces: readonly LinePiece[]
  readonly names: readonly LineWord[]
  readonly days: readonly LineWord[]
}

/** how wide some words are in the small print over the strip, near enough to keep them apart */
const widthOf = (text: string): number =>
  [...text].reduce((sum, letter) => sum + (letter.charCodeAt(0) > 255 ? 12.5 : 7.2), 12)

export const roundLine = (input: {
  readonly stages: readonly {
    readonly name: string
    readonly startsAt: string | null
    readonly endsAt: string | null
  }[]
  readonly now: number
  readonly own: Stretch | null
  /** what is behind of it is told apart from what is ahead: people have it before them */
  readonly begun: boolean
  readonly others: readonly Stretch[]
  readonly count: number
  /** how wide one piece is with the gap after it, about */
  readonly wide: number
  readonly dayOf: (at: number) => string
  readonly today: (day: string) => string
}): RoundLine | null => {
  const { now, own, others, count, wide } = input
  const stages = input.stages.flatMap(({ name, startsAt, endsAt }) =>
    startsAt === null ? [] : [{ name, from: Date.parse(startsAt), endsAt }],
  )
  const [first, last] = [stages[0], stages.at(-1)]
  if (first === undefined || last === undefined) return null
  // nobody says when the last stage ends: it is drawn as long as it takes to
  // hold today and every publication, and to be seen
  const latest = Math.max(
    last.from,
    now,
    ...[...(own === null ? [] : [own]), ...others].flatMap(({ from, to }) => [
      from ?? now,
      to ?? from ?? now,
    ]),
  )
  const end =
    last.endsAt === null
      ? latest + Math.max(DAY, (latest - first.from) * 0.06)
      : Math.max(Date.parse(last.endsAt), latest)
  const edges = [...stages.map(({ from }) => from), end]
  const seats = seatsOf(edges, count)
  /** how many pieces there are before a moment */
  const before = (at: number) => Math.round(along(edges, seats, Math.max(first.from, at)))
  const seat = (at: number) => Math.max(0, Math.min(count - 1, before(at)))
  const begins = new Set(stages.map(({ from }) => seat(from)))
  // a stretch of less than a piece is still one, or a publication of an hour is none
  const over = ({ from, to }: Stretch) => {
    const begin = seat(from ?? now)
    return [
      begin,
      Math.max(begin, (to === null ? count : Math.min(count, before(to))) - 1),
    ] as const
  }
  const mine = own === null ? null : over(own)
  const theirs = others.map(over)
  const today = seat(now)
  const holds = (stretch: readonly [number, number] | null, piece: number) =>
    stretch !== null && piece >= stretch[0] && piece <= stretch[1]
  const pieces = Array.from({ length: count }, (_, piece): LinePiece => ({
    tone: holds(mine, piece)
      ? input.begun && piece < today
        ? 'past'
        : 'own'
      : theirs.some((one) => holds(one, piece))
        ? 'other'
        : 'none',
    tall: begins.has(piece),
  }))

  const current = stages.findLastIndex(({ from }) => from <= now)
  const names = stages.flatMap(({ name, from }, index) => {
    const at = seat(from)
    const room = (index + 1 < stages.length ? seat(stages[index + 1]!.from) : count) - at
    // a short name stands whole or not at all; of a long one a good part
    return room * wide < Math.min(widthOf(name), 76)
      ? []
      : [{ text: name, at, wide: room, strong: index === current, ends: false }]
  })
  const word = input.today(input.dayOf(now))
  const pieceWide = (text: string) => Math.ceil(widthOf(text) / wide)
  const ends = today + pieceWide(word) > count
  const todayAt = ends ? count - pieceWide(word) : today
  let free = 0
  const days = stages.flatMap(({ from }) => {
    const text = input.dayOf(from)
    const [at, long] = [seat(from), pieceWide(text)]
    const clear = at >= free && (at + long <= todayAt || at >= todayAt + pieceWide(word))
    if (!clear || at + long > count) return []
    free = at + long
    return [{ text, at, wide: long, strong: false, ends: false }]
  })
  return {
    pieces,
    names,
    days: [...days, { text: word, at: today, wide: pieceWide(word), strong: true, ends }],
  }
}
