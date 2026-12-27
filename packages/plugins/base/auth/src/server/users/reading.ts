import { Effect } from 'effect'
import { pageWindow } from '@qualy/api-kit/schema'
import type { Principal } from '@qualy/rbac-contract'
import { UserNotFound } from '../errors.ts'
import { preferredLocaleOf } from '../locale.ts'
import { iconOf } from '../login-icons.ts'
import type { UsersAuthority } from './authority.ts'
import type { UsersDeps } from './deps.ts'
import { entrancesOf, lastSignInOf } from './doors.ts'
import {
  ancestryOf,
  typesToGive,
  headcountsWithin,
  listUsers,
  oneUser,
  orgTypesOf,
  placeableNodes,
  placementPolicyOf,
} from './rows.ts'

// People read by whoever administers them.

export const makeUserReading = (
  deps: UsersDeps,
  { administersAccount, scopes, readable, bound }: UsersAuthority,
) => {
  const { rbac, drivers } = deps

  return {
    list: bound(
      Effect.fn('Iam.users.list')(function* (
        principal: Principal,
        input: {
          orgNodeId: string
          scope: 'self' | 'subtree'
          status?: 'active' | 'disabled'
          search?: string
          userTypeId?: string
          after?: readonly string[]
          limit: number
        },
      ) {
        const held = yield* scopes(principal)
        if (!readable(held)) return []
        return (yield* listUsers(principal.tenantId, held, input).pipe(Effect.orDie)).items
      }),
    ),

    /** the same list by page number, with how many there are in all */
    page: bound(
      Effect.fn('Iam.users.page')(function* (
        principal: Principal,
        input: {
          orgNodeId: string
          scope: 'self' | 'subtree'
          status?: 'active' | 'disabled'
          search?: string
          userTypeId?: string
          page: number
          limit: number
        },
      ) {
        const held = yield* scopes(principal)
        if (!readable(held)) return { items: [], total: 0, page: 1 }
        // the count decides where the window may start: a page past the end
        // is the last page, not an empty screen
        const counted = yield* listUsers(principal.tenantId, held, { ...input, count: true }).pipe(
          Effect.orDie,
        )
        const window = pageWindow(input.page, input.limit, counted.total ?? 0)
        const found = yield* listUsers(principal.tenantId, held, {
          ...input,
          offset: window.offset,
        }).pipe(Effect.orDie)
        return { items: found.items, total: counted.total ?? 0, page: window.page }
      }),
    ),

    get: bound(
      Effect.fn('Iam.users.get')(function* (principal: Principal, userId: string) {
        const held = yield* scopes(principal)
        const row = yield* oneUser(principal.tenantId, userId, held).pipe(Effect.orDie)
        // not-found and not-readable are indistinguishable on purpose
        if (!row) return yield* new UserNotFound()
        return row
      }),
    ),

    /**
     * One person as somebody who does not know them reads it: where they
     * stand, spelled out from the top, and what they have been given.
     *
     * Behind the same read authority as the person themselves - it says more
     * about them, not less - and the duties come from whoever owns them.
     */
    detail: bound(
      Effect.fn('Iam.users.detail')(function* (principal: Principal, userId: string) {
        const held = yield* scopes(principal)
        const row = yield* oneUser(principal.tenantId, userId, held).pipe(Effect.orDie)
        if (!row) return yield* new UserNotFound()
        const [orgPath, roles, lastSignInAt, rule, account, preferredLocale] = yield* Effect.all([
          ancestryOf(principal.tenantId, row.primaryOrgNodeId, held.read).pipe(Effect.orDie),
          rbac.listUserRoles(principal.tenantId, userId, held.read),
          lastSignInOf(principal.tenantId, userId).pipe(Effect.orDie),
          placementPolicyOf(principal.tenantId, row.userTypeId).pipe(Effect.orDie),
          row.manageable === true
            ? administersAccount(principal.tenantId, userId, principal)
            : Effect.succeed(false),
          preferredLocaleOf(principal.tenantId, userId).pipe(Effect.orDie),
        ])
        // the type is joined in the read above, so a missing rule is a row
        // that vanished in between; it may stand nowhere new
        const placement =
          rule === undefined
            ? ({ mode: 'allow-list', orgTypeIds: [] } as const)
            : rule.isSystem
              ? ({ mode: 'tenant-root' } as const)
              : rule.placementMode === 'allow-list'
                ? ({ mode: 'allow-list', orgTypeIds: rule.allowedOrgTypeIds } as const)
                : ({ mode: 'unrestricted' } as const)
        return {
          user: row,
          orgPath,
          placement,
          roles,
          lastSignInAt,
          accountManageable: account,
          preferredLocale: preferredLocale ?? null,
        }
      }),
    ),

    /**
     * Every door as it stands for one person: how the door finds them, what
     * may be written for them, and the live binding when there is one.
     *
     * Behind the person's read authority; `manageable` is asked separately,
     * because reading somebody and administering their account are two
     * questions: the second also needs everything they hold to be authority
     * the caller could grant. A door whose driver is not in this assembly
     * says nothing about either.
     */
    entrances: bound(
      Effect.fn('Iam.users.entrances')(function* (principal: Principal, userId: string) {
        const held = yield* scopes(principal)
        const row = yield* oneUser(principal.tenantId, userId, held).pipe(Effect.orDie)
        if (!row) return yield* new UserNotFound()
        const found = yield* entrancesOf(principal.tenantId, userId, row.userTypeId).pipe(
          Effect.orDie,
        )
        const entrances = yield* Effect.forEach(found, (entrance) =>
          Effect.map(drivers.forType(entrance.type), (registered) => ({
            ...entrance,
            icon: iconOf(entrance.icon, registered?.driver.icon),
            resolution: registered?.driver.resolution,
            binding: registered?.driver.binding,
          })),
        )
        return {
          entrances,
          manageable:
            row.manageable === true &&
            (yield* administersAccount(principal.tenantId, userId, principal)),
        }
      }),
    ),

    /** how many people stand at each unit; null where the caller may read nobody anywhere */
    headcounts: bound(
      Effect.fn('Iam.users.headcounts')(function* (principal: Principal) {
        const held = yield* scopes(principal)
        if (!readable(held)) return null
        const rows = yield* headcountsWithin(principal.tenantId, held.read).pipe(Effect.orDie)
        return new Map(rows.map((row) => [row.nodeId, row.count]))
      }),
    ),

    /**
     * Where the caller may administer users, and which types they may hand out.
     *
     * One call, so the screen needs no permission but its own: making it also
     * carry the org-tree and user-type read permissions would sit a legitimate
     * org administrator in front of an empty picker.
     */
    options: bound(
      Effect.fn('Iam.users.options')(function* (
        principal: Principal,
        search: string | undefined,
        limit: number,
      ) {
        const held = yield* scopes(principal)
        if (!readable(held)) {
          return { nodes: [], truncated: false, orgTypes: [], userTypes: [] }
        }
        const nodes = yield* placeableNodes(principal.tenantId, held, search, limit).pipe(
          Effect.orDie,
        )
        const userTypes = yield* typesToGive(principal.tenantId).pipe(Effect.orDie)
        const orgTypes = yield* orgTypesOf(principal.tenantId).pipe(Effect.orDie)
        return {
          nodes: nodes.slice(0, limit).map((row) => ({
            orgNodeId: row.id,
            name: row.name,
            sortOrder: row.sortOrder,
            // a parent outside the caller's reach is not named: the tree they
            // are shown starts where their authority does
            parentId: nodes.some((other) => other.id === row.parentId) ? row.parentId : null,
            depth: row.depth,
            orgTypeId: row.orgTypeId,
            userCount: row.userCount,
            manageable: row.manageable,
          })),
          // a picker that quietly showed the first five hundred of a large tree
          // looked complete; saying so lets the screen ask for a search instead
          truncated: nodes.length > limit,
          orgTypes: orgTypes.map((row) => ({ id: row.id, name: row.name })),
          userTypes: userTypes.map((row) => ({
            id: row.id,
            code: row.code,
            name: row.name,
            placementPolicy:
              row.placementMode === 'allow-list'
                ? { mode: 'allow-list' as const, orgTypeIds: row.allowedOrgTypeIds }
                : { mode: 'unrestricted' as const },
          })),
        }
      }),
    ),
  }
}
