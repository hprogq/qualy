import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, uuids } from '../db/sql.ts'
import { readScoringPlan } from '../scoring/read-plan.ts'
import {
  contradicted,
  recognitionFormFields,
  type RecognitionValues,
  seedFromEvidence,
} from '../scoring/recognition.ts'

// What an act determined otherwise than what was put to whoever did it: the
// determination before it in the round, the conclusion the round was opened
// to look at again, or what was filed.

export interface ActChange {
  /** the determinations that were changed, as the question names them */
  readonly fields: readonly { readonly id: string; readonly schema: unknown }[]
  readonly was: RecognitionValues
  readonly is: RecognitionValues
  /** a decided claim turned from one conclusion to the other */
  readonly turned: 'passed' | 'refused' | null
}

interface Compared {
  readonly id: string
  readonly is: RecognitionValues | null
  /** the last word before it on the same question, where there was one */
  readonly before: RecognitionValues | null
  readonly payload: unknown
  readonly revisionId: string
  readonly scoringPlan: unknown
  readonly turned: ActChange['turned']
}

/** the last thing determined in a round before an instant */
const saidBefore = (round: ReturnType<typeof sql.ref>, at: ReturnType<typeof sql.ref>) =>
  sql<RecognitionValues | null>`(
    select said.recognition_payload from review_events said
     where said.tenant_id = ri.tenant_id and said.review_instance_id = ${round}
       and said.recognition_payload is not null and said.created_at < ${at}
     order by said.created_at desc limit 1)`

/** the conclusion a round was opened to look at again */
const CONTESTED = sql<RecognitionValues | null>`(
  select seen."values" from entry_recognitions seen
   where seen.tenant_id = ri.tenant_id
     and (seen.id = ri.appealed_recognition_id or seen.review_instance_id = ri.appealed_instance_id)
   order by seen.created_at desc limit 1)`

const inRounds = (tenantId: string, ids: readonly string[]) =>
  db.query((k) =>
    k
      .selectFrom('ReviewEvent as re')
      .innerJoin('ReviewInstance as ri', (join) =>
        join.onRef('ri.tenantId', '=', 're.tenantId').onRef('ri.id', '=', 're.reviewInstanceId'),
      )
      .innerJoin('EntryRevision as er', (join) =>
        join.onRef('er.tenantId', '=', 'ri.tenantId').onRef('er.id', '=', 'ri.revisionId'),
      )
      .innerJoin('AssessmentItemRevision as ir', (join) =>
        join
          .onRef('ir.tenantId', '=', 'ri.tenantId')
          .onRef('ir.id', '=', 'ri.recognitionRevisionId'),
      )
      .select((eb) => [
        're.id as id',
        're.recognitionPayload as is',
        eb.fn
          .coalesce(
            saidBefore(sql.ref('ri.id'), sql.ref('re.created_at')),
            // a round moved onto another route goes on from the one it replaced
            saidBefore(sql.ref('ri.supersedes_instance_id'), sql.ref('re.created_at')),
            CONTESTED,
          )
          .as('before'),
        'er.payload as payload',
        'ir.id as revisionId',
        'ir.scoringPlan as scoringPlan',
        sql<ActChange['turned']>`null::text`.as('turned'),
      ])
      .where('re.tenantId', '=', tenantId)
      .where((eb) => eb('re.id', '=', eb.fn.any(uuids(ids))))
      .unionAll(
        k
          .selectFrom('ReviewVote as v')
          .innerJoin('ReviewPanel as pnl', (join) =>
            join.onRef('pnl.tenantId', '=', 'v.tenantId').onRef('pnl.id', '=', 'v.panelId'),
          )
          .innerJoin('ReviewInstance as ri', (join) =>
            join
              .onRef('ri.tenantId', '=', 'pnl.tenantId')
              .onRef('ri.id', '=', 'pnl.reviewInstanceId'),
          )
          .innerJoin('EntryRevision as er', (join) =>
            join.onRef('er.tenantId', '=', 'ri.tenantId').onRef('er.id', '=', 'ri.revisionId'),
          )
          .innerJoin('AssessmentItemRevision as ir', (join) =>
            join
              .onRef('ir.tenantId', '=', 'ri.tenantId')
              .onRef('ir.id', '=', 'ri.recognitionRevisionId'),
          )
          .select((eb) => [
            'v.id as id',
            'pnl.recognitionPayload as is',
            eb.fn
              .coalesce(saidBefore(sql.ref('ri.id'), sql.ref('pnl.created_at')), CONTESTED)
              .as('before'),
            'er.payload as payload',
            'ir.id as revisionId',
            'ir.scoringPlan as scoringPlan',
            sql<ActChange['turned']>`null::text`.as('turned'),
          ])
          .where('v.tenantId', '=', tenantId)
          .where((eb) => eb('v.id', '=', eb.fn.any(uuids(ids)))),
      )
      .execute(),
  )

/** what was determined outside any round: written with the event that records it, at its one instant */
const outsideRounds = (tenantId: string, ids: readonly string[]) =>
  db.query((k) =>
    k
      .selectFrom('EntryEvent as ee')
      .innerJoin('Entry as e', (join) =>
        join.onRef('e.tenantId', '=', 'ee.tenantId').onRef('e.id', '=', 'ee.entryId'),
      )
      .innerJoin('EntryRevision as er', (join) =>
        join
          .onRef('er.tenantId', '=', 'e.tenantId')
          .onRef('er.id', '=', 'e.lastSubmittedRevisionId'),
      )
      .leftJoin('EntryRecognition as made', (join) =>
        join
          .onRef('made.tenantId', '=', 'ee.tenantId')
          .onRef('made.entryId', '=', 'ee.entryId')
          .onRef('made.createdAt', '=', 'ee.createdAt')
          .on('made.source', '=', 'redetermination'),
      )
      .leftJoin('EntryRecognition as last', (join) =>
        join
          .onRef('last.tenantId', '=', 'made.tenantId')
          .onRef('last.id', '=', 'made.supersedesId'),
      )
      .innerJoin('AssessmentItemRevision as ir', (join) =>
        join
          .onRef('ir.tenantId', '=', 'er.tenantId')
          .on(sql<boolean>`ir.id = coalesce(made.item_revision_id, er.item_revision_id)`),
      )
      .select([
        'ee.id as id',
        'made.values as is',
        'last.values as before',
        'er.payload as payload',
        'ir.id as revisionId',
        'ir.scoringPlan as scoringPlan',
        sql<ActChange['turned']>`case ee.kind
          when 'approval-revoked' then 'refused'
          when 'rejection-overturned' then 'passed' end`.as('turned'),
      ])
      .where('ee.tenantId', '=', tenantId)
      .where((eb) => eb('ee.id', '=', eb.fn.any(uuids(ids))))
      .execute(),
  )

const changeOf = (one: Compared) =>
  Effect.gen(function* () {
    if (one.is === null) return { fields: [], was: {}, is: {}, turned: one.turned }
    const plan = yield* readScoringPlan({
      id: one.revisionId,
      scoringPlan: one.scoringPlan,
    }).pipe(Effect.option)
    if (plan._tag !== 'Some') return null
    const was = one.before ?? seedFromEvidence(plan.value, one.payload)
    const changed = new Set(contradicted(was, one.is))
    return {
      fields: (recognitionFormFields(plan.value) ?? []).filter(({ id }) => changed.has(id)),
      was,
      is: one.is,
      turned: one.turned,
    }
  })

/** what each of these acts changed, by the act; one that changed nothing, or cannot be compared, is absent */
export const changesOf = (
  tenantId: string,
  acts: readonly { readonly id: string; readonly source: string }[],
) =>
  Effect.gen(function* () {
    const inside = acts.filter(({ source }) => source !== 'outside').map(({ id }) => id)
    const outside = acts.filter(({ source }) => source === 'outside').map(({ id }) => id)
    const compared: readonly Compared[] = [
      ...(inside.length === 0 ? [] : yield* inRounds(tenantId, inside)),
      ...(outside.length === 0 ? [] : yield* outsideRounds(tenantId, outside)),
    ]
    const changes = new Map<string, ActChange>()
    for (const one of compared) {
      const change = yield* changeOf(one)
      if (change !== null && (change.fields.length > 0 || change.turned !== null))
        changes.set(one.id, change)
    }
    return changes
  })
