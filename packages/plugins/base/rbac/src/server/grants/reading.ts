import { Effect } from 'effect'
import { pageWindow } from '@qualy/api-kit/schema'
import { userDisplayName } from '../db.ts'
import type { GrantAuthority } from './authority.ts'
import type { GrantsDeps } from './deps.ts'
import { dutiesOver, grantRows, type GrantScope } from './rows.ts'

// The grants somebody may see.

export const makeGrantReading = (deps: GrantsDeps, { grantReach }: GrantAuthority) => {
  const { withDb } = deps

  return {
    /** the grants the caller may see, with whether they may change each one */
    list: (
      tenantId: string,
      filter: { userId?: string; orgNodeId?: string; under?: string; roleId?: string },
      scope: GrantScope,
      page?: { after?: string; limit: number },
    ) =>
      withDb(
        grantRows(tenantId, filter, scope, page).pipe(
          Effect.map((found) => found.rows),
          Effect.orDie,
        ),
      ),

    /**
     * What one person holds right now, for their own account page.
     *
     * Their own authority does not decide what they may see here - somebody
     * with no read permission at all still holds roles, and is owed the
     * sight of them. Only roles that confer something: every decision reads a disabled
     * role as holding nothing, so listing it with its permissions told its
     * holder they could do what every check would then refuse.
     */
    held: (tenantId: string, userId: string) =>
      withDb(
        grantRows(tenantId, { userId, activeRoles: true }, undefined, undefined).pipe(
          // read without an actor's scope, which would mark every row as one
          // the reader may revoke: seeing one's own roles is not managing them
          Effect.map((found) => found.rows.map((row) => ({ ...row, manageable: false }))),
          Effect.orDie,
        ),
      ),

    /** the same grants by page number, with how many there are in all */
    page: (
      tenantId: string,
      filter: {
        userId?: string
        orgNodeId?: string
        under?: string
        roleId?: string
        search?: string
      },
      scope: GrantScope,
      page: { page: number; limit: number },
    ) =>
      withDb(
        Effect.gen(function* () {
          const counted = yield* grantRows(tenantId, filter, scope, { limit: 0, count: true })
          const window = pageWindow(page.page, page.limit, counted.total ?? 0)
          const found = yield* grantRows(tenantId, filter, scope, {
            offset: window.offset,
            limit: page.limit,
          })
          return { rows: found.rows, total: counted.total ?? 0, page: window.page }
        }).pipe(Effect.orDie),
      ),

    /** the duties that reach one unit, an office at a place to each, with a few who hold it */
    over: (tenantId: string, orgNodeId: string, scope: GrantScope) =>
      withDb(
        dutiesOver(tenantId, orgNodeId, scope).pipe(
          Effect.map((rows) => {
            const duties = new Map<
              string,
              {
                role: { id: string; name: string }
                unit: { id: string; name: string }
                holders: { userId: string; displayName: string }[]
                total: number
              }
            >()
            for (const row of rows) {
              const key = `${row.at} ${row.role}`
              const duty = duties.get(key) ?? {
                role: { id: row.role, name: row.office },
                unit: { id: row.at, name: row.place },
                holders: [],
                total: Number(row.many),
              }
              duty.holders.push({ userId: row.holder, displayName: row.called })
              duties.set(key, duty)
            }
            return [...duties.values()]
          }),
          Effect.orDie,
        ),
      ),

    /** whether the caller administers grants of this reach there, said rather than refused */
    reach: grantReach,

    /**
     * Who a grant would go to, by name, for the one question asked again
     * before giving it. Asked only of a caller already told the place is
     * within their reach, which is the caller the write itself would name
     * the person to.
     */
    holder: (tenantId: string, userId: string) =>
      withDb(userDisplayName(tenantId, userId).pipe(Effect.orDie)),
  }
}
