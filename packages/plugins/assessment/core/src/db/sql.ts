import { Db, type ScopedKysely } from '@qualy/plugin-database/plugin'
import { entities as authEntities } from '@qualy/plugin-auth/db'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { entities as rbacEntities } from '@qualy/plugin-rbac/db'
import { sql, type Expression, type Kysely } from 'kysely'
import { entities } from './entities.ts'

// What every query of this domain is written with: the tables it may reach,
// and the few things PostgreSQL has a spelling for and the builder has not.
//
// Its own tables plus org's, auth's and rbac's, because the roster freezes org
// positions, enrolls auth users, and the chain precheck and stage membership
// join role grants; the descriptor declares database dependencies on all three.
//
// Instants cross this boundary as epoch milliseconds, extracted in sql: the
// engine reasons in numbers, and the driver's string format for timestamptz
// is not a contract worth parsing.

const closure = [...orgEntities, ...authEntities, ...rbacEntities, ...entities] as const

export const db = Db.scope(closure)

/** the tables the closure names, for a predicate that builds its own subquery */
export type Schema = ScopedKysely<typeof closure> extends Kysely<infer Tables> ? Tables : never

/** a timestamptz column as epoch milliseconds, exact at our precision */
export const epoch = (column: string) =>
  sql<number | null>`(extract(epoch from ${sql.ref(column)}) * 1000)::float8`

/**
 * An instant as the row hands it over, normalized to epoch milliseconds.
 *
 * The scoped kysely hydrates result columns through the entity metadata, so
 * an epoch alias that happens to share a datetime property's name comes back
 * as a Date - handing that to the engine turned addition into string
 * concatenation. Normalizing here keeps the numeric contract honest whatever
 * the hydration does.
 */
export const msOrNull = (value: unknown): number | null =>
  value == null ? null : value instanceof Date ? value.getTime() : Number(value)

/** the same, for a column that is never null */
export const msOf = (value: unknown): number => msOrNull(value) ?? 0

/** an epoch-millisecond instant as a bindable timestamptz value */
export const instant = (ms: number) => sql<Date>`to_timestamp(${ms} / 1000.0)`

/** an instant as the ISO text the wire carries, on the server's own clock */
export const isoUtc = (at: Expression<Date | null>) =>
  sql<string>`to_char(${at} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`

export const jsonb = <T = unknown>(value: unknown) => sql<T>`${JSON.stringify(value)}::jsonb`

/** a text path as the ltree column it is written to */
export const ltree = (path: string | null) => sql<string | null>`${path}::ltree`

/** a bound list of ids as the uuid[] = any() compares against */
export const uuids = (ids: readonly string[]) => sql<string[]>`${[...ids]}::uuid[]`
