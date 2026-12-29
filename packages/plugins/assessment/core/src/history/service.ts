import { Effect, Layer } from 'effect'
import { type Orm, transaction, withDatabase } from '@qualy/plugin-database/server'
import { namesOf } from '../access/db.ts'
import { lifecycleEvents, oneBatch } from '../batch/db.ts'
import { BatchNotFound, MomentRefused, ScoringUnavailable } from '../errors.ts'
import { itemsOf, revisionsByIdOf } from '../item/db.ts'
import { deriveTimeline } from '../phase/engine/timeline.ts'
import { listPhaseRows } from '../phase/db.ts'
import { toSnapshots } from '../phase/plan.ts'
import {
  AssessmentRoundHistory,
  ItemTypeCatalog,
  ScoringDefinitionCatalog,
  ScoringRuntimeCatalog,
} from '../plugin.ts'
import {
  type Account,
  evaluateInto,
  type Evaluation,
  evaluationsOf,
  keyOf,
  ledgerInputOf,
  type ScoredItem,
} from '../scoring/accounts.ts'
import { formatAmount } from '../scoring/builtins.ts'
import { calcParticipant } from '../scoring/calc.ts'
import { participantRowByUser } from '../scoring/db.ts'
import { readScoringPlan } from '../scoring/read-plan.ts'
import { peopleOf, roundsTaking } from '../roster/taking-db.ts'
import { dieQuery } from '../server/context.ts'
import { orgTypesNamed, unitNames } from '../units/db.ts'
import {
  begunAt,
  claimsAt,
  claimVersionsOf,
  databaseNow,
  groupsAt,
  itemsAt,
  participantsAt,
  personClaimsSince,
  positionAt,
  roundAt,
  settle,
} from './db.ts'
import { conclusionsBetween, contestedBetween, countsAt, reviewingAt } from './counts-db.ts'
import type { ItemAsOf, PersonAsOf, StageWindow } from './types.ts'

// The round as it stood at any moment since it began, for whoever has to say
// what it came to then. The facts are read back from the notes the database
// kept; the versions they name are never rewritten; the arithmetic is the one
// an account is always scored by.

/** how much arithmetic is asked for at once, when it is a whole round's */
const SLICE = 1_000

/** moments are whole seconds: what a person can write down and read out */
const SECOND = 1_000

export const make = Effect.fn('AssessmentRoundHistory.make')(function* () {
  const provided = yield* withDatabase
  const withDb = <A, E>(effect: Effect.Effect<A, E, Orm>) => dieQuery(provided(effect))
  const itemTypes = yield* ItemTypeCatalog
  const scoring = yield* ScoringDefinitionCatalog

  const batchOf = (tenantId: string, batchId: string) =>
    Effect.flatMap(withDb(oneBatch(tenantId, batchId)), (batch) =>
      batch === null ? Effect.fail(new BatchNotFound()) : Effect.succeed(batch),
    )

  return AssessmentRoundHistory.of({
    round: Effect.fn('Assessment.roundFrame')(function* (tenantId, batchId) {
      const batch = yield* batchOf(tenantId, batchId)
      const [phases, events, begun, now] = yield* withDb(
        Effect.all([
          listPhaseRows(tenantId, batchId),
          lifecycleEvents(tenantId, batchId),
          begunAt(tenantId, batchId),
          databaseNow(),
        ]),
      )
      const archived = events
        .filter((event) => event.kind === 'archived')
        .map((event) => new Date(event.occurredAt).getTime())
      const plan = toSnapshots(phases)
      const timeline = deriveTimeline(plan, now)
      const startOf = (index: number) => {
        const entry = timeline[index]?.entry
        return entry === undefined || entry.kind === 'pending' ? null : entry.at
      }
      return {
        id: batch.id,
        name: batch.name,
        timezone: batch.timezone,
        status: batch.status as 'draft' | 'active' | 'archived',
        begunAt: begun === null ? null : Math.ceil(begun / SECOND) * SECOND,
        // a stage lasts until the next one begins, or until the round is
        // closed in the middle of it
        stages: plan.map(({ id, displayName, permissionProfile }, index): StageWindow => {
          const startsAt = startOf(index)
          const ends = [
            startOf(index + 1),
            ...archived.filter((at) => startsAt !== null && at >= startsAt),
          ].filter((at): at is number => at !== null)
          return {
            id,
            name: displayName,
            filing: permissionProfile.includes('assessment.entry.submit'),
            appeals: permissionProfile.includes('assessment.entry.appeal'),
            startsAt,
            endsAt: ends.length === 0 ? null : Math.min(...ends),
          }
        }),
      }
    }),

    participantOf: Effect.fn('Assessment.roundParticipant')(function* (tenantId, batchId, userId) {
      const batch = yield* batchOf(tenantId, batchId)
      if (batch.status === 'draft') return null
      const row = yield* withDb(participantRowByUser(tenantId, batchId, userId))
      return row?.id ?? null
    }),

    taking: Effect.fn('Assessment.roundsTaking')((tenantId, userId) =>
      withDb(roundsTaking(tenantId, userId)),
    ),

    people: Effect.fn('Assessment.roundPeople')((tenantId, batchId) =>
      withDb(peopleOf(tenantId, batchId)),
    ),

    moment: Effect.fn('Assessment.roundMoment')(function* (tenantId, batchId, wanted) {
      yield* batchOf(tenantId, batchId)
      const [begun, now] = yield* withDb(Effect.all([begunAt(tenantId, batchId), databaseNow()]))
      if (begun === null) return yield* new MomentRefused({ reason: 'round-not-begun' })
      const at = Math.floor((wanted ?? now) / SECOND) * SECOND + (wanted === null ? SECOND : 0)
      if (at < begun) return yield* new MomentRefused({ reason: 'before-round-began' })
      if (wanted !== null && at > now) return yield* new MomentRefused({ reason: 'in-the-future' })
      // now is the end of the second that has begun: nothing may be written
      // as of a moment somebody was already given
      yield* Effect.sleep(Math.max(0, at - now + 5))
      yield* withDb(settle(tenantId, batchId))
      const position = yield* withDb(positionAt(tenantId, batchId, at))
      if (position === null) return yield* new MomentRefused({ reason: 'before-round-began' })
      return { at, position }
    }),

    read: Effect.fn('Assessment.roundAsOf')(function* (tenantId, batchId, position) {
      const runtime = yield* ScoringRuntimeCatalog
      const found = yield* withDb(
        transaction(
          Effect.gen(function* () {
            const round = [...(yield* roundAt(tenantId, batchId, position)).values()][0]
            const items = [...(yield* itemsAt(tenantId, batchId, position))].filter(
              // one never published was never asked, and may be gone since
              ([, item]) => item.status !== 'draft' && item.revision !== null,
            )
            const people = [...(yield* participantsAt(tenantId, batchId, position))]
              .filter(([, person]) => person.status === 'active')
              .sort(([a], [b]) => (a < b ? -1 : 1))
            const units = [
              ...new Set(people.flatMap(([, { lineage }]) => lineage.map((step) => step.nodeId))),
            ]
            const kinds = [
              ...new Set(
                people.flatMap(([, { lineage }]) => lineage.map((step) => step.nodeTypeId)),
              ),
            ]
            return {
              round,
              items,
              people,
              groups: [...(yield* groupsAt(tenantId, batchId, position))],
              revisions: yield* revisionsByIdOf(
                tenantId,
                items.map(([, item]) => item.revision!),
              ),
              // when a question was first written, which never changes
              written: new Map(
                (yield* itemsOf(tenantId, batchId)).map((item) => [item.id, item.createdAt]),
              ),
              claims: yield* claimsAt(tenantId, batchId, position),
              names: new Map(
                (yield* namesOf(
                  tenantId,
                  people.map(([, person]) => person.user),
                )).map((one) => [one.id, one]),
              ),
              unitNames: yield* unitNames(tenantId, units),
              unitTypes: yield* orgTypesNamed(tenantId, kinds),
            }
          }),
          { isolation: 'repeatable read', readOnly: true },
        ),
      )
      if (found.round === undefined) {
        return yield* Effect.die(new Error(`round ${batchId} has no notes up to ${position}`))
      }

      const items = new Map<string, ScoredItem>()
      const itemViews: ItemAsOf[] = []
      for (const [id, item] of found.items) {
        const revision = found.revisions.get(item.revision!)
        const createdAt = found.written.get(id)
        if (revision === undefined || createdAt === undefined || item.status === 'draft') {
          return yield* Effect.die(new Error(`question ${id} is gone, and it was once asked`))
        }
        const plan = yield* Effect.orDie(readScoringPlan(revision))
        items.set(id, {
          id,
          title: item.title,
          scoreGroupId: item.group,
          sortOrder: item.order,
          status: item.status,
          createdAt,
          plan,
          derived: itemTypes.get(item.type)?.interaction === 'derived',
        })
        itemViews.push({
          id,
          title: item.title,
          type: item.type,
          status: item.status,
          groupId: item.group,
          order: item.order,
          revisionId: revision.id,
          revisionNo: revision.revisionNo,
          channels: revision.entryChannels,
          calculator: plan.calculator.ref,
          planHash: plan.planHash,
        })
      }
      const groups = found.groups.map(([id, group]) => ({
        id,
        parentGroupId: group.parent,
        name: group.name,
        cap: group.cap,
        floor: group.floor,
        sortOrder: group.order,
      }))
      const accounts = new Map(
        found.people.map(([id]) => [
          id,
          { groups, items, entries: [] as (typeof found.claims)[number][] } satisfies Account,
        ]),
      )
      for (const claim of found.claims) accounts.get(claim.participantId)?.entries.push(claim)

      // one piece of arithmetic for everybody it is about, a question's together
      const needed = new Map<string, Evaluation>()
      for (const account of accounts.values()) {
        for (const [key, one] of evaluationsOf(account)) needed.set(key, one)
      }
      const ordered = [...needed].sort(([, a], [, b]) => (a.item.id < b.item.id ? -1 : 1))
      const amounts = new Map<string, bigint | 'unavailable'>()
      const unscorable = new Set<string>()
      for (let from = 0; from < ordered.length; from += SLICE) {
        yield* evaluateInto(
          amounts,
          { tenantId, batchId },
          runtime,
          new Map(ordered.slice(from, from + SLICE)),
          (key) => unscorable.add(key),
        )
        if ([...amounts.values()].includes('unavailable')) return yield* new ScoringUnavailable()
      }

      return {
        name: found.round.name,
        timezone: found.round.timezone,
        materialRange: found.round.range,
        groups: groups.map(({ parentGroupId, sortOrder, ...group }) => ({
          ...group,
          parentId: parentGroupId,
          order: sortOrder,
        })),
        items: itemViews,
        unitTypes: found.unitTypes,
        people: found.people.map(([participantId, person]): PersonAsOf => {
          const account = accounts.get(participantId)!
          const missing = [...evaluationsOf(account)].filter(([key]) => unscorable.has(key))
          const named = found.names.get(person.user)
          return {
            participantId,
            userId: person.user,
            displayName: named?.displayName ?? '',
            businessNo: named?.businessNo ?? null,
            units: person.lineage.map(({ nodeId, nodeTypeId }) => ({
              id: nodeId,
              typeId: nodeTypeId,
              name: found.unitNames.get(nodeId) ?? '',
            })),
            claims: account.entries.map((claim) => {
              const amount = amounts.get(keyOf(claim.itemId, claim.recognition))
              return {
                entryId: claim.id,
                itemId: claim.itemId,
                source: claim.source,
                status: claim.status,
                revisionId: claim.revisionId,
                submittedRevisionId: claim.submittedRevisionId,
                recognitionId: claim.recognitionId,
                recognition: claim.recognitionId === null ? null : claim.recognition,
                filedAt: claim.createdAt,
                decidedAt: claim.decidedAt,
                worth:
                  claim.status === 'approved' && typeof amount === 'bigint'
                    ? formatAmount(amount)
                    : null,
              }
            }),
            account:
              missing.length > 0 ? null : calcParticipant(scoring, ledgerInputOf(account, amounts)),
            unscorable: [...new Set(missing.map(([, { item }]) => item.id))],
          }
        }),
      }
    }),

    versions: Effect.fn('Assessment.versionsOf')(function* (tenantId, { items, claims }) {
      return yield* withDb(
        Effect.gen(function* () {
          const asked = yield* revisionsByIdOf(tenantId, items)
          return {
            items: new Map(
              [...asked].map(([id, { formConfig, displayConfig, scoringConfig }]) => [
                id,
                { formConfig, displayConfig, scoringConfig },
              ]),
            ),
            claims: yield* claimVersionsOf(tenantId, claims),
          }
        }),
      )
    }),

    claimsSince: Effect.fn('Assessment.claimsSince')(
      function* (tenantId, batchId, participantId, position) {
        return yield* withDb(personClaimsSince(tenantId, batchId, participantId, position))
      },
    ),

    reviewing: Effect.fn('Assessment.reviewingAt')(function* (tenantId, batchId, moments) {
      return yield* withDb(reviewingAt(tenantId, batchId, moments))
    }),

    counts: Effect.fn('Assessment.roundCounts')(function* (tenantId, batchId, position) {
      return yield* withDb(countsAt(tenantId, batchId, position))
    }),

    conclusions: Effect.fn('Assessment.conclusions')(function* (tenantId, claims, period) {
      return yield* withDb(conclusionsBetween(tenantId, claims, period.after, period.until))
    }),

    contested: Effect.fn('Assessment.contested')(function* (tenantId, participantId, period) {
      return yield* withDb(contestedBetween(tenantId, participantId, period.after, period.until))
    }),
  })
})

export const roundHistoryLayer = Layer.effect(AssessmentRoundHistory, make())
