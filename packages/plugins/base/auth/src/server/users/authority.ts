import { Effect } from 'effect'
import type { AuditActor } from '@qualy/audit-contract'
import { transaction } from '@qualy/plugin-database/server'
import { translateConstraints } from '@qualy/plugin-database/server/constraints'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { UserDeleted } from '../../actions.ts'
import { lockTenant, userTypeGuard } from '../db.ts'
import { retireChallenges } from '../email-flows/challenges.ts'
import {
  PlacementNotAllowed,
  userConstraints,
  UserPlacementNotFound,
  UserTypeNotFound,
  UserVersionConflict,
} from '../errors.ts'
import { placementAllowed } from '../placement.ts'
import type { UsersDeps } from './deps.ts'
import { deleteUserSessions, revokeUserBindings } from './doors.ts'
import { type GuardRow, orgNodeExists, type TypeRow, userGuard } from './rows.ts'
import { markUserDeleted } from './writes.ts'

// Who may change whom, decided on the locked connection of the write itself.

/** the one reason every write gives somebody who does not administer the person */
const NOT_ADMINISTERED = 'not allowed to administer users at this node'

export const makeUsersAuthority = (deps: UsersDeps) => {
  const { rbac, audit, withDb } = deps

  const write = <A, E, R>(tenantId: string, body: () => Effect.Effect<A, E, R>) =>
    withDb(
      transaction(
        Effect.gen(function* () {
          yield* lockTenant(tenantId)
          return yield* body()
        }),
      ),
    ).pipe(
      translateConstraints(userConstraints),
      Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
    )

  /**
   * The locked transaction for a lifecycle write: it changes a person's
   * state, never where they stand, so the placement constraint is not
   * reachable and not among what it may answer.
   */
  const writeState = <A, E, R>(tenantId: string, body: () => Effect.Effect<A, E, R>) =>
    withDb(
      transaction(
        Effect.gen(function* () {
          yield* lockTenant(tenantId)
          return yield* body()
        }),
      ),
    ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))

  /**
   * The same locked transaction for a write that touches no row of `users`:
   * the placement constraint cannot be reached from a binding, so it is not
   * translated here and does not appear among what these writes may answer.
   */
  const writeBinding = <A, E, R>(tenantId: string, body: () => Effect.Effect<A, E, R>) =>
    withDb(
      transaction(
        Effect.gen(function* () {
          yield* lockTenant(tenantId)
          return yield* body()
        }),
      ),
    )

  /** authority over somebody's record is authority over the node they stand at */
  const manages = Effect.fn('Iam.users.manages')(function* (as: Principal, orgNodeId: string) {
    if (!(yield* rbac.canAt(as, 'auth.user.manage', orgNodeId))) {
      return yield* new AccessDenied({ reason: NOT_ADMINISTERED })
    }
  })

  /**
   * A living person the caller administers, and one refusal for anybody else.
   *
   * An id that names nobody, somebody deleted and somebody out of reach all
   * answer the same: a write is no more a way to learn whether a person
   * exists than a read is.
   */
  const administered = Effect.fn('Iam.users.administered')(function* (
    tenantId: string,
    userId: string,
    as: Principal,
  ) {
    const row = yield* userGuard(tenantId, userId)
    if (!row) return yield* new AccessDenied({ reason: NOT_ADMINISTERED })
    yield* manages(as, row.primaryOrgNodeId!)
    return row
  })

  /**
   * Whether the caller may administer this person's account and not only
   * their record: their ways in, the names a door finds them by, their type,
   * whether they are in service, where they stand, their deletion.
   *
   * Everything the person holds must be authority the caller could grant
   * them now (ruled 2026-09-25), asked of rbac, which owns that answer.
   * One's own account is one's own. Asked on the caller's transaction.
   */
  const administersAccount = Effect.fn('Iam.users.administersAccount')(function* (
    tenantId: string,
    userId: string,
    as: Principal,
  ) {
    if (as.userId === userId) return true
    return yield* rbac.mayConferHoldings({ tenantId, actor: as, userId })
  })

  const requireAccount = Effect.fn('Iam.users.requireAccount')(function* (
    tenantId: string,
    userId: string,
    as: Principal,
  ) {
    if (!(yield* administersAccount(tenantId, userId, as))) {
      return yield* new AccessDenied({
        reason: 'the person holds authority the caller cannot grant',
      })
    }
  })

  /**
   * Takes one person out of the living, with everything that fell with them.
   *
   * Authority falls first, then the ways in, then the sessions, then the
   * person; all of it inside the caller's transaction, so no order is ever
   * observable. The caller has already decided they may; whether the tenant
   * still has an administrator is asked once, after every removal.
   */
  const retire = Effect.fn('Iam.users.retire')(function* (
    tenantId: string,
    user: GuardRow,
    as: Principal,
    actor: AuditActor,
  ) {
    const revokedGrants = yield* rbac.revokeAllGrantsOfUser(tenantId, user.id, as.userId)
    const revokedBindings = yield* revokeUserBindings(tenantId, user.id, as.userId)
    // their sessions go, and every redirect pinned to one goes with them
    const endedSessions = yield* deleteUserSessions(tenantId, user.id)
    yield* retireChallenges(tenantId, user.id, ['verify', 'reset', 'change'])
    yield* markUserDeleted(tenantId, user.id)
    yield* audit.record(UserDeleted, {
      tenantId,
      actor,
      target: { id: user.id, label: user.displayName },
      organizationId: user.primaryOrgNodeId!,
      details: {
        userTypeId: user.userTypeId,
        orgNodeId: user.primaryOrgNodeId,
        revokedGrants,
        revokedBindings,
        endedSessions,
      },
    })
  })

  /** deleting somebody is administering them, and then some */
  const mayDelete = Effect.fn('Iam.users.mayDelete')(function* (as: Principal, orgNodeId: string) {
    yield* manages(as, orgNodeId)
    if (!(yield* rbac.canAt(as, 'auth.user.delete', orgNodeId))) {
      return yield* new AccessDenied({ reason: 'not allowed to delete users here' })
    }
  })

  /**
   * The row moved since the caller read it; they re-read and decide again.
   * A pure compare wears no span: the refusal lands on the operation's own.
   */
  const requireVersion = Effect.fnUntraced(function* (row: GuardRow, expected: number) {
    if (row.version !== expected) return yield* new UserVersionConflict()
  })

  const requireType = Effect.fn('Iam.users.requireType')(function* (
    tenantId: string,
    userTypeId: string,
  ) {
    const row = yield* userTypeGuard(tenantId, userTypeId)
    if (!row) return yield* new UserTypeNotFound()
    return row
  })

  /** a system user type is provisioned, not assigned; pure check, no span */
  const mayAssignType = Effect.fnUntraced(function* (type: TypeRow) {
    if (type.isSystem) {
      return yield* new AccessDenied({ reason: 'a system user type is provisioned, not assigned' })
    }
  })

  const requirePlacement = Effect.fn('Iam.users.requirePlacement')(function* (
    tenantId: string,
    userTypeId: string,
    orgNodeId: string,
  ) {
    const legal = yield* placementAllowed(tenantId, userTypeId, orgNodeId)
    // no row is not the same answer as a refusal: it means there is no such
    // type or node to judge in the first place
    if (legal === undefined) return yield* new UserTypeNotFound()
    if (!legal) return yield* new PlacementNotAllowed()
  })

  const requireOrgNode = Effect.fn('Iam.users.requireOrgNode')(function* (
    tenantId: string,
    orgNodeId: string,
  ) {
    if (!(yield* orgNodeExists(tenantId, orgNodeId))) {
      return yield* new UserPlacementNotFound()
    }
  })

  /**
   * Which users the caller may see, and which they may change.
   *
   * Two permissions, two answers: a read-only administrator gets a screen
   * without buttons rather than buttons that answer 403. Both are resolved
   * once and pushed into the statement, so the page is never assembled and
   * then filtered.
   */
  const scopes = Effect.fn('Iam.users.scopes')(function* (principal: Principal) {
    return {
      read: yield* rbac.listAuthorizedScope(principal, 'auth.user.read'),
      manage: yield* rbac.listAuthorizedScope(principal, 'auth.user.manage'),
    }
  })

  const readable = (scope: { read: { tenantWide: boolean; anchors: readonly unknown[] } }) =>
    scope.read.tenantWide || scope.read.anchors.length > 0

  /** the same effect, with this layer's database supplied */
  const bound =
    <Args extends unknown[], A, E, R>(fn: (...args: Args) => Effect.Effect<A, E, R>) =>
    (...args: Args) =>
      withDb(fn(...args))

  return {
    write,
    writeState,
    writeBinding,
    manages,
    administered,
    administersAccount,
    requireAccount,
    retire,
    mayDelete,
    requireVersion,
    requireType,
    mayAssignType,
    requirePlacement,
    requireOrgNode,
    scopes,
    readable,
    bound,
  }
}

export type UsersAuthority = ReturnType<typeof makeUsersAuthority>
