import { type RawBuilder, sql } from 'kysely'
import type { ScopedKysely } from '@qualy/plugin-database/plugin'
import { uuids } from '../db/sql.ts'
import {
  BINS,
  FEW_VALUES,
  type ColumnFacts,
  type ColumnKind,
  type FieldColumn,
  isScaled,
  MOST_SAID,
  MOVED,
  movedColumn,
  type Narrowing,
  type TableOrder,
} from './columns.ts'

// A page of a table of claims, and what each of its columns holds.
//
// One statement for all of it, over the claims read once. Every value of a
// claim becomes a line of its own - which claim, which column, what it says,
// how much that is - so that narrowing by a column, counting it and putting
// the claims in its order are the same few lines of SQL whatever the columns
// are, and a column's name is a value like any other, never a piece of the
// statement.
//
// A column is summed up over what the OTHER columns let through: what a
// reader may still choose, not only what they have chosen. So each claim is
// told which of the narrowings it fails, and counts towards a column when it
// fails none, or only that column's own.
//
// A field a claim was determined under says what it was determined as, and
// where that is something else than was filed the row says both, and says so
// in a column of its own (`movedColumn`) the table can be narrowed by.

type Query = ScopedKysely<never>

/** a column that is not a field of the form: what each claim says in it */
export interface StandingColumn {
  readonly key: string
  readonly kind: ColumnKind
  /** what it says, what it amounts to on a scale, and what it is put in order by */
  readonly said?: RawBuilder<string | null>
  readonly size?: RawBuilder<number | null>
  readonly rank?: RawBuilder<string | null>
}

export interface TableRequest {
  /**
   * The claims the table is over, one row each, as a select that says at
   * least: `id`, `person` (the participant), `place` (the path of the unit
   * they stand at, as the round has it), `since` (what an equal order falls
   * back on), `revision` (the version of the question it was filed under) and
   * `payload`; and where a field keeps determinations, `determined` (what the
   * claim stands determined as) and `determined_by` (the version of the
   * question that was under).
   */
  readonly claims: RawBuilder<unknown>
  readonly standing: readonly StandingColumn[]
  /** the standing columns every row says in its cells, beside the fields */
  readonly told?: readonly string[] | undefined
  readonly fields: readonly FieldColumn[]
  readonly narrowings: readonly Narrowing[]
  /** only the people who stand at one of these places: a unit, and whatever the round has below it */
  readonly under: readonly string[] | null
  readonly order: TableOrder
  readonly page: number
  readonly limit: number
  /** the page this claim is on, and what stands before and after it */
  readonly focus: string | null
}

export interface TableRow {
  readonly id: string
  readonly place: number
  /** what it says in each field's column, by the column's key */
  readonly cells: Readonly<Record<string, string>>
  /** what was filed where it was determined as something else */
  readonly was: Readonly<Record<string, string>>
}

/** how much there is at a place, by the path it was frozen as */
export interface Placed {
  readonly place: string
  readonly many: number
}

export interface TablePage {
  readonly total: number
  readonly page: number
  readonly rows: readonly TableRow[]
  readonly facts: readonly ColumnFacts[]
  /** how many people the claims are of, whichever of them are chosen */
  readonly people: number
  /** how many claims each place has, whichever unit is chosen */
  readonly places: readonly Placed[]
  readonly firstId: string | null
  /** where the claim asked for stands; null where it is not in the table */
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
const AMOUNT = sql.lit('^-?[0-9]+([.][0-9]+)?$')
const DAY = sql.lit('^[0-9]{4}-[0-9]{2}-[0-9]{2}$')

/** a unit is narrowed by where people stand rather than by what a column says; its own number */
const UNIT = 0

export const readClaimsTable = async (k: Query, asked: TableRequest): Promise<TablePage> => {
  const { standing, fields, order, limit } = asked
  const kindOf = new Map<string, ColumnKind>([
    ...standing.map((one) => [one.key, one.kind] as const),
    ...fields.map((one) => [one.key, one.kind] as const),
  ])
  const scaled = [...kindOf].flatMap(([key, kind]) => (isScaled(kind) ? [key] : []))
  const placesOf = (kept: 'held' | 'judged') =>
    fields.flatMap((field) => field[kept].map((one) => ({ ...one, key: field.key })))
  const held = placesOf('held')
  const judged = placesOf('judged')
  const judging = judged.length > 0
  const worded = [...kindOf].flatMap(([key, kind]) => (kind === 'text' ? [key] : []))
  const inCells = [...fields.map(({ key }) => key), ...(asked.told ?? [])]
  const narrowed = asked.narrowings.map((one, index) => ({
    n: index + 1,
    col: one.column,
    vals: 'values' in one ? one.values : null,
    lo: 'values' in one ? null : one.from,
    hi: 'values' in one ? null : one.to,
  }))
  const chosen = fields.find((field) => field.key === order.column && field.kind === 'choice')
  const direction = order.down ? sql`desc` : sql`asc`
  const said = standing.map(
    (one) => sql`
      select b.id, ${one.key}::text, (${one.said ?? NOTHING})::text,
             (${one.size ?? NOTHING})::float8, (${one.rank ?? NOTHING})::text, null::text
        from claims b`,
  )
  const { rows } = await sql<{ read: Read }>`
    with claims as materialized (${asked.claims}),
    cols as (
      select * from unnest(
        ${fields.map((one) => one.key)}::text[], ${fields.map((one) => one.kind)}::text[]
      ) as c (col, kind)
    ),
    held as (
      select * from unnest(
        ${uuids(held.map((one) => one.revisionId))}, ${held.map((one) => one.key)}::text[],
        ${held.map((one) => one.at)}::text[]
      ) as h (revision, col, at)
    ),
    judged as (
      select * from unnest(
        ${uuids(judged.map((one) => one.revisionId))}, ${judged.map((one) => one.key)}::text[],
        ${judged.map((one) => one.at)}::text[]
      ) as j (revision, col, at)
    ),
    answers as (
      select b.id, c.col, c.kind,
             case when c.kind = 'files'
               then case when jsonb_typeof(b.payload -> h.at) = 'array'
                      then jsonb_array_length(b.payload -> h.at)::text end
               else nullif(btrim(b.payload ->> h.at), '') end as filed,
             ${judging ? sql`nullif(btrim(b.determined ->> j.at), '')` : sql`null::text`} as determined
        from claims b
        cross join cols c
        left join held h on h.revision = b.revision and h.col = c.col
        ${judging ? sql`left join judged j on j.revision = b.determined_by and j.col = c.col` : sql``}
       where h.at is not null ${judging ? sql`or j.at is not null` : sql``}
    ),
    answered as materialized (
      select id, col, kind, coalesce(determined, filed) as said,
             case when kind = 'number' and filed ~ ${AMOUNT} and determined ~ ${AMOUNT}
                    then case when filed::numeric <> determined::numeric then filed end
                  when filed <> determined then filed end as was
        from answers
    ),
    cells as materialized (
      select id, col, said,
             case when kind = 'number' and said ~ ${AMOUNT} then said::float8
                  when kind = 'date' and said ~ ${DAY}
                    then (said::date - date '1970-01-01')::float8 end as size,
             null::text as rank, was
        from answered
      union all
      select id, ${movedColumn('')}::text || col, ${MOVED}::text, null, null, null
        from answered where was is not null
      ${said.length === 0 ? sql`` : sql`union all ${sql.join(said, sql` union all `)}`}
    ),
    narrowed as (
      select * from jsonb_to_recordset(${JSON.stringify(narrowed)}::jsonb)
        as n (n int, col text, vals jsonb, lo float8, hi float8)
    ),
    -- Whose each claim is, which narrowings it passes and what it is ordered by,
    -- laid under one another and gathered. Nothing is known of how many lines a
    -- step before gave, so the planner takes them for a handful: joined, every
    -- claim would be looked up among all the answers of all the others.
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
            from claims
          union all
          select c.id, null, null, null, n.n, null, null
            from cells c join narrowed n on n.col = c.col
           where case when n.vals is not null then jsonb_exists(n.vals, c.said)
                      else c.size >= coalesce(n.lo, '-infinity') and c.size <= coalesce(n.hi, 'infinity')
                 end
          union all
          select id, null, null, null, null, size,
                 coalesce(rank, lpad(array_position(${(chosen?.options ?? []).map((one) => one.value)}::text[], said)::text, 6, '0'), said)
            from cells where col = ${order.column}
        ) line
       group by id
    ),
    failed as materialized (
      select id, person, place, since, size, word,
             case when ${asked.under}::ltree[] is null or place = any(${asked.under}::ltree[])
               then '{}'::int[] else array[${UNIT}::int] end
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
               filter (where said is not null and col = any(${inCells}::text[])), '{}'::json) as cells,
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
      'people', (select count(distinct person)::int from failed where cardinality(by) = 0 or by = array[${UNIT}::int]),
      'firstId', (select id from shown where place = 1),
      'at', (select json_build_object(
               'place', at.place,
               'previousId', (select id from shown where place = at.place - 1),
               'nextId', (select id from shown where place = at.place + 1)) from stands at),
      'rows', (select json_agg(json_build_object(
                 'id', id, 'place', place, 'cells', cells, 'was', was) order by place) from listed),
      'places', (select json_agg(json_build_object('place', u.place, 'many', u.many)) from (
                  select place::text as place, count(*)::int as many from failed
                   where cardinality(by) = 0 or by = array[${UNIT}::int]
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
