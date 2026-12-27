// Where things stand that lead to one another: from left to right, each as far
// along as the longest way to it, and a line for every link.
//
// A link that passes over a column holds a place in it like anything else
// there, so that no line runs through a box or over another (the layered
// drawing of Sugiyama, Tagawa and Toda). The longest way there is runs straight
// along the top, which is what the eye follows first. Under it the order within
// a column is settled by going back and forth over the neighbours a few times;
// then every box is put as near to its neighbours' middle as those above and
// below it allow.

export type Link = readonly [from: string, to: string]

export interface LayersInput {
  /** as they are said elsewhere: what nothing else decides follows it */
  readonly ids: readonly string[]
  readonly links: readonly Link[]
  readonly wide: number
  readonly tall: number
  /** from one column to the next, edge to edge */
  readonly between: number
  /** from one box to the next below it */
  readonly gap: number
}

export interface Layers {
  readonly width: number
  readonly height: number
  readonly at: ReadonlyMap<string, { readonly x: number; readonly y: number }>
  readonly paths: readonly { readonly from: string; readonly to: string; readonly d: string }[]
}

/** as far along as the longest way to it; a circle, which there should not be, ends where it began */
export const ranksOf = (ids: readonly string[], links: readonly Link[]) => {
  const rank = new Map(ids.map((id) => [id, 0]))
  for (let turn = 0; turn < ids.length; turn += 1) {
    let moved = false
    for (const [from, to] of links) {
      const next = rank.get(from)! + 1
      if (next <= rank.get(to)! || next >= ids.length) continue
      rank.set(to, next)
      moved = true
    }
    if (!moved) break
  }
  return rank
}

/** the things on the longest way there is, the first of them where there are several */
const spineOf = (ids: readonly string[], links: readonly Link[], rank: Map<string, number>) => {
  const next = new Map<string, string>()
  const length = new Map(ids.map((id) => [id, 1]))
  for (const id of ids.toSorted((a, b) => rank.get(b)! - rank.get(a)!)) {
    for (const [from, to] of links) {
      if (from !== id || rank.get(to)! <= rank.get(from)!) continue
      if (length.get(to)! + 1 <= length.get(from)!) continue
      length.set(from, length.get(to)! + 1)
      next.set(from, to)
    }
  }
  const longest = Math.max(0, ...length.values())
  const spine = new Set<string>()
  for (let at = ids.find((id) => length.get(id) === longest); at !== undefined; at = next.get(at))
    spine.add(at)
  return spine
}

interface Seat {
  readonly key: string
  readonly tall: number
  /** it is on the longest way, and stays where that runs */
  readonly fixed: boolean
  /** the seats it is linked with, a column before and a column after */
  readonly before: Seat[]
  readonly after: Seat[]
  middle: number
}

/** how high a line stands in a column it only passes */
const PASSING = 10
/** what is fixed outweighs whatever would push it aside */
const FIXED = 1e6

const mean = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length

/**
 * Seats of one column as near as may be to where each would like its middle,
 * in their order and apart: neighbours that would overlap are moved as one, to
 * the middle of what they want (isotonic regression by pooling).
 */
const settle = (column: readonly Seat[], wanted: readonly number[], gap: number) => {
  // how far below the first each of them has to be at least
  const offsets: number[] = []
  column.forEach((seat, at) => {
    const above = column[at - 1]
    offsets.push(above === undefined ? 0 : offsets[at - 1]! + (above.tall + seat.tall) / 2 + gap)
  })
  const pools: { sum: number; weight: number; many: number }[] = []
  column.forEach((seat, at) => {
    const weight = seat.fixed ? FIXED : 1
    let pool = { sum: (wanted[at]! - offsets[at]!) * weight, weight, many: 1 }
    for (;;) {
      const last = pools.at(-1)
      if (last === undefined || last.sum / last.weight <= pool.sum / pool.weight) break
      pools.pop()
      pool = {
        sum: pool.sum + last.sum,
        weight: pool.weight + last.weight,
        many: pool.many + last.many,
      }
    }
    pools.push(pool)
  })
  let at = 0
  for (const { sum, weight, many } of pools) {
    for (let k = 0; k < many; k += 1, at += 1) column[at]!.middle = sum / weight + offsets[at]!
  }
}

export const layersOf = ({ ids, links: given, wide, tall, between, gap }: LayersInput): Layers => {
  const known = new Set(ids)
  const links = given.filter(([from, to]) => known.has(from) && known.has(to) && from !== to)
  const rank = ranksOf(ids, links)
  const last = Math.max(0, ...rank.values())
  const columns: Seat[][] = Array.from({ length: last + 1 }, () => [])
  const spine = spineOf(ids, links, rank)
  const seatOf = (key: string, height: number): Seat => ({
    key,
    tall: height,
    fixed: spine.has(key),
    before: [],
    after: [],
    middle: 0,
  })
  const seats = new Map(ids.map((id) => [id, seatOf(id, tall)]))
  // what leads on stands above what ends there, or its line would have to
  const leads = new Set(links.map(([from]) => from))
  for (const id of ids.toSorted((a, b) => Number(leads.has(b)) - Number(leads.has(a)))) {
    columns[rank.get(id)!]!.push(seats.get(id)!)
  }
  const ways = links
    .filter(([from, to]) => rank.get(to)! > rank.get(from)!)
    .map(([from, to]) => {
      const way = [seats.get(from)!]
      for (let at = rank.get(from)! + 1; at < rank.get(to)!; at += 1) {
        const passing = seatOf(`${from} ${to} ${String(at)}`, PASSING)
        columns[at]!.push(passing)
        way.push(passing)
      }
      way.push(seats.get(to)!)
      way.forEach((seat, k) => {
        const next = way[k + 1]
        if (next === undefined) return
        seat.after.push(next)
        next.before.push(seat)
      })
      return { from, to, way }
    })

  // the order in each column, by the middle of what each is linked with
  const sort = (column: Seat[], side: 'before' | 'after', other: readonly Seat[]) => {
    const place = new Map(other.map((seat, at) => [seat, at]))
    const own = new Map(column.map((seat, at) => [seat, at]))
    const wish = new Map(
      column.map((seat) => [
        seat,
        seat[side].length === 0 ? own.get(seat)! : mean(seat[side].map((one) => place.get(one)!)),
      ]),
    )
    column.sort(
      (a, b) =>
        Number(b.fixed) - Number(a.fixed) ||
        wish.get(a)! - wish.get(b)! ||
        own.get(a)! - own.get(b)!,
    )
  }
  for (let turn = 0; turn < 6; turn += 1) {
    for (let at = 1; at <= last; at += 1) sort(columns[at]!, 'before', columns[at - 1]!)
    for (let at = last - 1; at >= 0; at -= 1) sort(columns[at]!, 'after', columns[at + 1]!)
  }

  for (const column of columns)
    settle(
      column,
      column.map(() => 0),
      gap,
    )
  for (let turn = 0; turn < 24; turn += 1) {
    const order = turn % 2 === 0 ? columns : columns.toReversed()
    for (const column of order) {
      settle(
        column,
        column.map((seat) => {
          const near = [...seat.before, ...seat.after]
          return seat.fixed
            ? 0
            : near.length === 0
              ? seat.middle
              : mean(near.map((one) => one.middle))
        }),
        gap,
      )
    }
  }

  const all = columns.flat()
  const top = Math.min(...all.map((seat) => seat.middle - seat.tall / 2))
  const bottom = Math.max(...all.map((seat) => seat.middle + seat.tall / 2))
  const step = wide + between
  const middleOf = (seat: Seat) => Math.round((seat.middle - top) * 2) / 2
  const at = new Map(
    ids.map((id) => {
      const seat = seats.get(id)!
      return [id, { x: rank.get(id)! * step, y: middleOf(seat) - tall / 2 }]
    }),
  )
  return {
    width: ids.length === 0 ? 0 : last * step + wide,
    height: ids.length === 0 ? 0 : Math.ceil(bottom - top),
    at,
    paths: ways.map(({ from, to, way }) => {
      const first = rank.get(from)!
      let d = ''
      way.forEach((seat, k) => {
        const x = (first + k) * step
        const y = middleOf(seat)
        if (k === 0) {
          d += `M${String(x + wide)} ${String(y)}`
          return
        }
        const was = middleOf(way[k - 1]!)
        const half = x - between / 2
        d += `C${String(half)} ${String(was)} ${String(half)} ${String(y)} ${String(x)} ${String(y)}`
        // straight on under the column it only passes
        if (k < way.length - 1) d += `H${String(x + wide)}`
      })
      return { from, to, d }
    }),
  }
}
