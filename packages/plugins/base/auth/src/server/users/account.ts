import { Effect } from 'effect'
import { translateConstraints } from '@qualy/plugin-database/server/constraints'
import type { Principal } from '@qualy/rbac-contract'
import { UserCreated, UserUpdated } from '../../actions.ts'
import { actorOf } from '../audit-actor.ts'
import { retireChallenges } from '../email-flows/challenges.ts'
import {
  businessNoConstraints,
  emailConstraints,
  GrantIncompatible,
  SystemAccountProtected,
  UserConflict,
  UserEmailConflict,
  UserTypeDisabled,
} from '../errors.ts'
import { requireReauthenticated } from '../reauthentication.ts'
import type { UsersAuthority } from './authority.ts'
import type { UsersDeps } from './deps.ts'
import { credentialAtDoorsOf, deleteSessionsAtDoors, deleteUserSessions } from './doors.ts'
import { insertUser, storedEmail, updateUser } from './writes.ts'

// A person's account: made, and changed. Where they stand, whether they are in
// service and their deletion are changes of however many people (`changing.ts`).

export const makeUserAccounts = (
  deps: UsersDeps,
  {
    write,
    manages,
    administered,
    requireAccount,
    requireVersion,
    requireType,
    mayAssignType,
    requirePlacement,
    requireOrgNode,
  }: UsersAuthority,
) => {
  const { rbac, guardDemo, audit, drivers } = deps

  return {
    create: Effect.fn('Iam.users.create')(function* (
      tenantId: string,
      input: {
        displayName: string
        userTypeId: string
        primaryOrgNodeId: string
        businessNo?: string
        email?: string
      },
      as: Principal,
    ) {
      const email = yield* storedEmail(input.email ?? null)
      return yield* write(tenantId, () =>
        Effect.gen(function* () {
          // authority follows the node the user will stand on
          yield* manages(as, input.primaryOrgNodeId)
          const type = yield* requireType(tenantId, input.userTypeId)
          if (!type.enabled) return yield* new UserTypeDisabled()
          yield* mayAssignType(type)
          yield* requireOrgNode(tenantId, input.primaryOrgNodeId)
          yield* requirePlacement(tenantId, type.id, input.primaryOrgNodeId)
          const created = yield* insertUser({
            tenantId,
            displayName: input.displayName,
            userTypeId: type.id,
            primaryOrgNodeId: input.primaryOrgNodeId,
            businessNo: input.businessNo ?? null,
            email,
          })
          yield* audit.record(UserCreated, {
            tenantId,
            actor: yield* actorOf(tenantId, as),
            target: { id: created.id, label: input.displayName },
            details: { userTypeId: type.id, orgNodeId: input.primaryOrgNodeId },
          })
          return created.id
          // the business-number and email indexes are only reachable from
          // the two statements that write them, so their translation lives
          // with them
        }).pipe(
          translateConstraints<UserConflict | UserEmailConflict>({
            ...businessNoConstraints,
            ...emailConstraints,
          }),
        ),
      )
    }),

    /**
     * Changing someone's type is the cross-domain case.
     *
     * It has to stay compatible with the grants they already hold, and it must
     * not take away the tenant's last way in.
     *
     * Answers the proven address the person just left, when there is one,
     * for the caller to tell once this has committed; and whether anybody
     * was signed out with it.
     */
    update: Effect.fn('Iam.users.update')(function* (
      tenantId: string,
      userId: string,
      input: {
        displayName?: string
        userTypeId?: string
        /** null takes the number away */
        businessNo?: string | null
        email?: string | null
      },
      expectedVersion: number,
      as: Principal,
    ) {
      const email = input.email === undefined ? undefined : yield* storedEmail(input.email)
      return yield* write(tenantId, () =>
        Effect.gen(function* () {
          // authority first: somebody without it learns nothing of the
          // person's existence, history or kind from how they are refused
          const user = yield* administered(tenantId, userId, as)
          // a demo account's address is how it signs in; it stays what it is
          if (input.email !== undefined) yield* guardDemo(tenantId, userId)
          yield* requireVersion(user, expectedVersion)
          // an address or a number restated unchanged is not a change: it
          // must not throw away the proof the person already gave for it
          const fields = {
            ...input,
            email: email === undefined || email === user.email ? undefined : email,
            businessNo:
              input.businessNo === undefined || input.businessNo === user.businessNo
                ? undefined
                : input.businessNo,
          }
          const doors = (yield* drivers.all).map(({ driver }) => driver)
          const findingBy = (field: 'email' | 'businessNo') =>
            doors.filter(
              (driver) =>
                driver.resolution.mode === 'user-field' && driver.resolution.field === field,
            )
          // The recovery account's way in is provisioned with it and not
          // edited from a screen: not its address, which is how the tenant
          // gets back in, and not its business number, which a door finds
          // people by. Whether such a door is assembled today does not
          // matter: one enabled later would let in whoever the number
          // written now belongs to.
          if (user.isSystem && (fields.email !== undefined || fields.businessNo !== undefined)) {
            return yield* new SystemAccountProtected()
          }
          const changingType =
            fields.userTypeId !== undefined && fields.userTypeId !== user.userTypeId
          // The names a door finds somebody by, and the type that decides
          // which doors admit them, are their account rather than their
          // record: a name is not.
          if (fields.email !== undefined || fields.businessNo !== undefined || changingType) {
            yield* requireAccount(tenantId, user.id, as)
          }
          // Moving one's own address or number from the administration
          // screens is the same step as moving it from one's own page: the
          // session in hand shows it is its owner's first.
          if (
            user.id === as.userId &&
            (fields.email !== undefined || fields.businessNo !== undefined)
          ) {
            yield* requireReauthenticated(tenantId, as.sessionId)
          }
          if (changingType) {
            if (user.isSystem) return yield* new SystemAccountProtected()
            const type = yield* requireType(tenantId, fields.userTypeId!)
            if (!type.enabled) return yield* new UserTypeDisabled()
            yield* mayAssignType(type)
            // the new type must also permit where this person already stands
            yield* requirePlacement(tenantId, type.id, user.primaryOrgNodeId!)
            // asked of rbac rather than read here: these are its tables, and
            // it answers on this transaction because the connection is in the
            // fiber
            const blocking = yield* rbac.grantsBlockingUserType(tenantId, user.id, type.id)
            if (blocking > 0) return yield* new GrantIncompatible({ grantCount: blocking })
          }
          yield* updateUser(tenantId, user.id, fields)
          // A field a door finds people by is a name somebody signs in under.
          // Whoever proved themselves under the old one keeps no session: if
          // it changed because it was never theirs, or stopped being theirs,
          // whoever it named must not ride in on what it opened.
          let signedOut = 0
          for (const field of ['email', 'businessNo'] as const) {
            if (fields[field] === undefined) continue
            const finding = findingBy(field)
            // a door that keeps a credential let in only whoever held one
            const proving = finding.filter((driver) => driver.binding !== undefined)
            // a door that keeps nothing took the field itself as the proof
            const trusting = finding.filter((driver) => driver.binding === undefined)
            if (
              yield* credentialAtDoorsOf(
                tenantId,
                user.id,
                proving.map((driver) => driver.type),
              )
            ) {
              signedOut += yield* deleteUserSessions(tenantId, user.id)
            } else {
              signedOut += yield* deleteSessionsAtDoors(
                tenantId,
                user.id,
                trusting.map((driver) => driver.type),
              )
            }
          }
          if (fields.email !== undefined) {
            // a link already sent went to the old address, or proves it:
            // either way it no longer speaks for this person
            yield* retireChallenges(tenantId, user.id, ['verify', 'reset', 'change'])
          }
          yield* audit.record(UserUpdated, {
            tenantId,
            actor: yield* actorOf(tenantId, as),
            target: { id: user.id, label: user.displayName },
            details: {
              changes: (['displayName', 'userTypeId', 'businessNo', 'email'] as const)
                .filter((field) => fields[field] !== undefined)
                .map((field) => ({ field, from: null, to: null })),
            },
          })
          // a type change can move the last administrator onto a type that
          // cannot sign in at all
          if (changingType) yield* rbac.assertTenantKeepsAdministrator(tenantId)
          // the address they had proven is where somebody who did not ask
          // for this finds out
          const left =
            fields.email !== undefined && user.email !== null && user.emailVerifiedAt !== null
              ? { to: user.email, signedOut: signedOut > 0 }
              : undefined
          return { addressLeft: left }
        }).pipe(
          translateConstraints<UserConflict | UserEmailConflict>({
            ...businessNoConstraints,
            ...emailConstraints,
          }),
        ),
      )
    }),
  }
}
