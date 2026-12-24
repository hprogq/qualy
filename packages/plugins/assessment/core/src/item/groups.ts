import { Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { MAX_SCORE_GROUPS } from '../api/items.ts'
import { lockBatch } from '../batch/db.ts'
import {
  BatchNotFound,
  BatchReadOnly,
  ScoreGroupInvalid,
  ScoreGroupVersionConflict,
} from '../errors.ts'
import { announce } from '../live/events.ts'
import { scaledAmount } from '../scoring/builtins.ts'
import {
  bumpScoreGroupsVersion,
  deleteGroups,
  groupsOf,
  insertGroup,
  updateGroup,
} from './group-db.ts'
import type { ItemDeps } from './deps.ts'
import { groupsView, type ScoreGroupView } from './views.ts'

// The sections questions count in, and what each of them may come to.

export interface ScoreGroupSpec {
  readonly id?: string
  /**
   * The group this one adds up into. A tree, because the rules are one: a
   * sports cap inside a wider activities cap is how a real regulation reads
   * (§8.5 amended), and a flat list can only say one of the two.
   *
   * Never absent: leaving it out used to read as "top level", which turned a
   * partial payload into a flattening of the whole tree.
   */
  readonly parentGroupId: string | null
  readonly name: string
  readonly cap: string | null
  readonly floor: string | null
  readonly sortOrder?: number
}

/** a group the round does not have yet */
export interface NewScoreGroup {
  readonly name: string
  readonly cap: string | null
  readonly floor: string | null
  /**
   * What it adds up into: a group of the round, or one listed before it, by
   * its place in the list. Null for the one everything else is inside.
   */
  readonly into: { readonly id: string } | { readonly at: number } | null
}

export interface ReplaceScoreGroupsInput {
  readonly groups: readonly ScoreGroupSpec[]
  /** the tree's version as the caller read it; a stale one is refused */
  readonly expectedVersion: number
  readonly reason?: string
}

export type ReplaceGroupsError =
  | BatchNotFound
  | BatchReadOnly
  | AccessDenied
  | ScoreGroupInvalid
  | ScoreGroupVersionConflict

export interface GroupMethods {
  readonly replaceScoreGroups: (
    tenantId: string,
    batchId: string,
    input: ReplaceScoreGroupsInput,
    as: Principal,
  ) => Effect.Effect<{ groups: readonly ScoreGroupView[]; version: number }, ReplaceGroupsError>
  /**
   * Groups put beside the ones there are, which stay exactly as they are.
   *
   * For a caller that has only something to add. It never saw the rest of
   * the tree as its own to send back, so nothing somebody else saved
   * meanwhile is in its way or at its mercy.
   */
  readonly addScoreGroups: (
    tenantId: string,
    batchId: string,
    groups: readonly NewScoreGroup[],
    as: Principal,
  ) => Effect.Effect<
    {
      groups: readonly ScoreGroupView[]
      /** the ids of the new ones, in the order they were given */
      added: readonly string[]
    },
    BatchNotFound | BatchReadOnly | AccessDenied | ScoreGroupInvalid
  >
}

export const makeGroupMethods = (deps: ItemDeps): GroupMethods => {
  const { withDb } = deps

  /** an amount as the engine's integer, or null; the schema already vetted it */
  const scaled = (value: string | null) => (value === null ? null : scaledAmount(value))

  /**
   * Whether a group can never keep to both its limits. Compared as the
   * engine's own integers: a float comparison here would be a second
   * arithmetic beside the scoring one.
   */
  const crossed = ({
    cap,
    floor,
  }: {
    readonly cap: string | null
    readonly floor: string | null
  }) => cap !== null && floor !== null && scaled(floor)! > scaled(cap)!

  const replaceScoreGroups: GroupMethods['replaceScoreGroups'] = Effect.fn(
    'Assessment.replaceScoreGroups',
  )(function* (tenantId, batchId, input, as) {
    const specs = input.groups
    return yield* withDb(
      transaction(
        Effect.gen(function* () {
          const locked = yield* lockBatch(tenantId, batchId, as)
          if (!locked) return yield* new BatchNotFound()
          yield* deps.requireRosterReach(as, tenantId, batchId)
          if (locked.status === 'archived') return yield* new BatchReadOnly()
          // the whole tree arrives at once, so a payload composed against an
          // older one silently removes whatever it never saw; refused before
          // anything in it is read
          const version = locked.scoreGroupsVersion
          if (version !== input.expectedVersion) {
            return yield* new ScoreGroupVersionConflict({ currentVersion: version })
          }

          const existing = yield* groupsOf(tenantId, batchId)
          const existingById = new Map(existing.map((group) => [group.id, group]))
          const refusals: { reason: string; groupId: string | null; index?: number }[] = []
          for (const [index, spec] of specs.entries()) {
            if (spec.id !== undefined && !existingById.has(spec.id)) {
              refusals.push({ reason: 'group-not-found', groupId: spec.id, index })
            }
            if (crossed(spec)) {
              refusals.push({ reason: 'floor-above-cap', groupId: spec.id ?? null, index })
            }
          }
          // a group may only sit inside one of this batch's own, and the
          // nesting has to be a tree: a cycle would make "what does this
          // group add up to" a question with no answer
          const known = new Set([
            ...existingById.keys(),
            ...specs.flatMap((spec) => (spec.id ? [spec.id] : [])),
          ])
          const parentOf = new Map<string, string | null>()
          for (const [index, spec] of specs.entries()) {
            const parent = spec.parentGroupId
            if (parent !== null && !known.has(parent)) {
              refusals.push({ reason: 'parent-not-in-batch', groupId: spec.id ?? null, index })
            }
            if (parent !== null && spec.id !== undefined && parent === spec.id) {
              refusals.push({ reason: 'parent-is-self', groupId: spec.id, index })
            }
            if (spec.id !== undefined) parentOf.set(spec.id, parent)
          }
          for (const [index, spec] of specs.entries()) {
            if (spec.id === undefined) continue
            const seen = new Set<string>([spec.id])
            let step = parentOf.get(spec.id) ?? null
            while (step !== null) {
              if (seen.has(step)) {
                refusals.push({ reason: 'parent-cycle', groupId: spec.id, index })
                break
              }
              seen.add(step)
              step = parentOf.get(step) ?? null
            }
          }

          // The round has one paper, and the paper is the group everything
          // else sits inside: its ceiling is what the whole round is worth.
          // A second group with no parent would be a second paper.
          if (specs.filter((spec) => (spec.parentGroupId ?? null) === null).length > 1) {
            refusals.push({ reason: 'one-paper-only', groupId: null })
          }

          const submitted = new Set(specs.flatMap((spec) => (spec.id ? [spec.id] : [])))
          const removed = existing.filter((group) => !submitted.has(group.id))
          for (const group of removed) {
            // every question counts here, and not the number the same group
            // shows a reader: one still being composed is as good a reason to
            // keep the group as one already asked
            if (group.heldItemCount > 0) {
              refusals.push({ reason: 'group-has-items', groupId: group.id })
            }
            if (specs.some((spec) => spec.parentGroupId === group.id)) {
              refusals.push({ reason: 'group-has-children', groupId: group.id })
            }
          }

          // the audit diff, computed before anything is written: which rows
          // appeared, which went, and field by field what changed on the rest
          const changed: Record<string, unknown>[] = []
          let limitsChanged = false
          for (const [index, spec] of specs.entries()) {
            if (spec.id === undefined) continue
            const before = existingById.get(spec.id)
            if (before === undefined) continue
            const delta: Record<string, unknown> = { groupId: spec.id }
            if (before.name !== spec.name) delta['name'] = [before.name, spec.name]
            if (scaled(before.cap) !== scaled(spec.cap)) {
              delta['cap'] = [before.cap, spec.cap]
              limitsChanged = true
            }
            if (scaled(before.floor) !== scaled(spec.floor)) {
              delta['floor'] = [before.floor, spec.floor]
              limitsChanged = true
            }
            const order = spec.sortOrder ?? index
            if (before.sortOrder !== order) delta['sortOrder'] = [before.sortOrder, order]
            const parent = spec.parentGroupId
            if (before.parentGroupId !== parent) {
              delta['parentGroupId'] = [before.parentGroupId, parent]
              // moving a group inside another changes what a cap applies to
              limitsChanged = true
            }
            if (Object.keys(delta).length > 1) changed.push(delta)
          }
          const added = specs.filter((spec) => spec.id === undefined).map((spec) => spec.name)
          const isNoOp = added.length === 0 && removed.length === 0 && changed.length === 0

          // a cap or floor on a running round is scoring semantics: moving
          // one without a sentence saying why is refused (§32.8)
          const reason = input.reason?.trim() ?? ''
          if (locked.status === 'active' && limitsChanged && reason === '') {
            refusals.push({ reason: 'reason-required', groupId: null })
          }
          if (refusals.length > 0) return yield* new ScoreGroupInvalid({ refusals })
          if (isNoOp) return { groups: yield* groupsView(tenantId, batchId), version }

          // the surviving rows move first, the departing ones go last: the
          // parent key is RESTRICT and not deferrable, so a group whose child
          // is being reparented away can only leave once that child has
          // actually moved. Nothing points the other way - a spec naming a
          // removed group as its parent is refused above, and a group being
          // inserted has no id for anything to name yet.
          for (const [index, spec] of specs.entries()) {
            if (spec.id === undefined) {
              yield* insertGroup({
                tenantId,
                batchId,
                parentGroupId: spec.parentGroupId,
                name: spec.name,
                cap: spec.cap,
                floor: spec.floor,
                sortOrder: spec.sortOrder ?? index,
              })
            } else {
              yield* updateGroup({
                tenantId,
                batchId,
                id: spec.id,
                parentGroupId: spec.parentGroupId,
                name: spec.name,
                cap: spec.cap,
                floor: spec.floor,
                sortOrder: spec.sortOrder ?? index,
              })
            }
          }
          yield* deleteGroups(
            tenantId,
            batchId,
            removed.map((group) => group.id),
          )
          yield* bumpScoreGroupsVersion(tenantId, batchId)
          yield* deps.recordConfigChange(
            tenantId,
            batchId,
            locked.status,
            {
              scoreGroups: {
                ...(added.length > 0 ? { added } : {}),
                ...(removed.length > 0
                  ? { removed: removed.map((group) => ({ groupId: group.id, name: group.name })) }
                  : {}),
                ...(changed.length > 0 ? { changed } : {}),
              },
            },
            as.userId,
            reason === '' ? null : reason,
          )
          // A cap or a floor moves every participant's total, and the paper
          // is built out of these groups - so every screen showing either is
          // now showing the old arithmetic. Said inside the transaction, the
          // way the other configuration writes announce theirs.
          yield* announce(tenantId, batchId, [{ kind: 'item-changed' }, { kind: 'result-changed' }])
          return { groups: yield* groupsView(tenantId, batchId), version: version + 1 }
        }),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
    )
  })

  const addScoreGroups: GroupMethods['addScoreGroups'] = Effect.fn('Assessment.addScoreGroups')(
    function* (tenantId, batchId, wanted, as) {
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            const locked = yield* lockBatch(tenantId, batchId, as)
            if (!locked) return yield* new BatchNotFound()
            yield* deps.requireRosterReach(as, tenantId, batchId)
            if (locked.status === 'archived') return yield* new BatchReadOnly()
            const existing = yield* groupsOf(tenantId, batchId)
            const known = new Set(existing.map((group) => group.id))
            const refusals: { reason: string; groupId: null; index: number }[] = []
            const refused = (reason: string, index: number) =>
              refusals.push({ reason, groupId: null, index })
            let papers = existing.filter((group) => group.parentGroupId === null).length
            for (const [index, group] of wanted.entries()) {
              const { into } = group
              if (crossed(group)) refused('floor-above-cap', index)
              if (into === null) {
                papers += 1
                if (papers > 1) refused('one-paper-only', index)
              } else if ('id' in into ? !known.has(into.id) : !(into.at >= 0 && into.at < index)) {
                refused('parent-not-in-batch', index)
              }
            }
            if (existing.length + wanted.length > MAX_SCORE_GROUPS) {
              refused('too-many-groups', wanted.length - 1)
            }
            if (refusals.length > 0) return yield* new ScoreGroupInvalid({ refusals })
            if (wanted.length === 0) {
              return { groups: yield* groupsView(tenantId, batchId), added: [] }
            }

            // after everything there is, so that no group changes its place
            const after = Math.max(-1, ...existing.map((group) => group.sortOrder)) + 1
            const added: string[] = []
            for (const [index, { name, cap, floor, into }] of wanted.entries()) {
              added.push(
                yield* insertGroup({
                  tenantId,
                  batchId,
                  parentGroupId: into === null ? null : 'id' in into ? into.id : added[into.at]!,
                  name,
                  cap,
                  floor,
                  sortOrder: after + index,
                }),
              )
            }
            yield* bumpScoreGroupsVersion(tenantId, batchId)
            yield* deps.recordConfigChange(
              tenantId,
              batchId,
              locked.status,
              { scoreGroups: { added: wanted.map((group) => group.name) } },
              as.userId,
              null,
            )
            yield* announce(tenantId, batchId, [
              { kind: 'item-changed' },
              { kind: 'result-changed' },
            ])
            return { groups: yield* groupsView(tenantId, batchId), added }
          }),
        ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
      )
    },
  )

  return {
    replaceScoreGroups,

    addScoreGroups,
  }
}
