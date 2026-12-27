import { type RawBuilder, sql } from 'kysely'
import type { ScopedKysely } from '@qualy/plugin-database/plugin'
import { MOVED, movedColumn, type Narrowing, type TableOrder } from '@qualy/table'
import {
  type FoundColumns,
  readTable,
  type StandingColumn,
  type TablePage,
} from '@qualy/table/read'
import { uuids } from '../db/sql.ts'
import type { FieldColumn } from './columns.ts'

export type { Placed, StandingColumn, TablePage, TableRow } from '@qualy/table/read'

// A page of a table of claims (`@qualy/table/read`), whose columns are the
// fields of the question the claims are filed under besides the ones every
// claim has.
//
// A field a claim was determined under says what it was determined as, and
// where that is something else than was filed the row says both, and says so
// in a column of its own (`movedColumn`) the table can be narrowed by.

type Query = ScopedKysely<never>

export interface ClaimsRequest {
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

const AMOUNT = sql.lit('^-?[0-9]+([.][0-9]+)?$')
const DAY = sql.lit('^[0-9]{4}-[0-9]{2}-[0-9]{2}$')

/** what the claims say in the fields of their question, whichever version of it they were filed under */
const answersIn = (fields: readonly FieldColumn[]): FoundColumns => {
  const placesOf = (kept: 'held' | 'judged') =>
    fields.flatMap((field) => field[kept].map((one) => ({ ...one, key: field.key })))
  const held = placesOf('held')
  const judged = placesOf('judged')
  const judging = judged.length > 0
  return {
    columns: fields.map(({ key, kind, options }) => ({
      key,
      kind,
      ...(kind === 'choice' ? { options: options.map(({ value }) => value) } : {}),
    })),
    before: sql`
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
        from rows_ b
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
    ),`,
    lines: sql`
      select id, col, said,
             case when kind = 'number' and said ~ ${AMOUNT} then said::float8
                  when kind = 'date' and said ~ ${DAY}
                    then (said::date - date '1970-01-01')::float8 end as size,
             null::text as rank, was
        from answered
      union all
      select id, ${movedColumn('')}::text || col, ${MOVED}::text, null, null, null
        from answered where was is not null`,
  }
}

export const readClaimsTable = (
  k: Query,
  { claims, fields, told, under, ...asked }: ClaimsRequest,
): Promise<TablePage> =>
  readTable(k, {
    ...asked,
    rows: claims,
    found: answersIn(fields),
    told: [...fields.map(({ key }) => key), ...(told ?? [])],
    under: under === null ? null : sql<boolean>`place = any(${under}::ltree[])`,
  })
