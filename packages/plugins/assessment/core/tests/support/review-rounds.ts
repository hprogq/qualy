import { Effect } from 'effect'
import { sql } from 'kysely'
import { runSql } from '@qualy/plugin-database/testkit'
import { Assessment } from '../../src/server/index.ts'
import { GATED, type Seeded } from './round.ts'

// The single review stage under attack. Who may judge is one SQL definition
// shared with submit's arrival check, so most cases here flip one conjunct -
// standing, acceptance, the gate, distance - and watch the queue, the
// decision and the submission refuse together.

export const REVIEW_OPEN = [...GATED, 'assessment.review.process', 'assessment.review.escalate']
/** the same round with escalation shut off, as an appeal window has it */
export const NO_DOUBTS = [...GATED, 'assessment.review.process']

/** an accepted source carrying review.process, the way a sync would write it */
export const accept = (t: string, batchId: string, subjectId: string, assignmentId: string) =>
  runSql(sql`
    with s as (
      insert into batch_access_sources (tenant_id, batch_id, role_assignment_id, subject_id, origin)
      values (${t}, ${batchId}, ${assignmentId}, ${subjectId}, 'explicit')
      returning tenant_id, id
    )
    insert into batch_access_source_permissions (tenant_id, source_id, permission_code)
    select tenant_id, id, 'assessment.review.process' from s`)

/** one student's entry, filed and submitted, back with its instance id */
export const submitted = (
  f: Seeded,
  g: { item: { id: string } },
  participantId: string,
  who: string,
) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    const as = f.principal(who)
    const entry = yield* assessment.createEntry(
      f.t,
      { itemId: g.item.id, participantId, payload: {} },
      as,
    )
    const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', as)
    return { entryId: entry.id, instanceId: sent.currentReviewInstanceId! }
  })
