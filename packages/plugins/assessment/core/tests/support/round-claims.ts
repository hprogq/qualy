import { Effect } from 'effect'
import { sql } from 'kysely'
import { runSql } from '@qualy/plugin-database/testkit'
import { Assessment } from '../../src/server/index.ts'
import { twoFactScoring } from './catalogs.ts'
import { REVIEW_OPEN } from './review-rounds.ts'
import {
  decideReviewAtCurrentStage,
  determined,
  requestSupplementAtCurrentStage,
  runningBatch,
  seed,
} from './round.ts'

// A round whose claims stand in every way a claim can stand, on a question
// whose level is determined from what was filed and whose place only a
// reviewer says.

export const LEVEL_SLOT = 'claimed-level-slot'
const FORM = {
  fields: [
    { id: 'name', key: 'name', type: 'text', label: 'Contest' },
    {
      id: 'claimed-level',
      key: LEVEL_SLOT,
      type: 'choice',
      label: 'Level',
      options: [
        { value: 'national', label: 'National' },
        { value: 'provincial', label: 'Provincial' },
      ],
    },
    { id: 'held', key: 'held', type: 'date', label: 'Held on' },
    { id: 'proof', key: 'files', type: 'attachment', label: 'Proof' },
  ],
}
export const LEVEL = 'field:claimed-level'

export const contestRound = (slug: string) =>
  Effect.gen(function* () {
    const f = yield* seed(slug)
    const assessment = yield* Assessment
    const g = yield* runningBatch(f, {
      profile: [...REVIEW_OPEN, 'assessment.review.reopen'],
      scoring: twoFactScoring,
      escalation: [
        {
          id: 'second',
          label: 'Second look',
          selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
          quorum: { type: 'any' },
        },
      ],
    })
    yield* runSql(sql`update assessment_items set max_entries = null, title = 'Contests'
                       where tenant_id = ${f.t} and id = ${g.item.id}`)
    yield* runSql(sql`update assessment_item_revisions set form_config = ${JSON.stringify(FORM)}::jsonb
                       where tenant_id = ${f.t} and item_id = ${g.item.id}`)
    yield* runSql(sql`update users set business_no = case id
                         when ${f.s1} then '2301' when ${f.s2} then '2302' when ${f.s3} then '2401' end
                       where id in (${f.s1}, ${f.s2}, ${f.s3})`)
    const reviewer = f.principal(f.reviewer)
    const people = { [g.p1]: f.s1, [g.p2]: f.s2, [g.p3]: f.s3 }
    /** a claim of somebody's, handed in as this */
    const claim = (participantId: string, payload: Record<string, unknown>) =>
      Effect.gen(function* () {
        const as = f.principal(people[participantId]!)
        const entry = yield* assessment.createEntry(
          f.t,
          { itemId: g.item.id, participantId, payload },
          as,
        )
        const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', as)
        return { entryId: entry.id, instanceId: sent.currentReviewInstanceId! }
      })
    const pass = (
      instanceId: string,
      values: { readonly level: string; readonly ordinal: number },
      reason?: string,
    ) =>
      decideReviewAtCurrentStage(
        assessment,
        f.t,
        instanceId,
        {
          decision: 'approve',
          recognition: {
            values: determined(g.item, values),
            ...(reason === undefined ? {} : { reason }),
          },
        },
        reviewer,
      )
    const refuse = (instanceId: string, comment: string) =>
      decideReviewAtCurrentStage(
        assessment,
        f.t,
        instanceId,
        { decision: 'reject', comment },
        reviewer,
      )
    const ask = (instanceId: string, instructions: string) =>
      requestSupplementAtCurrentStage(
        assessment,
        f.t,
        instanceId,
        { instructions, requirements: [{ label: 'photo', kind: 'file', required: true }] },
        reviewer,
      )
    return { f, g, assessment, reviewer, claim, pass, refuse, ask }
  })

/** the same round with six claims in it, one standing in each way */
export const filledRound = (slug: string) =>
  Effect.gen(function* () {
    const round = yield* contestRound(slug)
    const { f, g, claim, pass, refuse, ask, assessment } = round
    const filed = (name: string, level: string, held: string) => ({
      name,
      [LEVEL_SLOT]: level,
      held,
    })
    const moved = yield* claim(g.p1, filed('Alpha cup', 'national', '2026-04-01'))
    const passed = yield* claim(g.p2, filed('Alpha cup', 'national', '2026-04-02'))
    const refused = yield* claim(g.p1, filed('Beta cup', 'provincial', '2026-05-01'))
    const asked = yield* claim(g.p2, filed('Gamma cup', 'provincial', '2026-05-02'))
    const waiting = yield* claim(g.p1, filed('Delta cup', 'national', '2026-06-01'))
    // nobody holds the review role where the third student stands
    const stuck = yield* claim(g.p3, filed('Alpha cup', 'provincial', '2026-06-02'))
    yield* pass(moved.instanceId, { level: 'provincial', ordinal: 2 }, 'the certificate says so')
    yield* pass(passed.instanceId, { level: 'national', ordinal: 1 })
    yield* refuse(refused.instanceId, 'too blurry')
    yield* ask(asked.instanceId, 'the other side, please')
    // a draft is its owner's business, and so is one taken back
    yield* assessment.createEntry(
      f.t,
      { itemId: g.item.id, participantId: g.p1, payload: filed('Draft', 'national', '2026-06-03') },
      f.principal(f.s1),
    )
    return { ...round, claims: { moved, passed, refused, asked, waiting, stuck } }
  })
