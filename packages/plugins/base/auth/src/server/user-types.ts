import { Effect } from 'effect'
import { transaction, withDatabase } from '@qualy/plugin-database/server'
import { failedWith, translateConstraints } from '@qualy/plugin-database/server/constraints'
import {
  allowedOrgTypeIds,
  db,
  livingUsersCount,
  lockTenant,
  userTypeGuard,
  type Db,
} from './db.ts'
import { sql } from 'kysely'
import { Rbac } from '@qualy/rbac-contract/effect'
import { orgTypesInOrder } from '@qualy/org-contract'
import type { Principal } from '@qualy/rbac-contract'
import { Audit } from '@qualy/audit-contract/effect'
import { SYSTEM_ACCOUNT_USER_TYPE } from '../constants.ts'
import { turnedOf } from './turned.ts'
import { strandedByPolicy } from './placement.ts'
import { actorOf } from './audit-actor.ts'
import type { Providers } from './providers.ts'
import type { AudienceChanges } from './providers/arranging.ts'
import { makeTypeFacts } from './type-facts.ts'
import {
  UserTypeCreated,
  UserTypeDeleted,
  UserTypeDisabled,
  UserTypeEnabled,
  UserTypePlacementUpdated,
  UserTypeUpdated,
} from '../actions.ts'
import {
  UserTypeInUse,
  UserTypeIsSystem,
  UserTypeNotFound,
  UserTypeLastForRole,
  UserTypeNeedsOrgType,
  UserTypeOrgTypeNotFound,
  UserTypePlacementInUse,
  UserTypeReferenced,
  UserTypeVersionConflict,
  userTypeConstraints,
} from './errors.ts'

/**
 * What postgres says when a row is still pointed at: a RESTRICT foreign key
 * raises 23001 and a NO ACTION one 23503, and which one a plugin above this
 * chose is not something this one should have to know.
 */
const STILL_REFERENCED = ['23001', '23503']

/** where a kind of person may stand: these kinds of unit, or any, listed as they are now */
interface Placement {
  readonly mode: 'unrestricted' | 'allow-list'
  readonly orgTypeIds: readonly string[]
}

export interface PlacementChanges {
  readonly allow: readonly { readonly userTypeId: string; readonly orgTypeId: string }[]
  readonly forbid: readonly { readonly userTypeId: string; readonly orgTypeId: string }[]
  /** kinds that from now on may, or no longer may, stand at whatever kind of unit there is */
  readonly everywhere: readonly { readonly userTypeId: string; readonly on: boolean }[]
}

// What a user type is allowed to be, and who may still sign in afterwards.
//
// A type carries no authority: it decides who someone is and where they may
// stand, and nothing else. The rules worth reading twice are the ones that
// keep a tenant able to administer itself, because both of them fail quietly
// rather than loudly.

/**
 * The ids, deduplicated, or nothing if any of them is not a uuid.
 *
 * A malformed id names no org type, which is the same answer as one that does
 * not exist - and saying so here keeps a typo from reaching postgres as a cast
 * error nobody declared.
 */
const uniqueUuids = (ids: readonly string[]): string[] | undefined => {
  const unique = [...new Set(ids)]
  const shaped = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  return unique.some((id) => !shaped.test(id)) ? undefined : unique
}

/**
 * A user type as an administrator sees it.
 *
 * The allowed org types come along because they are the whole of what a type
 * decides: a type confers no authority, only where its holders may stand.
 */
const userTypeProjection = (k: Db) =>
  k
    .selectFrom('UserType as t')
    .select((eb) => [
      't.id',
      't.code',
      't.name',
      't.description',
      't.enabled',
      't.isSystem',
      't.sortOrder',
      't.version',
      't.createdAt',
      't.placementMode',
      eb.fn
        .coalesce(livingUsersCount(eb.ref('t.tenantId'), 'userTypeId', eb.ref('t.id')), eb.lit(0))
        .as('userCount'),
      allowedOrgTypeIds({ tenantId: eb.ref('t.tenantId'), id: eb.ref('t.id') }).as(
        'allowedOrgTypes',
      ),
    ])
    .orderBy('t.sortOrder')
    .orderBy('t.code')

const userTypesOfTenant = (tenantId: string) =>
  db.query((k) => userTypeProjection(k).where('t.tenantId', '=', tenantId).execute())

const oneUserType = (tenantId: string, userTypeId: string) =>
  db.query((k) =>
    userTypeProjection(k)
      .where('t.tenantId', '=', tenantId)
      .where('t.id', '=', userTypeId)
      .executeTakeFirst(),
  )

/** what the projection returns, read off the query rather than restated */
export type UserTypeRow = NonNullable<Effect.Success<ReturnType<typeof oneUserType>>>

/** the type's own row, locked, with what a policy edit needs to decide */
const lockUserType = (tenantId: string, userTypeId: string) =>
  db.query((k) =>
    k
      .selectFrom('UserType')
      .select(['id', 'name', 'version', 'isSystem', 'placementMode'])
      .where('tenantId', '=', tenantId)
      .where('id', '=', userTypeId)
      .forUpdate()
      .executeTakeFirst(),
  )

const countUsersOfType = (tenantId: string, userTypeId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('User')
        .select(sql<number>`count(*)::int`.as('count'))
        .where('tenantId', '=', tenantId)
        .where('userTypeId', '=', userTypeId)
        // deleted holders no longer block disabling or deleting a type: the
        // type deletion detaches them (fk set null) instead of failing
        .where('deletedAt', 'is', null)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.orDie,
      Effect.map((row) => row?.count ?? 0),
    )

const insertUserType = (input: {
  tenantId: string
  code: string
  name: string
  description: string | null
  sortOrder: number
  placementMode: 'unrestricted' | 'allow-list'
}) =>
  db.query((k) => k.insertInto('UserType').values(input).returning('id').executeTakeFirstOrThrow())

const updateUserType = (
  tenantId: string,
  userTypeId: string,
  fields: {
    name?: string
    description?: string | null
    sortOrder?: number
  },
) =>
  db.query((k) =>
    k
      .updateTable('UserType')
      // only what the caller stated: a field left out keeps its value, and a
      // description explicitly set to null is a caller clearing it rather than
      // a caller saying nothing
      .set((eb) => ({
        ...(fields.name === undefined ? {} : { name: fields.name }),
        ...(fields.description === undefined ? {} : { description: fields.description }),
        ...(fields.sortOrder === undefined ? {} : { sortOrder: fields.sortOrder }),
        version: eb('version', '+', 1),
        updatedAt: sql<Date>`now()`,
      }))
      .where('tenantId', '=', tenantId)
      .where('id', '=', userTypeId)
      .execute(),
  )

const setUserTypeEnabled = (tenantId: string, userTypeId: string, enabled: boolean) =>
  db.query((k) =>
    k
      .updateTable('UserType')
      .set((eb) => ({ enabled, version: eb('version', '+', 1), updatedAt: sql<Date>`now()` }))
      .where('tenantId', '=', tenantId)
      .where('id', '=', userTypeId)
      .execute(),
  )

const setPlacementMode = (
  tenantId: string,
  userTypeId: string,
  mode: 'unrestricted' | 'allow-list',
) =>
  db.query((k) =>
    k
      .updateTable('UserType')
      .set((eb) => ({
        placementMode: mode,
        version: eb('version', '+', 1),
        updatedAt: sql<Date>`now()`,
      }))
      .where('tenantId', '=', tenantId)
      .where('id', '=', userTypeId)
      .execute(),
  )

const deleteUserType = (tenantId: string, userTypeId: string) =>
  db.query((k) =>
    k
      .deleteFrom('UserType')
      .where('tenantId', '=', tenantId)
      .where('id', '=', userTypeId)
      .execute(),
  )

/** the kinds of unit a kind of person may stand at, from the top one down */
const orgTypeOptions = (tenantId: string) =>
  Effect.gen(function* () {
    const types = yield* db.query((k) =>
      k
        .selectFrom('OrgType')
        .select(['id', 'name', 'sortOrder'])
        .where('tenantId', '=', tenantId)
        .orderBy('name')
        .execute(),
    )
    const rules = yield* db.query((k) =>
      k
        .selectFrom('OrgTypeRule')
        .select(['parentTypeId', 'childTypeId'])
        .where('tenantId', '=', tenantId)
        .execute(),
    )
    return orgTypesInOrder(types, rules).map(({ id, name }) => ({ id, name }))
  })

const countOrgTypes = (tenantId: string, ids: readonly string[]) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgType')
        .select(sql<number>`count(*)::int`.as('count'))
        .where('tenantId', '=', tenantId)
        .where('id', 'in', ids)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row?.count ?? 0))

const currentAllowedOrgTypes = (tenantId: string, userTypeId: string) =>
  db.query((k) =>
    k
      .selectFrom('UserTypeAllowedOrgType')
      .select('orgTypeId')
      .where('tenantId', '=', tenantId)
      .where('userTypeId', '=', userTypeId)
      .execute(),
  )

const addAllowedOrgTypes = (tenantId: string, userTypeId: string, ids: readonly string[]) =>
  db.query((k) =>
    k
      .insertInto('UserTypeAllowedOrgType')
      .values(ids.map((orgTypeId) => ({ tenantId, userTypeId, orgTypeId })))
      .onConflict((conflict) => conflict.doNothing())
      .execute(),
  )

/** everything this type allows that the new list does not */
const pruneAllowedOrgTypes = (tenantId: string, userTypeId: string, keep: readonly string[]) =>
  db.query((k) => {
    const rest = k
      .deleteFrom('UserTypeAllowedOrgType')
      .where('tenantId', '=', tenantId)
      .where('userTypeId', '=', userTypeId)
    // an empty list keeps nothing, and `not in ()` is not sql
    return (keep.length === 0 ? rest : rest.where('orgTypeId', 'not in', keep)).execute()
  })

/** `changeAudiences` is the doors' own: whom one takes is stated there, and read here beside the rest */
export const make = Effect.fn('Iam.userTypes.make')(function* ({ changeAudiences }: Providers) {
  const typeFacts = yield* makeTypeFacts
  const rbac = yield* Rbac
  const audit = yield* Audit
  // the writes get their database from the transaction they open; a plain read
  // opens nothing, so it is supplied here rather than left in the caller's
  // requirements - what this builds is a service, and a service that demands
  // the orm has handed the orm to everybody who calls it
  const withDb = yield* withDatabase

  /** the type, with the version the caller expected still holding */
  const guard = Effect.fn('Iam.userTypes.guard')(function* (
    tenantId: string,
    userTypeId: string,
    expectedVersion: number,
  ) {
    const row = yield* userTypeGuard(tenantId, userTypeId).pipe(Effect.orDie)
    if (!row) return yield* new UserTypeNotFound()
    if (row.version !== expectedVersion) {
      // the current version travels with the refusal so a client can re-read
      // and retry instead of guessing
      return yield* new UserTypeVersionConflict({ currentVersion: row.version })
    }
    return row
  })

  // The handler refuses a caller without the permission before any of this;
  // it is asked again under the lock because a grant withdrawn while the
  // request waited for it must not still let the write through.
  const write = <A, E, R>(tenantId: string, as: Principal, body: () => Effect.Effect<A, E, R>) =>
    withDb(
      transaction(
        Effect.gen(function* () {
          yield* lockTenant(tenantId)
          yield* rbac.require(as, 'auth.user-type.manage')
          return yield* body()
        }),
      ),
    ).pipe(
      translateConstraints(userTypeConstraints),
      Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
    )

  /**
   * One kind put under a rule, inside a write that holds the lock.
   *
   * The policy is stated rather than inferred from an empty list. Reading
   * "no rows" as "anywhere" meant unchecking the last box widened the rule
   * instead of narrowing it, silently and with no stranded-user check, which
   * is how a school could end up with students standing under colleges.
   */
  const place = Effect.fn('Iam.userTypes.place')(function* (
    tenantId: string,
    type: { readonly id: string; readonly name: string },
    was: Placement,
    now: Placement,
    orgTypes: ReadonlyMap<string, string>,
    as: Principal,
  ) {
    const added = now.orgTypeIds.filter((id) => !was.orgTypeIds.includes(id))
    const removed = was.orgTypeIds.filter((id) => !now.orgTypeIds.includes(id))
    // an unchanged policy is not an edit, so it spends no version and does
    // not invalidate another edit against this row
    if (was.mode === now.mode && added.length === 0 && removed.length === 0) return
    const kept = now.mode === 'allow-list' ? now.orgTypeIds : []
    yield* pruneAllowedOrgTypes(tenantId, type.id, kept)
    if (kept.length > 0) yield* addAllowedOrgTypes(tenantId, type.id, kept)
    yield* setPlacementMode(tenantId, type.id, now.mode)

    // After the write, against the state that would result, and
    // UNCONDITIONALLY. The old code only looked when the new list was
    // non-empty, so clearing it entirely skipped the check outright.
    const left = yield* strandedByPolicy(tenantId, type.id)
    if (left > 0) return yield* new UserTypePlacementInUse({ userCount: left })
    // a kind of person that may stand nowhere can be given to nobody
    if (now.mode === 'allow-list' && kept.length === 0) return yield* new UserTypeNeedsOrgType()
    const named = (ids: readonly string[]) => ids.map((id) => orgTypes.get(id) ?? '')
    yield* audit.record(UserTypePlacementUpdated, {
      tenantId,
      actor: yield* actorOf(tenantId, as),
      target: { id: type.id, label: type.name },
      details: {
        mode: now.mode,
        changes:
          now.mode === 'unrestricted'
            ? [{ field: 'everywhere', from: null, to: null }]
            : turnedOf(named(added), named(removed)),
      },
    })
  })

  /**
   * Where several kinds of people may stand, each stated by what is added to
   * it and what is taken from it; all of them, or none.
   *
   * A kind that may stand anywhere and loses one kind of unit becomes a kind
   * that may stand at the others: what was open is written down as it was at
   * that moment. Asking for what already holds is no change and spends no
   * version, so a request sent twice converges.
   */
  const changePlacements = Effect.fn('Iam.userTypes.changePlacements')(function* (
    tenantId: string,
    changes: PlacementChanges,
    as: Principal,
  ) {
    return yield* write(tenantId, as, () =>
      Effect.gen(function* () {
        const orgTypes = new Map(
          (yield* orgTypeOptions(tenantId)).map((type) => [type.id, type.name]),
        )
        const touched = [
          ...new Set([
            ...changes.allow.map((pair) => pair.userTypeId),
            ...changes.forbid.map((pair) => pair.userTypeId),
            ...changes.everywhere.map((one) => one.userTypeId),
          ]),
        ]
        for (const userTypeId of touched) {
          const type = yield* lockUserType(tenantId, userTypeId)
          if (!type) return yield* new UserTypeNotFound()
          // every other part of a system type is frozen; this one was the way in
          if (type.isSystem) return yield* new UserTypeIsSystem()
          const listed = (yield* currentAllowedOrgTypes(tenantId, type.id)).map(
            (row) => row.orgTypeId,
          )
          const was: Placement =
            type.placementMode === 'unrestricted'
              ? { mode: 'unrestricted', orgTypeIds: [...orgTypes.keys()] }
              : { mode: 'allow-list', orgTypeIds: listed }
          const mine = <T extends { readonly userTypeId: string }>(all: readonly T[]) =>
            all.filter((one) => one.userTypeId === userTypeId)
          const dropped = new Set(mine(changes.forbid).map((pair) => pair.orgTypeId))
          const orgTypeIds = [
            ...new Set([...was.orgTypeIds, ...mine(changes.allow).map((pair) => pair.orgTypeId)]),
          ].filter((id) => !dropped.has(id))
          if (orgTypeIds.some((id) => !orgTypes.has(id))) {
            return yield* new UserTypeOrgTypeNotFound()
          }
          const said = mine(changes.everywhere).at(-1)?.on
          const mode =
            said === true ||
            (said === undefined && was.mode === 'unrestricted' && dropped.size === 0)
              ? 'unrestricted'
              : 'allow-list'
          yield* place(tenantId, type, was, { mode, orgTypeIds }, orgTypes, as)
        }
      }),
    )
  })

  return {
    /**
     * A new type, with its placement policy stated from the start.
     *
     * The policy is required rather than defaulted: a type created without one
     * constrains nothing, and "not configured yet" would be
     * indistinguishable from "deliberately open".
     */
    create: Effect.fn('Iam.userTypes.create')(function* (
      tenantId: string,
      input: {
        code: string
        name: string
        description?: string
        sortOrder?: number
        placementPolicy:
          | { mode: 'unrestricted' }
          | { mode: 'allow-list'; orgTypeIds: readonly string[] }
        providerIds?: readonly string[]
      },
      as: Principal,
    ) {
      return yield* write(tenantId, as, () =>
        Effect.gen(function* () {
          const policy = input.placementPolicy
          const { id } = yield* insertUserType({
            tenantId,
            code: input.code,
            name: input.name,
            description: input.description ?? null,
            sortOrder: input.sortOrder ?? 0,
            placementMode: policy.mode,
          })
          if (policy.mode === 'allow-list') {
            const wanted = uniqueUuids(policy.orgTypeIds)
            if (!wanted) return yield* new UserTypeOrgTypeNotFound()
            if (wanted.length > 0) {
              const found = yield* countOrgTypes(tenantId, wanted)
              if (found !== wanted.length) return yield* new UserTypeOrgTypeNotFound()
              yield* addAllowedOrgTypes(tenantId, id, wanted)
            }
          }
          yield* audit.record(UserTypeCreated, {
            tenantId,
            actor: yield* actorOf(tenantId, as),
            target: { id, label: input.name },
            details: { placementMode: policy.mode },
          })
          // whom a door takes is the door's, and asks for its own permission
          const ways = (input.providerIds ?? []).map((providerId) => ({
            providerId,
            userTypeId: id,
          }))
          if (ways.length > 0) {
            yield* changeAudiences(tenantId, { allow: ways, forbid: [] }, as).pipe(
              // made a statement ago, in this transaction
              Effect.catchTag('USER_TYPE_NOT_FOUND', Effect.die),
            )
          }
          return id
        }),
      )
    }),

    list: (tenantId: string) =>
      withDb(userTypesOfTenant(tenantId).pipe(Effect.orDie, Effect.withSpan('Iam.userTypes.list'))),

    /** every kind of person with the rules it is under, and the figures they speak to */
    rules: Effect.fn('Iam.userTypes.rules')(function* (tenantId: string) {
      const { ways, factsOf } = yield* typeFacts(tenantId)
      return yield* withDb(
        Effect.all({
          userTypes: userTypesOfTenant(tenantId),
          orgTypes: orgTypeOptions(tenantId),
          ways: Effect.succeed(ways),
          factsOf: Effect.succeed(factsOf),
        }).pipe(Effect.orDie),
      )
    }),

    /**
     * Where kinds of people may stand and how they may sign in, changed in
     * one saving: all of it, or nothing.
     *
     * Each half asks for its own permission, under the lock, and only where
     * something of it is changed: where people stand is the user type's, and
     * whom a door takes is the door's.
     */
    changeRules: Effect.fn('Iam.userTypes.changeRules')(function* (
      tenantId: string,
      changes: { readonly units: PlacementChanges; readonly ways: AudienceChanges },
      as: Principal,
    ) {
      const { units, ways } = changes
      yield* withDb(
        transaction(
          Effect.gen(function* () {
            if (units.allow.length + units.forbid.length + units.everywhere.length > 0) {
              yield* changePlacements(tenantId, units, as)
            }
            if (ways.allow.length + ways.forbid.length > 0) {
              yield* changeAudiences(tenantId, ways, as)
            }
          }),
        ),
      )
    }),

    update: Effect.fn('Iam.userTypes.update')(function* (
      tenantId: string,
      userTypeId: string,
      fields: {
        name?: string
        description?: string | null
        sortOrder?: number
      },
      expectedVersion: number,
      as: Principal,
    ) {
      return yield* write(tenantId, as, () =>
        Effect.gen(function* () {
          const type = yield* guard(tenantId, userTypeId, expectedVersion)
          // a request that changes nothing must not invalidate every open
          // editor: the version is optimistic concurrency, and bumping it for
          // a re-saved unchanged form refuses a concurrent genuine edit
          const same =
            (fields.name === undefined || fields.name === type.name) &&
            (fields.description === undefined || fields.description === type.description) &&
            (fields.sortOrder === undefined || fields.sortOrder === type.sortOrder)
          if (same) return type.version
          yield* updateUserType(tenantId, type.id, fields)
          yield* audit.record(UserTypeUpdated, {
            tenantId,
            actor: yield* actorOf(tenantId, as),
            target: { id: type.id, label: fields.name ?? type.name },
            details: {
              changes: [
                ...(fields.name === undefined || fields.name === type.name
                  ? []
                  : [{ field: 'name', from: type.name, to: fields.name }]),
                ...(fields.description === undefined || fields.description === type.description
                  ? []
                  : [{ field: 'description', from: null, to: null }]),
              ],
            },
          })
          return type.version + 1
        }),
      )
    }),

    setEnabled: Effect.fn('Iam.userTypes.setEnabled')(function* (
      tenantId: string,
      userTypeId: string,
      enabled: boolean,
      expectedVersion: number,
      as: Principal,
    ) {
      return yield* write(tenantId, as, () =>
        Effect.gen(function* () {
          const type = yield* guard(tenantId, userTypeId, expectedVersion)
          // asking for the state it is already in is not an edit, so it
          // neither spends a version nor invalidates another edit in flight
          if (type.enabled === enabled) return type.version
          if (!enabled) {
            // Disabling a type people still hold is refused outright. It used
            // to be allowed and did two wrong things at once: it revoked
            // sign-in for every holder without ending a single session, so
            // re-enabling handed those sessions straight back.
            const inUse = yield* countUsersOfType(tenantId, type.id)
            if (inUse > 0) return yield* new UserTypeInUse({ userCount: inUse })
          }
          yield* setUserTypeEnabled(tenantId, type.id, enabled)
          yield* audit.record(enabled ? UserTypeEnabled : UserTypeDisabled, {
            tenantId,
            actor: yield* actorOf(tenantId, as),
            target: { id: type.id, label: type.name },
            details: {},
          })
          return type.version + 1
        }),
      )
    }),

    remove: Effect.fn('Iam.userTypes.remove')(function* (
      tenantId: string,
      userTypeId: string,
      expectedVersion: number,
      as: Principal,
    ) {
      return yield* write(tenantId, as, () =>
        Effect.gen(function* () {
          const type = yield* guard(tenantId, userTypeId, expectedVersion)
          if (type.isSystem || type.code === SYSTEM_ACCOUNT_USER_TYPE) {
            return yield* new UserTypeIsSystem()
          }
          const inUse = yield* countUsersOfType(tenantId, type.id)
          if (inUse > 0) return yield* new UserTypeInUse({ userCount: inUse })
          // eligibility rows cascade with the type, which would silently empty
          // a role's allowed set and leave that role assignable to nobody.
          // Asked of rbac rather than read here: they are its tables, and it
          // answers on this transaction because the connection is in the fiber
          const stranded = yield* rbac.rolesStrandedByUserType(tenantId, type.id)
          if (stranded > 0) return yield* new UserTypeLastForRole({ roleCount: stranded })
          // Any foreign key, not only the ones this plugin can name: a plugin
          // above this keeps what type somebody was when it recorded them (a
          // batch's participants do), and auth must not learn its constraint
          // names to answer for it. Whichever it is, the answer is the same.
          yield* deleteUserType(tenantId, type.id).pipe(
            Effect.catchTag('QueryFailed', (error) =>
              Effect.fail(
                STILL_REFERENCED.some((sqlstate) => failedWith(error, sqlstate))
                  ? new UserTypeReferenced()
                  : error,
              ),
            ),
          )
          yield* audit.record(UserTypeDeleted, {
            tenantId,
            actor: yield* actorOf(tenantId, as),
            target: { id: type.id, label: type.name },
            details: {},
          })
        }),
      )
    }),
  }
})
