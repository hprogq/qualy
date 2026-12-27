import {
  BINS,
  FEW_VALUES,
  type ColumnFacts,
  type ColumnKind,
  isScaled,
  MOST_SAID,
  type Narrowing,
  type TableOrder,
} from './index.ts'

// A page of a table whose rows are all at hand, and what each of its columns
// holds: the same answers as `./read` gives out of a database, for a list that
// is whole wherever it is shown anyway. A column is summed up here as well over
// what the other columns let through.

export interface HereColumn<Row> {
  readonly key: string
  readonly kind: ColumnKind
  /** what a row says in it; null where it says nothing */
  readonly said?: (row: Row) => string | null
  /** what that amounts to on a scale */
  readonly size?: (row: Row) => number | null
  /** the order rows are put in by it, upwards; by what they say where this is left out */
  readonly compare?: (a: Row, b: Row) => number
}

export interface HereRequest<Row> {
  /** in the order they are read in when nothing else orders them */
  readonly rows: readonly Row[]
  readonly columns: readonly HereColumn<Row>[]
  readonly narrowings: readonly Narrowing[]
  /** null leaves the rows as they come */
  readonly order: TableOrder | null
  readonly page: number
  readonly limit: number
}

export interface HerePage<Row> {
  readonly rows: readonly Row[]
  /** every row that is left, in order */
  readonly all: readonly Row[]
  readonly total: number
  readonly page: number
  readonly facts: readonly ColumnFacts[]
}

/** a value so far along a sorted run of them, between two where it falls between two */
const along = (sorted: readonly number[], share: number) => {
  const at = (sorted.length - 1) * share
  const [low, high] = [sorted[Math.floor(at)]!, sorted[Math.ceil(at)]!]
  return low + (high - low) * (at - Math.floor(at))
}

const scaleOf = (sizes: readonly number[]): ColumnFacts['scale'] => {
  if (sizes.length === 0) return null
  const sorted = sizes.toSorted((a, b) => a - b)
  const [least, most] = [sorted[0]!, sorted.at(-1)!]
  const mean = sorted.reduce((sum, one) => sum + one, 0) / sorted.length
  const bins = Array.from({ length: BINS }, () => 0)
  for (const one of sorted) {
    // where all of them say the same there is one place on the scale to be
    const bin =
      most === least ? 0 : Math.min(BINS - 1, Math.floor(((one - least) / (most - least)) * BINS))
    bins[bin]! += 1
  }
  const counted = new Map<number, number>()
  for (const one of sorted) counted.set(one, (counted.get(one) ?? 0) + 1)
  // told one by one only while each has a stretch of the scale to itself
  const alone = counted.size === bins.filter((many) => many > 0).length
  return {
    least,
    quarter: along(sorted, 0.25),
    middle: along(sorted, 0.5),
    threeQuarters: along(sorted, 0.75),
    most,
    mean,
    deviation:
      sorted.length < 2
        ? null
        : Math.sqrt(sorted.reduce((sum, one) => sum + (one - mean) ** 2, 0) / (sorted.length - 1)),
    bins,
    few:
      counted.size <= FEW_VALUES && alone ? [...counted].map(([at, many]) => ({ at, many })) : null,
  }
}

const factsOver = <Row>(column: HereColumn<Row>, rows: readonly Row[]): ColumnFacts => {
  const said = rows.map((row) => column.said?.(row) ?? null)
  const sizes = rows.map((row) => column.size?.(row) ?? null)
  const filled = rows.filter((_, at) => said[at] !== null || sizes[at] !== null).length
  const counted = new Map<string, number>()
  if (!isScaled(column.kind))
    for (const one of said) if (one !== null) counted.set(one, (counted.get(one) ?? 0) + 1)
  const words =
    column.kind === 'text' ? said.flatMap((one) => (one === null ? [] : [one.length])) : []
  return {
    column: column.key,
    filled,
    blank: rows.length - filled,
    kinds: counted.size,
    values: [...counted]
      .map(([key, many]) => ({ key, many }))
      .toSorted((a, b) => b.many - a.many || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      .slice(0, MOST_SAID),
    repeated: [...counted.values()].filter((many) => many > 1).length,
    lengths:
      words.length === 0
        ? null
        : {
            mean: words.reduce((sum, one) => sum + one, 0) / words.length,
            most: Math.max(...words),
          },
    scale: scaleOf(sizes.flatMap((one) => (one === null ? [] : [one]))),
  }
}

export const tableHere = <Row>({
  rows,
  columns,
  narrowings,
  order,
  page: asked,
  limit,
}: HereRequest<Row>): HerePage<Row> => {
  const byKey = new Map(columns.map((column) => [column.key, column]))
  const known = narrowings.filter((one) => byKey.has(one.column))
  const passes = (row: Row, one: Narrowing) => {
    const column = byKey.get(one.column)!
    if ('values' in one) {
      const said = column.said?.(row) ?? null
      return said !== null && one.values.includes(said)
    }
    const size = column.size?.(row) ?? null
    return size !== null && size >= (one.from ?? -Infinity) && size <= (one.to ?? Infinity)
  }
  const left: Row[] = []
  // a row that fails one column alone still says what that column could be
  // narrowed to instead
  const but = new Map<string, Row[]>()
  for (const row of rows) {
    const failed = new Set(known.filter((one) => !passes(row, one)).map(({ column }) => column))
    if (failed.size === 0) left.push(row)
    else if (failed.size === 1) {
      const [column] = failed as unknown as [string]
      but.set(column, [...(but.get(column) ?? []), row])
    }
  }
  const by = order === null ? undefined : byKey.get(order.column)
  const turn = order?.down === true ? -1 : 1
  const nothing = (row: Row) =>
    (by?.said?.(row) ?? null) === null && (by?.size?.(row) ?? null) === null
  const compare = (a: Row, b: Row): number => {
    if (by === undefined) return 0
    // a row that says nothing here stands last either way
    const [blankA, blankB] = [nothing(a), nothing(b)]
    if (blankA || blankB) return Number(blankA) - Number(blankB)
    if (by.compare !== undefined) return turn * by.compare(a, b)
    const [sizeA, sizeB] = [by.size?.(a) ?? null, by.size?.(b) ?? null]
    if (sizeA !== null && sizeB !== null) return turn * (sizeA - sizeB)
    const [saidA, saidB] = [by.said?.(a) ?? '', by.said?.(b) ?? '']
    return turn * (saidA < saidB ? -1 : saidA > saidB ? 1 : 0)
  }
  const all = by === undefined ? left : left.toSorted(compare)
  const page = Math.min(Math.max(1, asked), Math.max(1, Math.ceil(all.length / limit)))
  return {
    rows: all.slice((page - 1) * limit, page * limit),
    all,
    total: all.length,
    page,
    facts: columns.map((column) => factsOver(column, [...left, ...(but.get(column.key) ?? [])])),
  }
}
