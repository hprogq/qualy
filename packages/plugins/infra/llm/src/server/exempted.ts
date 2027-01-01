import { Effect } from 'effect'
import { sql } from 'kysely'
import { encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { cursorUnusable, pageSize } from '@qualy/api-kit/schema'
import { Db } from '@qualy/plugin-database/plugin'
import { entities as auth } from '@qualy/plugin-auth/db'
import { entities } from '../db/entities.ts'

// The people no limit of their own holds, as an administrator let them: who
// they are, since when, and who did it. Whoever is not in the directory any
// more is not in the list either.

const db = Db.scope([...auth, ...entities] as const)
const page = 'llm.exempted'

export const nameOf = (tenantId: string, userId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('User')
        .select('displayName')
        .where('tenantId', '=', tenantId)
        .where('id', '=', userId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row?.displayName))

export const exemptedIn = Effect.fnUntraced(function* (
  tenantId: string,
  input: { readonly cursor?: string | undefined; readonly limit?: string | undefined },
) {
  const after = readQueryCursor(input.cursor, page, ['timestamp', 'uuid'])
  if (after === null) return yield* cursorUnusable()
  const size = pageSize(input.limit, 20)
  const rows = yield* db.query((k) => {
    const query = k
      .selectFrom('LlmPersonExemption as e')
      .innerJoin('User as u', (j) =>
        j.onRef('u.id', '=', 'e.userId').onRef('u.tenantId', '=', 'e.tenantId'),
      )
      .leftJoin('User as g', (j) =>
        j.onRef('g.id', '=', 'e.grantedBy').onRef('g.tenantId', '=', 'e.tenantId'),
      )
      .where('e.tenantId', '=', tenantId)
      .select(['u.id', 'u.displayName', 'u.businessNo', 'e.grantedAt', 'e.grantedBy'])
      .select('g.displayName as granter')
    return (
      after
        ? query.where(
            sql<boolean>`(e.granted_at, e.user_id) < (${new Date(after[0]!)}::timestamptz, ${after[1]}::uuid)`,
          )
        : query
    )
      .orderBy('e.grantedAt', 'desc')
      .orderBy('e.userId', 'desc')
      .limit(size + 1)
      .execute()
  })
  const items = rows.slice(0, size).map((row) => ({
    id: row.id,
    displayName: row.displayName,
    businessNo: row.businessNo,
    since: new Date(row.grantedAt).toISOString(),
    by: row.granter ?? row.grantedBy,
  }))
  const last = items.at(-1)
  return {
    items,
    nextCursor: last && rows.length > size ? encodeQueryCursor(page, [last.since, last.id]) : null,
  }
})
