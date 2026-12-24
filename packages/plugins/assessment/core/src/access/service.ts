import { Clock, Effect } from 'effect'
import { DEFAULT_PAGE_SIZE, encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { BadRequest, cursorUnusable, pageSize, pageWindow } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { listed } from '../api/shared.ts'
import type { BatchAuthority } from '../batch/authority.ts'
import { rosterAnchors } from '../batch/db.ts'
import { AccessInvalid, BatchNotFound, BatchReadOnly } from '../errors.ts'
import { BATCH_STAFF_CODES } from '../permissions.ts'
import type { EpochMillis } from '../phase/engine/types.ts'
import { BATCH_MANAGE } from '../server/configuration-access.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import { batchUnits, nodesByIds } from '../units/db.ts'
import {
  acceptAccessSource,
  acceptPermissions,
  accessSources,
  dropAcceptedPermissions,
  dropAccessSource,
  dropEmptyAccessSources,
  dropLapsedExplicitSources,
  explicitAssignments,
  liveStaffIds,
  namesOf,
  oneAccessSource,
  setAccessDeny as setAccessDenyRow,
} from './db.ts'
import {
  type AccessReading,
  type AccessStanding,
  type BatchAccessView,
  batchResource,
} from './reading.ts'

// The people working on a round: who they are, bringing them up to date with
// their appointments, and appointing somebody for this round alone.

/** which of a round's staff to list, and which page of them */
export interface AccessListQuery {
  /** counted from one; past the last is the last */
  readonly page?: number
  readonly limit?: number
  /** a name or a business number, anywhere in it */
  readonly q?: string
  readonly roleId?: string
  /** able to do this in the round today */
  readonly permission?: string
  readonly standing?: AccessStanding
}

/** one page of them, how many there are, and the roles to narrow them by */
export interface BatchAccessPage extends BatchAccessView {
  readonly total: number
  readonly page: number
  readonly pageSize: number
  readonly roles: readonly { readonly id: string; readonly name: string; readonly count: number }[]
}

/**
 * One difference between what the organization says and what this batch
 * accepted.
 *
 * `new` and `widened` wait for a decision; `lapsed` has already taken effect
 * and is reported so a reader knows why somebody lost access. `id` is what
 * accepting names - the assignment for a new grant, the accepted source for a
 * widening - and is the source for a lapse, which nobody accepts.
 */
export interface AccessChange {
  readonly id: string
  readonly kind: 'new' | 'widened' | 'lapsed'
  readonly userId: string
  readonly displayName: string
  readonly businessNo: string | null
  readonly roleName: string
  /** where the assignment is anchored; null for a tenant-wide one */
  readonly orgNodeId: string | null
  /** its name, where the reader manages it (see `namedFor`) */
  readonly orgNodeName: string | null
  readonly permissions: readonly string[]
}

/** what a synchronisation would add; withdrawals have already taken effect */
export interface AccessSyncPlan {
  readonly changes: readonly AccessChange[]
}

/** one page of them, and how many there are of each errand */
export interface AccessSyncPage {
  readonly items: readonly AccessChange[]
  readonly nextCursor: string | null
  readonly pendingTotal: number
  readonly lapsedTotal: number
}

/** the order a page of changes resumes in, as a comparable key */
const CHANGE_RANK = { new: 0, widened: 1, lapsed: 2 } as const

// every part a string, because that is what a cursor may carry back: a
// number would be rejected by the reader that validates its own parts
const changeKey = (change: AccessChange): [string, string, string] => [
  String(CHANGE_RANK[change.kind]),
  change.displayName,
  change.id,
]

/**
 * Where the page after a cursor starts.
 *
 * The first row strictly past the key rather than the row after the one it
 * names: a change accepted by somebody else between two pages is gone from
 * the list, and looking for it by identity would resume at the end.
 */
function positionAfter(changes: readonly AccessChange[], key: readonly string[]): number {
  const rank = Number(key[0])
  const target = { rank: Number.isNaN(rank) ? 0 : rank, name: key[1] ?? '', id: key[2] ?? '' }
  const past = ([rankOf, name, id]: [string, string, string]) =>
    Number(rankOf) !== target.rank
      ? Number(rankOf) > target.rank
      : name !== target.name
        ? name.localeCompare(target.name) > 0
        : id > target.id
  const at = changes.findIndex((change) => past(changeKey(change)))
  return at === -1 ? changes.length : at
}

/** which changes to take, and how much of each */
export interface AccessSyncSelection {
  readonly accept: readonly {
    readonly kind: 'new' | 'widened'
    readonly id: string
    readonly permissions: readonly string[]
  }[]
}

/**
 * How many people-by-unit pairs one staffing request may name.
 *
 * Each pair is an assignment, and all of them are written in one transaction
 * so that half a request never stands. The two lists are bounded separately
 * at the contract, which bounds neither their product nor how long the
 * tenant is held; this is that bound, and it is far above what naming people
 * over the units of one round comes to.
 */
const MAX_STAFF_PAIRS = 2000

/**
 * Why a role is not on offer for a staffing selection.
 *
 * The first four are rbac's answer about the person and the place;
 * `beyond-batch` is this domain's own, and says the authority the role
 * carries is more than a batch may hand out at all.
 */
export type RoleRefusal =
  | 'user-type'
  | 'authority'
  | 'self-escalation'
  | 'unavailable'
  | 'beyond-batch'
  | null

export interface AccessMethods {
  /**
   * Who may work on this batch, where the authority comes from, and what
   * this batch has taken back from it.
   */
  readonly listAccess: (
    tenantId: string,
    batchId: string,
    query: AccessListQuery,
    as: Principal,
  ) => Effect.Effect<BatchAccessPage, BatchNotFound | AccessDenied>
  /** what the organization now offers that this batch has not accepted */
  readonly previewAccessSync: (
    tenantId: string,
    batchId: string,
    page: { cursor?: string; limit?: string },
    as: Principal,
  ) => Effect.Effect<AccessSyncPage, BatchNotFound | AccessDenied | BadRequest>
  /** accepts what was chosen of it; withdrawals need no accepting */
  readonly applyAccessSync: (
    tenantId: string,
    batchId: string,
    input: AccessSyncSelection,
    as: Principal,
  ) => Effect.Effect<
    { merged: number; cleared: number },
    BatchNotFound | BatchReadOnly | AccessDenied
  >
  /** takes one capability back from a person, whichever source offered it */
  readonly setAccessDeny: (
    tenantId: string,
    batchId: string,
    input: { userId: string; permission: string; denied: boolean; reason?: string },
    as: Principal,
  ) => Effect.Effect<BatchAccessView, BatchNotFound | BatchReadOnly | AccessInvalid | AccessDenied>
  /** the units and roles bringing somebody in can name, for this caller */
  readonly staffOptions: (
    tenantId: string,
    batchId: string,
    request: { userIds?: readonly string[] | string; orgNodeIds?: readonly string[] | string },
    as: Principal,
  ) => Effect.Effect<
    {
      nodes: readonly {
        id: string
        name: string
        parentId: string | null
        orgTypeId: string
        sortOrder: number
      }[]
      roles: readonly {
        id: string
        name: string
        refusal:
          | 'user-type'
          | 'authority'
          | 'self-escalation'
          | 'unavailable'
          | 'beyond-batch'
          | null
      }[]
    },
    BatchNotFound | AccessInvalid | AccessDenied
  >
  /**
   * Somebody brought in for this round: an ordinary role assignment confined
   * to this batch, accepted into it in the same transaction.
   */
  readonly addStaff: (
    tenantId: string,
    batchId: string,
    input: {
      userIds: readonly string[]
      orgNodeIds: readonly string[]
      roleId: string
      validUntil?: EpochMillis
    },
    as: Principal,
  ) => Effect.Effect<BatchAccessView, BatchNotFound | BatchReadOnly | AccessInvalid | AccessDenied>
  /** and taking them out again, which revokes the assignment behind it */
  readonly removeStaff: (
    tenantId: string,
    batchId: string,
    sourceId: string,
    as: Principal,
  ) => Effect.Effect<BatchAccessView, BatchNotFound | AccessInvalid | AccessDenied>
}

export const makeAccessMethods = (
  { withDb, rbac }: ServiceContext,
  { applicableAssignments, readAccess, asSeenBy, namedFor }: AccessReading,
  { requireBatchAdministration, lockManagedBatch }: BatchAuthority,
): AccessMethods => {
  /**
   * What synchronising would add, and what has already fallen away.
   *
   * Only the additions need deciding. A capability the tenant withdrew stopped
   * counting the moment it was withdrawn - it is listed so the reader knows
   * why somebody lost access, not so they can approve it.
   */
  const planAccessSync = Effect.fn('Assessment.planAccessSync')(function* (
    tenantId: string,
    batchId: string,
  ) {
    const [sources, anchors, assignments] = yield* Effect.all([
      dieQuery(withDb(accessSources(tenantId, batchId))),
      dieQuery(withDb(rosterAnchors(tenantId, batchId))),
      applicableAssignments(tenantId, batchId),
    ])
    // Authority over this round can only come from the units its people
    // stand in, so a round with nobody on it has nowhere to ask. That is not
    // the same answer as "the tenant withdrew everything": read as lapses,
    // it offered a reader the button that puts the whole baseline down, over
    // an emptied roster rather than over anything anybody withdrew.
    if (anchors.length === 0) {
      return { changes: [] as AccessChange[] }
    }
    const accepted = new Map(sources.map((source) => [source.roleAssignmentId, source]))
    const names = new Map(
      (yield* dieQuery(
        withDb(
          namesOf(tenantId, [
            ...new Set([
              ...sources.map((row) => row.subjectId),
              ...assignments.map((row) => row.userId),
            ]),
          ]),
        ),
      )).map((row) => [row.id, row]),
    )
    const named = (userId: string) => names.get(userId)?.displayName ?? ''
    const business = (userId: string) => names.get(userId)?.businessNo ?? null

    const newSources = assignments
      .filter((assignment) => !accepted.has(assignment.assignmentId))
      .map((assignment): AccessChange => ({
        id: assignment.assignmentId,
        kind: 'new',
        userId: assignment.userId,
        displayName: named(assignment.userId),
        businessNo: business(assignment.userId),
        roleName: assignment.roleName,
        orgNodeId: assignment.orgNodeId,
        // named for the page a reader is shown, not for the whole comparison
        orgNodeName: null,
        permissions: assignment.codes,
      }))

    const widened = assignments.flatMap((assignment): AccessChange[] => {
      const source = accepted.get(assignment.assignmentId)
      if (!source) return []
      const ceiling = new Set(source.accepted)
      const gained = assignment.codes.filter((code) => !ceiling.has(code))
      return gained.length === 0
        ? []
        : [
            {
              id: source.id,
              kind: 'widened',
              userId: source.subjectId,
              displayName: named(source.subjectId),
              businessNo: business(source.subjectId),
              roleName: assignment.roleName,
              orgNodeId: source.orgNodeId,
              orgNodeName: null,
              permissions: gained,
            },
          ]
    })

    // Only a code a batch still accepts can lapse. One the product stopped
    // offering (UNOFFERED_CODES) is never carried by any assignment again, so
    // reading its absence as a withdrawal would report every batch that ever
    // took it on as withdrawn by the organization, and clearing it would
    // delete the inert rows the ruling keeps.
    const lapsed = sources.flatMap((source): AccessChange[] => {
      const assignment = assignments.find((row) => row.assignmentId === source.roleAssignmentId)
      const live = new Set(assignment?.codes ?? [])
      const gone = source.accepted.filter(
        (code) => BATCH_STAFF_CODES.includes(code as never) && !live.has(code),
      )
      return gone.length === 0
        ? []
        : [
            {
              id: source.id,
              kind: 'lapsed',
              userId: source.subjectId,
              displayName: named(source.subjectId),
              businessNo: business(source.subjectId),
              // a withdrawn assignment is gone from the live list, but its
              // own record still names the role and where it was held
              roleName: assignment?.roleName ?? source.roleName ?? '',
              orgNodeId: source.orgNodeId,
              orgNodeName: null,
              permissions: gone,
            },
          ]
    })

    // One order for everybody: the page a reader resumes has to be the page
    // they left, and two runs of the same comparison must agree on it.
    const rank = { new: 0, widened: 1, lapsed: 2 } as const
    const changes = [...newSources, ...widened, ...lapsed].sort(
      (left, right) =>
        rank[left.kind] - rank[right.kind] ||
        left.displayName.localeCompare(right.displayName) ||
        (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
    )
    return { changes }
  })

  return {
    listAccess: Effect.fn('Assessment.listAccess')(function* (tenantId, batchId, query, as) {
      yield* requireBatchAdministration(tenantId, batchId, as)
      // The whole staff, then the filter. What a filter asks - may this
      // person review here today, has anything of theirs lapsed - is what
      // their assignments carry now, which rbac answers and readAccess
      // already asks it for the whole round; a second copy of that judgement
      // in sql would agree until the day one of them changed. The reader
      // administers the round, so nothing here narrows what they may see:
      // this is only which of it to show. A round's staff is bounded by the
      // organization that works on it, not by time.
      const live = yield* dieQuery(withDb(liveStaffIds(tenantId, batchId)))
      const access = yield* readAccess(tenantId, batchId, live)

      // every role anybody here holds or held, whatever the filter: the
      // options to narrow by are not narrowed by the choice already made
      const held = new Map<string, { id: string; name: string; people: Set<string> }>()
      for (const subject of access.staff) {
        for (const source of subject.sources) {
          if (source.roleId === '') continue
          const role = held.get(source.roleId) ?? {
            id: source.roleId,
            name: source.roleName,
            people: new Set<string>(),
          }
          role.people.add(subject.userId)
          held.set(source.roleId, role)
        }
      }
      const roles = [...held.values()]
        .map((role) => ({ id: role.id, name: role.name, count: role.people.size }))
        .sort(
          (left, right) =>
            left.name.localeCompare(right.name, 'zh-Hans-CN') ||
            (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
        )

      const needle = (query.q ?? '').trim().toLowerCase()
      const kept = access.staff.filter(
        (subject) =>
          (needle === '' ||
            subject.displayName.toLowerCase().includes(needle) ||
            (subject.businessNo ?? '').toLowerCase().includes(needle)) &&
          (query.roleId === undefined ||
            subject.sources.some((source) => source.roleId === query.roleId)) &&
          (query.permission === undefined || subject.effective.includes(query.permission)) &&
          (query.standing === undefined ||
            (query.standing === 'active'
              ? subject.effective.length > 0
              : query.standing === 'lapsed'
                ? subject.sources.some((source) => !source.active)
                : subject.denied.length > 0)),
      )
      // Whoever can still work here first, then by name: somebody whose
      // authority has all lapsed is a record to clear, not a colleague to
      // find. Total, so a page cannot shuffle between two requests for it.
      const ordered = [...kept].sort(
        (left, right) =>
          Number(right.effective.length > 0) - Number(left.effective.length > 0) ||
          left.displayName.localeCompare(right.displayName, 'zh-Hans-CN') ||
          (left.userId < right.userId ? -1 : left.userId > right.userId ? 1 : 0),
      )
      const size = query.limit ?? DEFAULT_PAGE_SIZE
      const window = pageWindow(query.page ?? 1, size, ordered.length)
      const shown = ordered.slice(window.offset, window.offset + size)
      // only the page is asked what its reader may take back
      const seen = yield* asSeenBy(tenantId, batchId, { staff: shown }, as)
      return {
        staff: seen.staff,
        total: ordered.length,
        page: window.page,
        pageSize: size,
        roles,
      }
    }),

    previewAccessSync: Effect.fn('Assessment.previewAccessSync')(
      function* (tenantId, batchId, page, as) {
        yield* requireBatchAdministration(tenantId, batchId, as)
        const { changes } = yield* planAccessSync(tenantId, batchId)
        // the comparison itself is over the whole batch either way - there is
        // no partial answer to "what differs" - so the page is over its
        // result, and exists so a screen is not handed ten thousand rows
        const key = readQueryCursor(page.cursor, `access-sync:${batchId}`, ['text', 'text', 'uuid'])
        if (key === null) return yield* cursorUnusable()
        const after = key === undefined ? 0 : positionAfter(changes, key)
        const size = pageSize(page.limit, DEFAULT_PAGE_SIZE)
        const shown = changes.slice(after, after + size)
        const unitName = yield* namedFor(
          tenantId,
          as,
          shown.map((change) => change.orgNodeId),
        )
        const items = shown.map((change) => ({
          ...change,
          orgNodeName: unitName(change.orgNodeId),
        }))
        const last = items.at(-1)
        return {
          items,
          nextCursor:
            after + size < changes.length && last !== undefined
              ? encodeQueryCursor(`access-sync:${batchId}`, changeKey(last))
              : null,
          pendingTotal: changes.filter((change) => change.kind !== 'lapsed').length,
          lapsedTotal: changes.filter((change) => change.kind === 'lapsed').length,
        }
      },
    ),

    applyAccessSync: Effect.fn('Assessment.applyAccessSync')(
      function* (tenantId, batchId, input, as) {
        yield* requireBatchAdministration(tenantId, batchId, as)
        return yield* withDb(
          transaction(
            Effect.gen(function* () {
              // The same lock every other write on this batch takes, and the
              // reason this one needs it: two administrators pressing sync at
              // the same moment both saw the same source as new and both
              // inserted it, and the loser met a unique index as a database
              // fault - a 500 for having been second. What the organization
              // withdrew is revoked through rbac, which takes the tenant's lock
              // after this one, the order every write here asks in.
              const locked = yield* lockManagedBatch(tenantId, batchId, as)
              // A closed round takes on nobody new and no more of anybody:
              // accepting would widen what it hands out the day it reopens.
              // What the organization took back still goes, below - that
              // only narrows, and it is the one way such a record ends.
              if (locked.status === 'archived' && input.accept.length > 0) {
                return yield* new BatchReadOnly()
              }
              const assignments = yield* applicableAssignments(tenantId, batchId)
              // recomputed inside the transaction rather than trusted from the
              // request: the selection says which change and how much of it, and
              // both are intersected with what the organization offers right now
              const { changes } = yield* planAccessSync(tenantId, batchId)
              const offered = new Map(
                changes
                  .filter((change) => change.kind !== 'lapsed')
                  .map((change) => [`${change.kind}/${change.id}`, change]),
              )
              const byAssignment = new Map(assignments.map((row) => [row.assignmentId, row]))
              let merged = 0
              const taken = new Set<string>()
              for (const choice of input.accept) {
                const key = `${choice.kind}/${choice.id}`
                // the same change named twice is one change, not a second
                // acceptance meeting the first at a unique index
                if (taken.has(key)) continue
                taken.add(key)
                const change = offered.get(key)
                if (!change) continue
                const chosen = new Set(choice.permissions)
                const permissions = change.permissions.filter((code) => chosen.has(code))
                if (permissions.length === 0) continue
                if (choice.kind === 'new') {
                  const assignment = byAssignment.get(choice.id)
                  if (!assignment) continue
                  yield* acceptAccessSource({
                    tenantId,
                    batchId,
                    roleAssignmentId: assignment.assignmentId,
                    subjectId: assignment.userId,
                    origin: 'inherited',
                    permissions,
                    acceptedBy: as.userId,
                  })
                } else {
                  yield* acceptPermissions(tenantId, choice.id, permissions)
                }
                merged += 1
              }
              // What the organization took back goes with it, whether or not
              // anybody ticked anything: the withdrawal is already in effect,
              // and a ceiling that outlives it would let the same capability
              // flow back unasked the day the role is handed out again. It is
              // also the only way the page stops saying so - a standing fact
              // reported as news is a notice nobody can ever put down.
              let cleared = 0
              for (const change of changes) {
                if (change.kind !== 'lapsed') continue
                yield* dropAcceptedPermissions(tenantId, change.id, change.permissions)
                cleared += 1
              }
              if (cleared > 0) {
                // An appointment this batch made is its record's to end: once
                // the record goes, nothing could ever revoke it again. Closing
                // the record is the batch's own housekeeping, so it asks no
                // appointment authority of whoever applied the sync.
                for (const assignmentId of yield* explicitAssignments(
                  tenantId,
                  batchId,
                  'emptied',
                )) {
                  yield* rbac.revokeAssignment({
                    tenantId,
                    assignmentId,
                    resource: batchResource(batchId),
                    actor: as,
                    authority: 'record-closing',
                  })
                }
                yield* dropEmptyAccessSources(tenantId, batchId)
              }
              return { merged, cleared }
            }),
          ),
        ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
      },
    ),

    setAccessDeny: Effect.fn('Assessment.setAccessDeny')(function* (tenantId, batchId, input, as) {
      yield* requireBatchAdministration(tenantId, batchId, as)
      if (input.userId === as.userId) {
        return yield* new AccessInvalid({ reason: 'self-adjustment' })
      }
      if (!BATCH_STAFF_CODES.includes(input.permission as never)) {
        return yield* new AccessInvalid({ reason: 'permission-not-known' })
      }
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            const locked = yield* lockManagedBatch(tenantId, batchId, as)
            // lifting a deny on a closed round hands a capability back for
            // the day it reopens; imposing one only narrows, and stays open
            if (locked.status === 'archived' && !input.denied) {
              return yield* new BatchReadOnly()
            }
            yield* setAccessDenyRow({
              tenantId,
              batchId,
              subjectId: input.userId,
              permissionCode: input.permission,
              denied: input.denied,
              actorId: as.userId,
              reason: input.reason ?? null,
            })
            return yield* asSeenBy(tenantId, batchId, yield* readAccess(tenantId, batchId), as)
          }),
        ),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
    }),

    staffOptions: Effect.fn('Assessment.staffOptions')(function* (tenantId, batchId, request, as) {
      yield* requireBatchAdministration(tenantId, batchId, as)
      const nodes = yield* dieQuery(
        withDb(batchUnits(tenantId, batchId, yield* rbac.listAuthorizedScope(as, BATCH_MANAGE))),
      )
      const userIds = [...new Set(listed(request.userIds ?? []))]
      const orgNodeIds = [...new Set(listed(request.orgNodeIds ?? []))]
      // every pair below is its own authorization question, and the write
      // refuses a selection this large anyway: answering it was work for
      // nothing, a few database reads per pair
      if (userIds.length * orgNodeIds.length > MAX_STAFF_PAIRS) {
        return yield* new AccessInvalid({ reason: 'too-many' })
      }
      if (userIds.length === 0 || orgNodeIds.length === 0) return { nodes, roles: [] }
      // every unit has to be one of this round's own, or bringing somebody in
      // would be a way of handing out authority anywhere in the tenant
      if (!orgNodeIds.every((id) => nodes.some((node) => node.id === id))) {
        return { nodes, roles: [] }
      }
      // Every pair, because the write is every pair and it is all or nothing.
      // A role is offered only where it would be accepted for the whole
      // selection; anywhere it would not, the first refusal is the one shown,
      // since that is the one somebody has to resolve first.
      const refusals = new Map<string, { name: string; refusal: RoleRefusal }>()
      for (const userId of userIds) {
        for (const orgNodeId of orgNodeIds) {
          const grantable = yield* rbac.listGrantableRoles({
            tenantId,
            actor: as,
            userId,
            orgNodeId,
          })
          const offered = new Set(grantable.map((role) => role.id))
          for (const role of grantable) {
            const held = refusals.get(role.id)
            if (held === undefined) {
              refusals.set(role.id, { name: role.name, refusal: role.refusal })
              continue
            }
            if (held.refusal === null) held.refusal = role.refusal
          }
          // a role this pair was not offered at all is unavailable for the
          // selection, whatever another pair had to say about it
          for (const [roleId, held] of refusals) {
            if (!offered.has(roleId) && held.refusal === null) held.refusal = 'unavailable'
          }
        }
      }
      // and one more rule of this domain's own: a batch may only hand out
      // what a batch may hand out. A role reaching past that is shown and
      // refused rather than hidden, like the ones rbac refused.
      const roles: { id: string; name: string; refusal: RoleRefusal }[] = []
      for (const [id, held] of refusals) {
        if (held.refusal !== null) {
          roles.push({ id, name: held.name, refusal: held.refusal })
          continue
        }
        const carried = yield* rbac.getRolePermissions(tenantId, id)
        const delegatable =
          carried.length > 0 && carried.every((code) => BATCH_STAFF_CODES.includes(code as never))
        roles.push({ id, name: held.name, refusal: delegatable ? null : 'beyond-batch' })
      }
      return { nodes, roles }
    }),

    addStaff: Effect.fn('Assessment.addStaff')(function* (tenantId, batchId, input, as) {
      yield* requireBatchAdministration(tenantId, batchId, as)
      const now = yield* Clock.currentTimeMillis
      if (input.validUntil !== undefined && input.validUntil <= now) {
        return yield* new AccessInvalid({ reason: 'expiry-in-past' })
      }
      // The pairs are what this costs, and the two lists are bounded
      // separately, so their product is not. Refused before anything is
      // read: every pair becomes an assignment written inside one
      // transaction, and a request nobody can finish holds the tenant
      // against everybody else while it tries.
      const pairs = new Set(input.userIds).size * new Set(input.orgNodeIds).size
      if (pairs > MAX_STAFF_PAIRS) return yield* new AccessInvalid({ reason: 'too-many' })
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            // the lock every write on this batch takes, and the status read
            // under it: a closed round appoints nobody
            const locked = yield* lockManagedBatch(tenantId, batchId, as)
            if (locked.status === 'archived') return yield* new BatchReadOnly()
            // The accepted ceiling and the appointment must read the same
            // role, under the tenant lock that orders role edits as well as
            // grants. A role changed while this request waited is not the
            // role whose permissions it saw before waiting.
            const carried = yield* rbac.getRolePermissions(tenantId, input.roleId)
            if (carried.length === 0) return yield* new AccessInvalid({ reason: 'role-not-usable' })
            for (const code of carried) {
              if (!BATCH_STAFF_CODES.includes(code as never)) {
                return yield* new AccessInvalid({ reason: 'permission-not-delegatable' })
              }
            }
            const nodes = yield* nodesByIds(tenantId, input.orgNodeIds)
            if (nodes.length !== new Set(input.orgNodeIds).size) {
              return yield* new AccessInvalid({ reason: 'node-not-found' })
            }
            const people = yield* namesOf(tenantId, input.userIds)
            if (people.length !== new Set(input.userIds).size) {
              return yield* new AccessInvalid({ reason: 'user-not-found' })
            }
            // The batch's own question, and the only one this module still
            // answers: is this a unit the round is actually in. Otherwise
            // staffing a batch is a way of granting authority anywhere in
            // the tenant. Everything about WHO may hand WHAT to WHOM -
            // grant-manage reach, the appointment rules, eligibility, the
            // no-escalation measure, nobody appointing themselves - runs
            // inside rbac when the grant is created, the same path every
            // org-side grant walks (§CLAUDE 访问模型).
            const units = yield* batchUnits(
              tenantId,
              batchId,
              yield* rbac.listAuthorizedScope(as, BATCH_MANAGE),
            )
            for (const orgNodeId of new Set(input.orgNodeIds)) {
              if (!units.some((unit) => unit.id === orgNodeId)) {
                return yield* new AccessInvalid({ reason: 'node-out-of-batch' })
              }
            }
            // What already stands, asked before anything is written. The
            // unique index would catch it, but as a constraint violation the
            // port turns into a refusal of authority - so an administrator
            // who may do this, and whose only mistake is that it is already
            // done, was told they were not allowed to.
            const standing = yield* rbac.listApplicableAssignments({
              tenantId,
              codes: [...BATCH_STAFF_CODES],
              nodeIds: [...new Set(input.orgNodeIds)],
              resource: batchResource(batchId),
            })
            const alreadyHeld = new Set(
              standing
                .filter(
                  (held) =>
                    held.resourceId === batchId &&
                    held.roleId === input.roleId &&
                    held.coverage === 'subtree',
                )
                .map((held) => `${held.userId}:${held.orgNodeId}`),
            )
            for (const userId of new Set(input.userIds)) {
              for (const orgNodeId of new Set(input.orgNodeIds)) {
                if (alreadyHeld.has(`${userId}:${orgNodeId}`)) {
                  return yield* new AccessInvalid({ reason: 'already-staffed' })
                }
              }
            }
            // Every pair, in one transaction: half of a request nobody
            // finished is worse than none of it, because what is missing is
            // invisible next to what went in.
            for (const userId of new Set(input.userIds)) {
              for (const orgNodeId of new Set(input.orgNodeIds)) {
                // One act, two records: the tenant's assignment, confined to
                // this batch, and this batch accepting exactly what it carries
                // today. Even here the ceiling is written down - a shared
                // reviewer role that gains a capability next month must not
                // widen this round.
                const assignmentId = yield* rbac.createScopedAssignment({
                  tenantId,
                  subjectId: userId,
                  roleId: input.roleId,
                  orgNodeId,
                  includeDescendants: true,
                  resource: batchResource(batchId),
                  ...(input.validUntil !== undefined ? { validUntil: input.validUntil } : {}),
                  actor: as,
                })
                yield* acceptAccessSource({
                  tenantId,
                  batchId,
                  roleAssignmentId: assignmentId,
                  subjectId: userId,
                  origin: 'explicit',
                  permissions: carried,
                  acceptedBy: as.userId,
                })
                // an appointment to the same place that ran out is what this
                // one renews: its record would stand beside the new one as a
                // lapsed entry nobody asked to keep
                yield* dropLapsedExplicitSources({
                  tenantId,
                  batchId,
                  subjectId: userId,
                  roleId: input.roleId,
                  orgNodeId,
                  keep: assignmentId,
                })
              }
            }
            return yield* asSeenBy(tenantId, batchId, yield* readAccess(tenantId, batchId), as)
          }),
        ),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
    }),

    removeStaff: Effect.fn('Assessment.removeStaff')(function* (tenantId, batchId, sourceId, as) {
      yield* requireBatchAdministration(tenantId, batchId, as)
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            yield* lockManagedBatch(tenantId, batchId, as)
            // Open on a closed round too. It only narrows, and an appointment
            // this batch made can be revoked nowhere else: refusing it here
            // would leave the grant standing for as long as the archive does.
            const source = yield* oneAccessSource(tenantId, batchId, sourceId)
            if (!source) return yield* new AccessInvalid({ reason: 'source-not-found' })
            if (source.subjectId === as.userId) {
              return yield* new AccessInvalid({ reason: 'self-adjustment' })
            }
            // Only what this batch handed out itself. An inherited assignment
            // belongs to the tenant: the batch can refuse what it offers, and
            // that is what a deny is for.
            if (source.origin !== 'explicit') {
              return yield* new AccessInvalid({ reason: 'source-not-explicit' })
            }
            // Taking somebody off the job takes their appointment back, and
            // that asks what giving it did: whoever may not appoint the office
            // there may not empty it either (ruled 2026-09-25).
            yield* rbac.revokeAssignment({
              tenantId,
              assignmentId: source.roleAssignmentId,
              resource: batchResource(batchId),
              actor: as,
              authority: 'appointment',
            })
            yield* dropAccessSource(tenantId, source.id)
            return yield* asSeenBy(tenantId, batchId, yield* readAccess(tenantId, batchId), as)
          }),
        ),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
    }),
  }
}
