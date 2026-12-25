import { type RawBuilder, sql } from 'kysely'
import type { ScopedKysely } from '@qualy/plugin-database/plugin'
import { uuids } from '../db/sql.ts'
import {
  BINS,
  type ColumnFacts,
  type ColumnKind,
  type FieldColumn,
  isScaled,
  MOST_SAID,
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
   * least: `id`, `person` (the participant), `unit` and `place` (the unit
   * they stand at, and its path), `since` (what an equal order falls back
   * on), `revision` (the version of the question it was filed under) and
   * `payload`.
   */
  readonly claims: RawBuilder<unknown>
  readonly standing: readonly StandingColumn[]
  readonly fields: readonly FieldColumn[]
  readonly narrowings: readonly Narrowing[]
  /** only the people of this unit and the units below it */
  readonly under: string | null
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
}

export interface TablePage {
  readonly total: number
  readonly page: number
  readonly rows: readonly TableRow[]
  readonly facts: readonly ColumnFacts[]
  /** how many people the claims are of, whichever of them are chosen */
  readonly people: number
  /** how many claims each unit has, whichever unit is chosen */
  readonly units: readonly { readonly id: string; readonly many: number }[]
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
  readonly units: TablePage['units'] | null
  readonly summed:
    | readonly {
        readonly col: string
        readonly filled: number
        readonly blank: number
        readonly kinds: number
        readonly least: number | null
        readonly most: number | null
        readonly quarters: readonly number[] | null
      }[]
    | null
  readonly said:
    | readonly { readonly col: string; readonly key: string; readonly many: number }[]
    | null
  readonly bins:
    | readonly { readonly col: string; readonly bin: number; readonly many: number }[]
    | null
}

const NOTHING = sql<null>`null`

/** a unit is narrowed by where people stand rather than by what a column says; its own number */
const UNIT = 0

export const readClaimsTable = async (k: Query, asked: TableRequest): Promise<TablePage> => {
  const { standing, fields, order, limit } = asked
  const kindOf = new Map<string, ColumnKind>([
    ...standing.map((one) => [one.key, one.kind] as const),
    ...fields.map((one) => [one.key, one.kind] as const),
  ])
  const scaled = [...kindOf].flatMap(([key, kind]) => (isScaled(kind) ? [key] : []))
  const held = fields.flatMap((field) =>
    field.held.map(({ revisionId, at }) => ({ revisionId, at, key: field.key, kind: field.kind })),
  )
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
             (${one.size ?? NOTHING})::float8, (${one.rank ?? NOTHING})::text
        from claims b`,
  )
  const { rows } = await sql<{ read: Read }>`
    with claims as materialized (${asked.claims}),
    held as (
      select * from unnest(
        ${uuids(held.map((one) => one.revisionId))}, ${held.map((one) => one.key)}::text[],
        ${held.map((one) => one.at)}::text[], ${held.map((one) => one.kind)}::text[]
      ) as h (revision, col, at, kind)
    ),
    cells as materialized (
      select b.id, h.col,
             case when h.kind = 'files'
               then case when jsonb_typeof(b.payload -> h.at) = 'array'
                      then jsonb_array_length(b.payload -> h.at)::text end
               else nullif(btrim(b.payload ->> h.at), '') end as said,
             case when h.kind = 'number' and b.payload ->> h.at ~ '^-?[0-9]+([.][0-9]+)?$'
                    then (b.payload ->> h.at)::float8
                  when h.kind = 'date' and b.payload ->> h.at ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
                    then ((b.payload ->> h.at)::date - date '1970-01-01')::float8 end as size,
             null::text as rank
        from claims b join held h on h.revision = b.revision
      ${said.length === 0 ? sql`` : sql`union all ${sql.join(said, sql` union all `)}`}
    ),
    narrowed as (
      select * from jsonb_to_recordset(${JSON.stringify(narrowed)}::jsonb)
        as n (n int, col text, vals jsonb, lo float8, hi float8)
    ),
    failed as materialized (
      select b.id, b.person, b.unit,
             case when ${asked.under}::ltree is null or b.place <@ ${asked.under}::ltree
               then '{}'::int[] else array[${UNIT}::int] end
             || coalesce(array_agg(n.n) filter (where n.n is not null and not coalesce(
                  case when n.vals is not null then jsonb_exists(n.vals, c.said)
                       else c.size >= coalesce(n.lo, '-infinity') and c.size <= coalesce(n.hi, 'infinity')
                  end, false)), '{}') as by
        from claims b
        left join narrowed n on true
        left join cells c on c.id = b.id and c.col = n.col
       group by b.id, b.person, b.unit, b.place
    ),
    told as materialized (
      select c.col, c.said, c.size
        from cells c
        join failed f on f.id = c.id
        left join narrowed n on n.col = c.col
       where cardinality(f.by) = 0 or (cardinality(f.by) = 1 and f.by[1] = n.n)
    ),
    summed as (
      select col,
             count(*) filter (where said is not null or size is not null)::int as filled,
             count(*) filter (where said is null and size is null)::int as blank,
             count(distinct said)::int as kinds,
             min(size) as least, max(size) as most,
             percentile_cont(array[0.25, 0.5, 0.75]) within group (order by size) as quarters
        from told group by col
    ),
    counted as (
      select col, said as key, count(*)::int as many,
             row_number() over (partition by col order by count(*) desc, said) as place
        from told
       where said is not null and not (col = any(${scaled}::text[]))
       group by col, said
    ),
    binned as (
      select t.col,
             least(${BINS} - 1, floor((t.size - s.least) / nullif(s.most - s.least, 0) * ${BINS}))::int as bin,
             count(*)::int as many
        from told t join summed s on s.col = t.col
       where t.size is not null
       group by 1, 2
    ),
    shown as materialized (
      select b.id, row_number() over (
               order by (s.size is null and coalesce(s.rank, s.said) is null),
                        s.size ${direction},
                        coalesce(s.rank, lpad(array_position(${(chosen?.options ?? []).map((one) => one.value)}::text[], s.said)::text, 6, '0'), s.said) ${direction},
                        b.since, b.id)::int as place
        from claims b
        join failed f on f.id = b.id and cardinality(f.by) = 0
        left join cells s on s.id = b.id and s.col = ${order.column}
    ),
    counts as (select count(*)::int as total from shown),
    stands as (select place from shown where id = ${asked.focus}::uuid),
    windowed as (
      select total,
             greatest(1, least(
               coalesce((select ((place - 1) / ${limit}::int) + 1 from stands), ${asked.page}::int),
               ((total - 1) / ${limit}::int) + 1)) as page
        from counts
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
      'rows', (select json_agg(json_build_object('id', r.id, 'place', r.place, 'cells', coalesce(
                 (select json_object_agg(c.col, c.said) from cells c
                   where c.id = r.id and c.said is not null and c.col = any(${fields.map((one) => one.key)}::text[])),
                 '{}'::json)) order by r.place)
                 from shown r
                where r.place > (w.page - 1) * ${limit}::int and r.place <= w.page * ${limit}::int),
      'units', (select json_agg(json_build_object('id', u.unit, 'many', u.many)) from (
                  select unit, count(*)::int as many from failed
                   where unit is not null and (cardinality(by) = 0 or by = array[${UNIT}::int])
                   group by unit) u),
      'summed', (select json_agg(row_to_json(summed)) from summed),
      'said', (select json_agg(json_build_object('col', col, 'key', key, 'many', many) order by col, place)
                 from counted where place <= ${MOST_SAID}),
      'bins', (select json_agg(row_to_json(binned)) from binned)
    ) as read
    from windowed w`.execute(k)
  const { read } = rows[0]!
  const facts = (read.summed ?? []).map((one): ColumnFacts => {
    const bins = Array.from({ length: BINS }, () => 0)
    // where all of them say the same there is one place on the scale to be
    for (const { col, bin, many } of read.bins ?? []) if (col === one.col) bins[bin ?? 0] = many
    return {
      column: one.col,
      filled: one.filled,
      blank: one.blank,
      kinds: one.kinds,
      values: (read.said ?? [])
        .filter(({ col }) => col === one.col)
        .map(({ key, many }) => ({ key, many })),
      scale:
        one.least === null || one.most === null || one.quarters === null
          ? null
          : {
              least: one.least,
              quarter: one.quarters[0]!,
              middle: one.quarters[1]!,
              threeQuarters: one.quarters[2]!,
              most: one.most,
              bins,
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
    units: read.units ?? [],
    facts,
  }
}
