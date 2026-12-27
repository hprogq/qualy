import { Effect } from 'effect'
import { sql } from 'kysely'
import type { PeopleChange, PeopleChangeEffect } from '@qualy/auth-contract/changes'
import type { Principal } from '@qualy/rbac-contract'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import { UserDisabled, UserEnabled, UserMoved, UserUpdated } from '../../actions.ts'
import { actorOf } from '../audit-actor.ts'
import { db } from '../db.ts'
import { retireChallengesOf } from '../email-flows/challenges.ts'
import { PeopleRefused, type PersonRefusal, UserTypeDisabled } from '../errors.ts'
import { placementAllowed } from '../placement.ts'
import { getsIn, makeWaysIn } from '../ways-in.ts'
import type { UsersAuthority } from './authority.ts'
import type { UsersDeps } from './deps.ts'
import { deleteSessionsOf, sessionsOf } from './doors.ts'
import { type GuardRow, orgNodeName } from './rows.ts'
import { setUsers } from './writes.ts'
import type * as M from '#messages'

// Several people changed at once: to another unit or another type, out of
// service and back, or gone. Each is judged as one is judged alone, all of them
// change or nobody does, and what it comes to is told before.

const m = messageRefs<typeof M>(import.meta.url)

const uuids = (ids: readonly string[]) => sql<string>`any(${[...ids]}::uuid[])`

const peopleAsked = (tenantId: string, userIds: readonly string[]) =>
  db.query((k) =>
    k
      .selectFrom('User as u')
      .innerJoin('UserType as t', (join) =>
        join.onRef('t.tenantId', '=', 'u.tenantId').onRef('t.id', '=', 'u.userTypeId'),
      )
      .innerJoin('OrgNode as n', (join) =>
        join.onRef('n.tenantId', '=', 'u.tenantId').onRef('n.id', '=', 'u.primaryOrgNodeId'),
      )
      .select([
        'u.id',
        'u.displayName',
        'u.email',
        'u.emailVerifiedAt',
        'u.businessNo',
        'u.userTypeId',
        'u.primaryOrgNodeId',
        'u.enabled',
        'u.version',
        't.isSystem',
        't.name as typeName',
        'n.name as unitName',
      ])
      .where('u.tenantId', '=', tenantId)
      .where('u.id', '=', uuids(userIds))
      .where('u.deletedAt', 'is', null)
      .execute(),
  )
type Person = GuardRow & { readonly typeName: string; readonly unitName: string }

/** an answer worked out once for each thing it is asked about */
const once = <A, E, R>(ask: (key: string) => Effect.Effect<A, E, R>) => {
  const known = new Map<string, A>()
  return (key: string): Effect.Effect<A, E, R> => {
    const said = known.get(key)
    return said !== undefined
      ? Effect.succeed(said)
      : Effect.tap(ask(key), (answer) => Effect.sync(() => known.set(key, answer)))
  }
}

export const makePeopleChanging = Effect.fn('Iam.users.makePeopleChanging')(function* (
  { rbac, audit, withDb }: UsersDeps,
  { write, manages, requireType, mayAssignType, requireOrgNode, retire }: UsersAuthority,
) {
  const waysIn = yield* makeWaysIn

  /**
   * Who of them may be changed so, and why the others may not.
   *
   * What stands against all of them alike - no such unit, a type out of
   * service, a unit the caller does not administer - fails the whole of it.
   */
  const judge = Effect.fn('Iam.users.judgeChange')(function* (
    tenantId: string,
    userIds: readonly string[],
    change: PeopleChange,
    as: Principal,
  ) {
    const people = new Map(
      (yield* peopleAsked(tenantId, userIds)).map((row): [string, Person] => [row.id, row]),
    )
    const administers = once((unitId) => rbac.canAt(as, 'auth.user.manage', unitId))
    const deletes = once((unitId) => rbac.canAt(as, 'auth.user.delete', unitId))
    const unitId = change.kind === 'move' || change.kind === 'type' ? change.unitId : null
    if (unitId !== null) {
      yield* manages(as, unitId)
      yield* requireOrgNode(tenantId, unitId)
    }
    if (change.kind === 'type') {
      const type = yield* requireType(tenantId, change.userTypeId)
      if (!type.enabled) return yield* new UserTypeDisabled()
      yield* mayAssignType(type)
    }
    const within = yield* rbac.mayConferHoldingsOf({
      tenantId,
      actor: as,
      userIds: [...people.keys()],
    })
    const unfit = new Set(
      change.kind === 'type' && !change.dropRoles
        ? (yield* rbac.holdingsOf({
            tenantId,
            userIds: [...people.keys()],
            which: { kind: 'unfit', userTypeId: change.userTypeId },
          })).map(({ userId }) => userId)
        : [],
    )
    const stands = once((pair) => {
      const [userTypeId, at] = pair.split(' ') as [string, string]
      return Effect.map(placementAllowed(tenantId, userTypeId, at), (legal) => legal === true)
    })
    const refusalOf = Effect.fnUntraced(function* (userId: string) {
      const person = people.get(userId)
      // somebody out of reach is told apart from nobody by no answer at all
      if (person === undefined || !(yield* administers(person.primaryOrgNodeId!))) return 'gone'
      if (person.isSystem && !(change.kind === 'status' && change.status === 'active')) {
        return 'system'
      }
      if (change.kind === 'delete' && !(yield* deletes(person.primaryOrgNodeId!))) {
        return 'authority'
      }
      if (userId !== as.userId && !within.has(userId)) return 'authority'
      if (change.kind === 'move' || change.kind === 'type') {
        const typeId = change.kind === 'type' ? change.userTypeId : person.userTypeId!
        if (!(yield* stands(`${typeId} ${unitId ?? person.primaryOrgNodeId!}`))) return 'placement'
      }
      return unfit.has(userId) ? 'roles' : null
    })
    const refusals: { userId: string; displayName: string; refusal: PersonRefusal }[] = []
    for (const userId of userIds) {
      const refusal = yield* refusalOf(userId)
      if (refusal === null) continue
      const displayName = refusal === 'gone' ? '' : people.get(userId)!.displayName
      refusals.push({ userId, displayName, refusal })
    }
    const refused = new Set(refusals.map(({ userId }) => userId))
    return {
      refusals,
      /** the ones it changes anything for */
      changing: [...people.values()].filter(
        (person) =>
          !refused.has(person.id) &&
          (change.kind === 'move'
            ? person.primaryOrgNodeId !== change.unitId
            : change.kind === 'type'
              ? person.userTypeId !== change.userTypeId ||
                (change.unitId !== null && person.primaryOrgNodeId !== change.unitId)
              : change.kind === 'status'
                ? person.enabled !== (change.status === 'active')
                : true),
      ),
    }
  })

  /** what it comes to for the ways in and the sessions, which are the directory's own to say */
  const ownEffects = Effect.fn('Iam.users.changeEffects')(function* (
    tenantId: string,
    userIds: readonly string[],
    change: PeopleChange,
  ) {
    const effects: PeopleChangeEffect[] = []
    if (change.kind === 'delete' || (change.kind === 'status' && change.status === 'disabled')) {
      const open = yield* sessionsOf(tenantId, userIds)
      if (open > 0) {
        effects.push({
          key: 'auth/sessions',
          order: 10,
          label: text(m.change_sessions),
          says: text(m.change_sessionsSays, { count: open }),
        })
      }
    }
    if (change.kind === 'type') {
      const ways = yield* waysIn(tenantId)
      const row = yield* db.query((k) =>
        k
          .selectFrom('User as u')
          .select((eb) => eb.cast<number>(eb.fn.countAll(), 'integer').as('many'))
          .where('u.tenantId', '=', tenantId)
          .where('u.id', '=', uuids(userIds))
          .where((eb) =>
            eb.not(
              getsIn(
                {
                  id: eb.ref('u.id'),
                  tenantId: eb.ref('u.tenantId'),
                  userTypeId: sql<string>`${change.userTypeId}::uuid`,
                  email: eb.ref('u.email'),
                  businessNo: eb.ref('u.businessNo'),
                  enabled: eb.ref('u.enabled'),
                },
                ways,
              ),
            ),
          )
          .executeTakeFirstOrThrow(),
      )
      if (row.many > 0) {
        effects.push({
          key: 'auth/ways-in',
          order: 10,
          label: text(m.change_waysIn),
          says: text(m.change_waysInSays, { count: row.many }),
          due: true,
        })
      }
    }
    return effects
  })

  const perform = Effect.fn('Iam.users.performChange')(function* (
    tenantId: string,
    people: readonly Person[],
    change: PeopleChange,
    as: Principal,
  ) {
    const userIds = people.map(({ id }) => id)
    const actor = yield* actorOf(tenantId, as)
    const target = ({ id, displayName }: Person) => ({ id, label: displayName })
    if (change.kind === 'delete') {
      for (const person of people) yield* retire(tenantId, person, as, actor)
      yield* rbac.assertTenantKeepsAdministrator(tenantId)
      return
    }
    if (change.kind === 'status') {
      const enabled = change.status === 'active'
      yield* setUsers(tenantId, userIds, { enabled })
      yield* audit.recordAll(
        enabled ? UserEnabled : UserDisabled,
        people.map((person) => ({ tenantId, actor, target: target(person), details: {} })),
      )
      if (enabled) return
      // they lose access now, not when a session happens to expire, and no
      // link sent before waits for them to come back
      yield* deleteSessionsOf(tenantId, userIds)
      yield* retireChallengesOf(tenantId, userIds, ['verify', 'reset', 'change'])
      yield* rbac.assertTenantKeepsAdministrator(tenantId)
      return
    }
    if (change.dropRoles) {
      yield* rbac.takeBackHoldings({
        tenantId,
        actor: as,
        userIds,
        // asked while they still stand where they held them
        which:
          change.kind === 'move'
            ? { kind: 'own-unit' }
            : { kind: 'unfit', userTypeId: change.userTypeId },
      })
    }
    yield* setUsers(tenantId, userIds, {
      ...(change.kind === 'type' ? { userTypeId: change.userTypeId } : {}),
      ...(change.unitId === null ? {} : { primaryOrgNodeId: change.unitId }),
    })
    if (change.kind === 'type') {
      const type = yield* requireType(tenantId, change.userTypeId)
      const typed = people.filter(({ userTypeId }) => userTypeId !== type.id)
      yield* audit.recordAll(
        UserUpdated,
        typed.map((person) => ({
          tenantId,
          actor,
          target: target(person),
          details: { changes: [{ field: 'userTypeId', from: person.typeName, to: type.name }] },
        })),
      )
    }
    if (change.unitId !== null) {
      const { unitId } = change
      const to = (yield* orgNodeName(tenantId, unitId)) ?? ''
      const moved = people.filter(({ primaryOrgNodeId }) => primaryOrgNodeId !== unitId)
      yield* audit.recordAll(
        UserMoved,
        moved.map((person) => ({
          tenantId,
          actor,
          target: target(person),
          organizationId: unitId,
          details: {
            fromOrgNodeId: person.primaryOrgNodeId!,
            toOrgNodeId: unitId,
            changes: [{ field: 'unit', from: person.unitName, to }],
          },
        })),
      )
    }
    // a type may be one that no administrator can come in by
    if (change.kind === 'type') yield* rbac.assertTenantKeepsAdministrator(tenantId)
  })

  return {
    /**
     * Whom changing them so would change, who of them cannot be, and what it
     * comes to for their ways in; what else keeps something of theirs says so
     * for itself (`PeopleChangeCatalog`).
     */
    planChange: Effect.fn('Iam.users.planChange')(function* (
      tenantId: string,
      input: { readonly userIds: readonly string[]; readonly change: PeopleChange },
      as: Principal,
    ) {
      const userIds = [...new Set(input.userIds)]
      const { change } = input
      const judged = yield* withDb(
        judge(tenantId, userIds, change, as).pipe(Effect.catchTag('QueryFailed', Effect.die)),
      )
      const changing = judged.changing.map(({ id }) => id)
      return {
        refusals: judged.refusals,
        changing,
        effects:
          changing.length === 0
            ? []
            : yield* withDb(ownEffects(tenantId, changing, change).pipe(Effect.orDie)),
      }
    }),

    /** does it: to all of them, or to nobody, naming the ones who stand in the way */
    changePeople: Effect.fn('Iam.users.changePeople')(function* (
      tenantId: string,
      input: { readonly userIds: readonly string[]; readonly change: PeopleChange },
      as: Principal,
    ) {
      const userIds = [...new Set(input.userIds)]
      return yield* write(tenantId, () =>
        Effect.gen(function* () {
          const { refusals, changing } = yield* judge(tenantId, userIds, input.change, as)
          if (refusals.length > 0) return yield* new PeopleRefused({ refusals })
          if (changing.length > 0) yield* perform(tenantId, changing, input.change, as)
          return { changed: changing.length }
        }),
      )
    }),
  }
})
