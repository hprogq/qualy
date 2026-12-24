import { Db, type ScopedKysely } from '@qualy/plugin-database/plugin'
import { Effect } from 'effect'
import { sql, type Kysely } from 'kysely'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { entities as authEntities } from '@qualy/plugin-auth/db'
import { entities } from '../db/entities.ts'

// The library's queries reach its own four tables plus two neighbours'.
// org because an audience IS a place: a share scope points at a node, and
// deciding who it reaches is a question about the tree it hangs on (and
// tenants anchors the tenant foreign key). auth because a template names
// the person who wrote it, and a display name is theirs to own - read with
// a LEFT JOIN, since authorship carries no foreign key and a template must
// not vanish because its author's row did.

const closure = [...orgEntities, ...authEntities, ...entities] as const

const scope = Db.scope(closure)

/** what a query of this plugin's is written against */
export type Scoped = ScopedKysely<typeof closure>

/**
 * One query of this plugin's. None is written to fail: whatever might stand
 * in its way is found out first, under the locks that keep it so. One that
 * fails all the same is a defect.
 */
export const query = <A>(run: (k: Scoped) => Promise<A>) => Effect.orDie(scope.query(run))

/** a value on its way into a jsonb column; the driver would make a list an array of postgres' own */
export const json = <T>(value: T) => sql<T>`${JSON.stringify(value)}::jsonb`

/** the tables the closure names, for a predicate that builds its own subquery */
export type Schema = Scoped extends Kysely<infer Tables> ? Tables : never
