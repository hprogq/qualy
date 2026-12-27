import { type QueryExecutorProvider, type RawBuilder, sql } from 'kysely'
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

// A page of a table, and what each of its columns holds.
//
// One statement for all of it, over the rows read once. Every value of a row
// becomes a line of its own - which row, which column, what it says, how much
// that is - so that narrowing by a column, counting it and putting the rows in
// its order are the same few lines of SQL whatever the columns are, and a
// column's name is a value like any other, never a piece of the statement.
//
// A column is summed up over what the OTHER columns let through: what a
// reader may still choose, not only what they have chosen. So each row is told
// which of the narrowings it fails, and counts towards a column when it fails
// none, or only that column's own.

/** a column every row says one thing in, or nothing */
export interface StandingColumn {
  readonly key: string
  readonly kind: ColumnKind
  /** what it says, what it amounts to on a scale, and what it is put in order by, of the row `b` */
  readonly said?: RawBuilder<string | null>
  readonly size?: RawBuilder<number | null>
  readonly rank?: RawBuilder<string | null>
  /** what may be chosen, in the order the rows are put in by it */
  readonly options?: readonly string[] | undefined
}

/** columns a row may say several things in, or whose answers have to be looked for */
export interface FoundColumns {
  readonly columns: readonly {
    readonly key: string
    readonly kind: ColumnKind
    readonly options?: readonly string[] | undefined
  }[]
  /** what is read first: named subqueries over `rows_`, each with a comma after it */
  readonly before?: RawBuilder<unknown>
  /**
   * The lines themselves: a select of `id`, `col`, `said`, `size`, `rank` and
   * `was` (what stood there before it was changed). A row that says nothing in
   * a column is counted among the blanks when it has a line without a value.
   */
  readonly lines: RawBuilder<unknown>
}

export interface TableRequest {
  /**
   * The rows the table is over, as a select that says at least: `id`, `person`
   * (whom the row is about, for people to be counted; null where it is about
   * nobody), `place` (an ltree: where it belongs; null where it belongs
   * nowhere) and `since` (what an equal order falls back on). Whatever else it
   * says, the columns may read as `b`.
   */
  readonly rows: RawBuilder<unknown>
  readonly standing: readonly StandingColumn[]
  readonly found?: FoundColumns | undefined
  /** the columns every row says in its cells */
  readonly told: readonly string[]
  readonly narrowings: readonly Narrowing[]
  /** only the rows of some places: a condition on `place` */
  readonly under: RawBuilder<boolean> | null
  readonly order: TableOrder
  readonly page: number
  readonly limit: number
  /** the page this row is on, and what stands before and after it */
  readonly focus: string | null
}

export interface TableRow {
  readonly id: string
  readonly place: number
  /** what it says in each column that is told, by the column's key */
  readonly cells: Readonly<Record<string, string>>
  /** what it said there before it was changed */
  readonly was: Readonly<Record<string, string>>
}

/** how much there is at a place, by its path */
export interface Placed {
  readonly place: string
  readonly many: number
}

export interface TablePage {
  readonly total: number
  readonly page: number
  readonly rows: readonly TableRow[]
  readonly facts: readonly ColumnFacts[]
  /** how many people the rows are about, whichever place is chosen */
  readonly people: number
  /** how many rows each place has, whichever of them is chosen */
  readonly places: readonly Placed[]
  readonly firstId: string | null
  /** where the row asked for stands; null where it is not in the table */
  readonly at: {
    readonly place: number
    readonly previousId: string | null
    readonly nextId: string | null
  } | null
}

interface Read {
  readonly total: number
  readonly page: number
  readonly people: number
  readonly firstId: string | null
  readonly at: TablePage['at']
  readonly rows: readonly TableRow[] | null
  readonly places: TablePage['places'] | null
  readonly summed:
    | readonly {
        readonly col: string
        readonly filled: number
        readonly blank: number
        readonly kinds: number
        readonly repeated: number
        readonly length: number | null
        readonly longest: number | null
        readonly least: number | null
        readonly most: number | null
        readonly mean: number | null
        readonly deviation: number | null
        readonly quarters: readonly number[] | null
      }[]
    | null
  readonly said:
    | readonly { readonly col: string; readonly key: string; readonly many: number }[]
    | null
  readonly bins:
    | readonly {
        readonly col: string
        readonly bin: number
        readonly many: number
        readonly low: number
        readonly high: number
      }[]
    | null
}

const NOTHING = sql<null>`null`

/** rows are narrowed by where they belong rather than by what a column says; its own number */
const PLACE = 0

export const readTable = async (
  k: QueryExecutorProvider,
  asked: TableRequest,
): Promise<TablePage> => {
  const { standing, found, order, limit } = asked
  const columns = [...standing, ...(found?.columns ?? [])]
  const kindOf = new Map(columns.map((one) => [one.key, one.kind]))
  const scaled = [...kindOf].flatMap(([key, kind]) => (isScaled(kind) ? [key] : []))
  const worded = [...kindOf].flatMap(([key, kind]) => (kind === 'text' ? [key] : []))
  const narrowed = asked.narrowings.map((one, index) => ({
    n: index + 1,
    col: one.column,
    vals: 'values' in one ? one.values : null,
    lo: 'values' in one ? null : one.from,
    hi: 'values' in one ? null : one.to,
  }))
  const chosen = columns.find((one) => one.key === order.column)?.options ?? []
  const direction = order.down ? sql`desc` : sql`asc`
  const lines = [
    ...(found === undefined ? [] : [found.lines]),
    ...standing.map(
      (one) => sql`
        select b.id, ${one.key}::text as col, (${one.said ?? NOTHING})::text as said,
               (${one.size ?? NOTHING})::float8 as size, (${one.rank ?? NOTHING})::text as rank,
               null::text as was
          from rows_ b`,
    ),
  ]
  const { rows } = await sql<{ read: Read }>`
    with rows_ as materialized (${asked.rows}),
    ${found?.before ?? sql``}
    cells as materialized (${sql.join(lines, sql` union all `)}),
    narrowed as (
      select * from jsonb_to_recordset(${JSON.stringify(narrowed)}::jsonb)
        as n (n int, col text, vals jsonb, lo float8, hi float8)
    ),
    -- Whom each row is about, which narrowings it passes and what it is ordered
    -- by, laid under one another and gathered. Nothing is known of how many lines
    -- a step before gave, so the planner takes them for a handful: joined, every
    -- row would be looked up among all the lines of all the others.
    gathered as (
      select id,
             (array_agg(person) filter (where person is not null))[1] as person,
             (array_agg(place) filter (where place is not null))[1] as place,
             max(since) as since,
             coalesce(array_agg(passed) filter (where passed is not null), '{}') as passed,
             max(size) as size, max(word) as word
        from (
          select id, person, place, since,
                 null::int as passed, null::float8 as size, null::text as word
            from rows_
          union all
          select c.id, null, null, null, n.n, null, null
            from cells c join narrowed n on n.col = c.col
           where case when n.vals is not null then jsonb_exists(n.vals, c.said)
                      else c.size >= coalesce(n.lo, '-infinity') and c.size <= coalesce(n.hi, 'infinity')
                 end
          union all
          select id, null, null, null, null, size,
                 coalesce(rank, lpad(array_position(${chosen}::text[], said)::text, 6, '0'), said)
            from cells where col = ${order.column}
        ) line
       group by id
    ),
    failed as materialized (
      select id, person, place, since, size, word,
             case when ${asked.under ?? sql`true`}
               then '{}'::int[] else array[${PLACE}::int] end
             || array(select n.n from narrowed n where n.n <> all(passed)) as by
        from gathered
    ),
    told as materialized (
      select col, said, size from cells
       where case when id in (select id from failed where cardinality(by) = 0) then true
                  else (id, col) in (select f.id, n.col from failed f join narrowed n on n.n = f.by[1]
                                      where cardinality(f.by) = 1) end
    ),
    summed as (
      select col,
             count(*) filter (where said is not null or size is not null)::int as filled,
             count(*) filter (where said is null and size is null)::int as blank,
             avg(char_length(said)) filter (where col = any(${worded}::text[]))::float8 as length,
             max(char_length(said)) filter (where col = any(${worded}::text[])) as longest,
             min(size) as least, max(size) as most,
             avg(size) as mean, stddev_samp(size) as deviation,
             percentile_cont(array[0.25, 0.5, 0.75]) within group (order by size) as quarters
        from told group by col
    ),
    counted as materialized (
      select col, said as key, count(*)::int as many,
             row_number() over (partition by col order by count(*) desc, said) as place
        from told
       where said is not null and not (col = any(${scaled}::text[]))
       group by col, said
    ),
    binned as (
      select t.col,
             least(${BINS} - 1, floor((t.size - s.least) / nullif(s.most - s.least, 0) * ${BINS}))::int as bin,
             count(*)::int as many, min(t.size) as low, max(t.size) as high
        from told t join summed s on s.col = t.col
       where t.size is not null
       group by 1, 2
    ),
    shown as materialized (
      select id, row_number() over (
               order by (size is null and word is null), size ${direction}, word ${direction},
                        since, id)::int as place
        from failed where cardinality(by) = 0
    ),
    counts as (select count(*)::int as total from shown),
    stands as (select place from shown where id = ${asked.focus}::uuid),
    windowed as (
      select total,
             greatest(1, least(
               coalesce((select ((place - 1) / ${limit}::int) + 1 from stands), ${asked.page}::int),
               ((total - 1) / ${limit}::int) + 1)) as page
        from counts
    ),
    -- what the rows of the page say, gathered in one pass over all of it
    on_page as materialized (
      select r.id, r.place from shown r, windowed w
       where r.place > (w.page - 1) * ${limit}::int and r.place <= w.page * ${limit}::int
    ),
    listed as (
      select id, max(place) as place,
             coalesce(json_object_agg(col, said)
               filter (where said is not null and col = any(${asked.told}::text[])), '{}'::json) as cells,
             coalesce(json_object_agg(col, was) filter (where was is not null), '{}'::json) as was
        from (
          select id, place, null::text as col, null::text as said, null::text as was from on_page
          union all
          select id, null, col, said, was from cells
           where (id in (select id from on_page)) is true
        ) line
       group by id
    )
    select json_build_object(
      'total', w.total,
      'page', w.page,
      'people', (select count(distinct person)::int from failed where cardinality(by) = 0 or by = array[${PLACE}::int]),
      'firstId', (select id from shown where place = 1),
      'at', (select json_build_object(
               'place', at.place,
               'previousId', (select id from shown where place = at.place - 1),
               'nextId', (select id from shown where place = at.place + 1)) from stands at),
      'rows', (select json_agg(json_build_object(
                 'id', id, 'place', place, 'cells', cells, 'was', was) order by place) from listed),
      'places', (select json_agg(json_build_object('place', u.place, 'many', u.many)) from (
                  select place::text as place, count(*)::int as many from failed
                   where cardinality(by) = 0 or by = array[${PLACE}::int]
                   group by place) u),
      'summed', (select json_agg(row_to_json(s)) from (
                   select summed.*, coalesce(k.kinds, 0) as kinds, coalesce(k.repeated, 0) as repeated
                     from summed left join (
                       select col, count(*)::int as kinds,
                              count(*) filter (where many > 1)::int as repeated
                         from counted group by col) k on k.col = summed.col) s),
      'said', (select json_agg(json_build_object('col', col, 'key', key, 'many', many) order by col, place)
                 from counted where place <= ${MOST_SAID}),
      'bins', (select json_agg(row_to_json(binned)) from binned)
    ) as read
    from windowed w`.execute(k)
  const { read } = rows[0]!
  const facts = (read.summed ?? []).map((one): ColumnFacts => {
    const bins = Array.from({ length: BINS }, () => 0)
    const held = (read.bins ?? []).filter(({ col }) => col === one.col)
    // where all of them say the same there is one place on the scale to be
    for (const { bin, many } of held) bins[bin ?? 0] = many
    // a stretch that holds one value alone says which one it is
    const few =
      held.length > FEW_VALUES || held.some(({ low, high }) => low !== high)
        ? null
        : held.map(({ low, many }) => ({ at: low, many })).toSorted((a, b) => a.at - b.at)
    return {
      column: one.col,
      filled: one.filled,
      blank: one.blank,
      kinds: one.kinds,
      values: (read.said ?? [])
        .filter(({ col }) => col === one.col)
        .map(({ key, many }) => ({ key, many })),
      repeated: one.repeated,
      lengths:
        kindOf.get(one.col) !== 'text' || one.length === null || one.longest === null
          ? null
          : { mean: one.length, most: one.longest },
      scale:
        one.least === null || one.most === null || one.mean === null || one.quarters === null
          ? null
          : {
              least: one.least,
              quarter: one.quarters[0]!,
              middle: one.quarters[1]!,
              threeQuarters: one.quarters[2]!,
              most: one.most,
              mean: one.mean,
              deviation: one.deviation,
              bins,
              few,
            },
    }
  })
  return {
    total: read.total,
    page: read.page,
    people: read.people,
    firstId: read.firstId,
    at: read.at,
    rows: read.rows ?? [],
    places: read.places ?? [],
    facts,
  }
}

/**
 * Join the tables of a list in the order they are written, and
 * compile nothing, for the rest of the read-only transaction the page runs in.
 *
 * A reviewer's queue is one round joined to its claim, its question and its
 * person, with the reviewer's standing pulled up beside them as semi-joins,
 * and every one of its statements was planned afresh: about 25 ms of planning
 * against 2 ms of running. The written order is already the one worth running
 * - the rounds narrowed by tenant, state and the reviewer's units, then a key
 * lookup per joined row - so searching for another bought nothing. Measured
 * on the demonstration baseline: planning 16-28 ms down to 4 ms, running
 * unchanged. The table's one long statement is likewise not worth compiling
 * each time it is asked: with 20,000 claims waiting for one reviewer that was
 * 1.3 of its 2.2 seconds.
 *
 * Every answer of every claim is a line of its own there, some hundred
 * thousands of them for a large question, and the default memory for sorting
 * has them written to disk and read back. The room is taken only as far as a
 * table needs it.
 *
 * SET LOCAL ends with the transaction, which is the caller's (the service
 * opens one per page) and never a pooled session.
 */
export const inWrittenOrder = async (k: QueryExecutorProvider) => {
  await sql`set local join_collapse_limit = 1`.execute(k)
  await sql`set local jit = off`.execute(k)
  await sql`set local work_mem = '64MB'`.execute(k)
}
