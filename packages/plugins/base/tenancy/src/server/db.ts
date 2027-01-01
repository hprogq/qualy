import { Effect } from 'effect'
import { sql } from 'kysely'
import { Db } from '@qualy/plugin-database/plugin'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { entities } from '../db/entities.ts'

// The institutions themselves, and the record of what was done to them.

const db = Db.scope([...orgEntities, ...entities] as const)

export interface Institution {
  readonly id: string
  readonly slug: string
  readonly name: string
  readonly enabled: boolean
  readonly listed: boolean
  readonly expiresAt: Date | null
  readonly createdAt: Date
}

const columns = ['id', 'slug', 'name', 'enabled', 'listed', 'expiresAt', 'createdAt'] as const

const toInstitution = (row: {
  id: string
  slug: string
  name: string
  enabled: boolean
  listed: boolean
  expiresAt: unknown
  createdAt: unknown
}): Institution => ({
  ...row,
  expiresAt: row.expiresAt == null ? null : new Date(row.expiresAt as Date),
  createdAt: new Date(row.createdAt as Date),
})

export const allInstitutions = db
  .query((k) => k.selectFrom('Tenant').select(columns).orderBy('slug').execute())
  .pipe(
    Effect.orDie,
    Effect.map((rows) => rows.map(toInstitution)),
  )

/** one of them, held until the surrounding transaction ends when it is to be changed */
export const institutionBySlug = (slug: string, hold = false) =>
  db
    .query((k) =>
      k
        .selectFrom('Tenant')
        .select(columns)
        .where('slug', '=', slug)
        .$if(hold, (q) => q.forUpdate())
        .executeTakeFirst(),
    )
    .pipe(
      Effect.orDie,
      Effect.map((row) => (row === undefined ? undefined : toInstitution(row))),
    )

/** how many others go by this name, which nothing forbids */
export const namesakes = (name: string, exceptId?: string) =>
  db
    .query((k) =>
      k
        .selectFrom('Tenant')
        .select('slug')
        .where('name', '=', name)
        .$if(exceptId !== undefined, (q) => q.where('id', '<>', exceptId!))
        .orderBy('slug')
        .execute(),
    )
    .pipe(
      Effect.orDie,
      Effect.map((rows) => rows.map(({ slug }) => slug)),
    )

export const insertInstitution = (input: {
  slug: string
  name: string
  listed: boolean
  expiresAt: Date | null
}) =>
  db
    .query((k) =>
      k
        .insertInto('Tenant')
        // nobody can sign in to it before somebody has looked at what was made
        .values({ ...input, enabled: false })
        .returning(columns)
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.orDie, Effect.map(toInstitution))

export const updateInstitution = (
  id: string,
  fields: Partial<Pick<Institution, 'slug' | 'name' | 'enabled' | 'listed' | 'expiresAt'>>,
) =>
  db
    .query((k) =>
      k
        .updateTable('Tenant')
        .set({ ...fields, updatedAt: sql<Date>`now()` })
        .where('id', '=', id)
        .execute(),
    )
    .pipe(Effect.orDie, Effect.asVoid)

/** takes an institution and everything that hangs on it away */
export const deleteInstitution = (id: string) =>
  db.query((k) => k.deleteFrom('Tenant').where('id', '=', id).execute()).pipe(Effect.orDie)

export interface Operation {
  readonly at: Date
  readonly slug: string
  readonly command: string
  readonly details: string
  readonly operator: string
}

export const recordOperation = (operation: {
  tenantId: string
  slug: string
  command: string
  details: string
  operator: string
}) =>
  db
    .query((k) => k.insertInto('TenantOperation').values(operation).execute())
    .pipe(Effect.orDie, Effect.asVoid)

/** whatever was done to an institution that ever had this slug, whichever it has by now */
const concerning = (slug: string | undefined) =>
  slug === undefined
    ? sql<boolean>`true`
    : sql<boolean>`tenant_id in (select tenant_id from tenant_operations where slug = ${slug})`

export const countOperations = (slug: string | undefined) =>
  db
    .query((k) =>
      k
        .selectFrom('TenantOperation')
        .select((eb) => eb.fn.countAll<string>().as('n'))
        .where(concerning(slug))
        .executeTakeFirstOrThrow(),
    )
    .pipe(
      Effect.orDie,
      Effect.map(({ n }) => Number(n)),
    )

/** the newest first */
export const operationsPage = (
  slug: string | undefined,
  window: { readonly offset: number; readonly limit: number },
) =>
  db
    .query((k) =>
      k
        .selectFrom('TenantOperation')
        .select(['at', 'slug', 'command', 'details', 'operator'])
        .where(concerning(slug))
        .orderBy('id', 'desc')
        .limit(window.limit)
        .offset(window.offset)
        .execute(),
    )
    .pipe(
      Effect.orDie,
      Effect.map((rows) =>
        rows.map((row): Operation => ({ ...row, at: new Date(row.at as never) })),
      ),
    )
