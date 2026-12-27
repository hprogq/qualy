import { Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { unitsAsRead } from '@qualy/org-contract'
import type { Principal } from '@qualy/rbac-contract'
import { transaction } from '@qualy/plugin-database/server'
import { makeWaysIn } from '../ways-in.ts'
import type { UsersAuthority } from './authority.ts'
import { unitsWithin } from './choosing.ts'
import type { UsersDeps } from './deps.ts'
import { orgTypesOf, typesOfPeople, typesToGive } from './rows.ts'
import { READING } from './table.ts'

// What the page of people knows beside the people: the units the reader sees
// and which of them are theirs to change people at, what kinds of people there
// are and where each may stand, and the doors each comes in by.

export const makePeopleFrame = Effect.fn('Iam.users.makePeopleFrame')(function* (
  { withDb }: UsersDeps,
  { scopes, readable }: UsersAuthority,
) {
  const waysIn = yield* makeWaysIn
  return {
    /** null where the caller may read nobody */
    frame: Effect.fn('Iam.users.frame')(function* (principal: Principal, locale: SupportedLocale) {
      const scope = yield* scopes(principal)
      if (!readable(scope)) return null
      const { tenantId } = principal
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            const mine = new Set((yield* unitsWithin(tenantId, scope.manage)).map(({ id }) => id))
            const given = new Map((yield* typesToGive(tenantId)).map((type) => [type.id, type]))
            return {
              units: unitsAsRead(yield* unitsWithin(tenantId, scope.read), locale).map(
                ({ id, name, parentId, orgTypeId }) => ({
                  id,
                  name,
                  parentId,
                  orgTypeId,
                  manageable: mine.has(id),
                }),
              ),
              orgTypes: yield* orgTypesOf(tenantId),
              userTypes: (yield* typesOfPeople(tenantId)).map(({ id, name }) => {
                const type = given.get(id)
                return {
                  id,
                  name,
                  // in service, and not the platform's own
                  assignable: type !== undefined,
                  stands:
                    type === undefined || type.placementMode === 'unrestricted'
                      ? null
                      : type.allowedOrgTypeIds,
                }
              }),
              ways: (yield* waysIn(tenantId)).map(({ id, name, takes, by }) => ({
                id,
                name,
                takes,
                by,
              })),
            }
          }),
          READING,
        ),
      ).pipe(Effect.orDie)
    }),
  }
})
