import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { filedOn } from '../../rules.ts'
import { answerAsk, type Ask, requestAsk } from '../asks.ts'
import type { Claim } from '../claims.ts'
import { addMinutes } from '../context.ts'
import { stageProof } from '../files.ts'
import type { Student } from '../world.ts'
import type { Filed, Picture, TermSetting } from './setting.ts'

// What students do with their claims in a term: sending them in, answering
// what a reviewer asks, and filing them again.

export const makeFiling = (
  term: TermSetting,
  /** has somebody look at a claim sent in */
  review: (entry: Filed, when: Date) => void,
) => {
  const { random, assessment, t, at, batch, participants, queue, itemOf, asStudent, filed } = term

  /** sends a claim in; `review` false leaves its judging to whoever scheduled it */
  const submit = (entry: Filed, review_ = true) =>
    Effect.gen(function* () {
      const sent = yield* assessment.setEntryStatus(
        t,
        entry.entryId,
        'in_review',
        asStudent(entry.student),
      )
      entry.status = 'in_review'
      entry.instanceId = sent.currentReviewInstanceId ?? null
      if (!review_) return
      const delay = random.int(3 * 60, 3 * 24 * 60)
      const when = addMinutes(queue.now, delay)
      review(entry, when < at(1, '19:00') ? addMinutes(at(1, '19:00'), random.int(0, 180)) : when)
    })

  /**
   * Files a claim. Left alone, a few stay drafts and the rest are sent and
   * reviewed as they come; an episode sends its own and judges it itself.
   */
  const file = (student: Student, claim: Claim, scripted = false, submitted = true) =>
    Effect.gen(function* () {
      const item = itemOf(claim.item)
      const me = asStudent(student)
      const proof = yield* stageProof(t, batch.id, item.id, claim.proof, claim.filename, me)
      const entry = yield* assessment.createEntry(
        t,
        {
          itemId: item.id,
          participantId: participants.get(student.id)!,
          payload: { ...filedOn(item.spec, claim.payload), proof: [proof] },
        },
        me,
      )
      const state: Filed = {
        entryId: entry.id,
        student,
        claim,
        instanceId: null,
        status: 'draft',
        revised: false,
        appealed: false,
        scripted,
        asked: null,
        payload: claim.payload,
        pictures: [claim.proof],
        attachments: [proof],
      }
      filed.push(state)
      if (!submitted) return state
      if (scripted) {
        yield* submit(state, false)
        return state
      }
      // a few are left as drafts and never sent
      if (random.chance(0.025)) return state
      yield* submit(state)
      return state
    })

  /** asks for what `ask` names at the step judging the claim now, and remembers it */
  const askOn = (entry: Filed, ask: Ask, as: Principal) =>
    Effect.tap(requestAsk(t, entry.instanceId!, ask, as), () =>
      Effect.sync(() => {
        entry.asked = ask
      }),
    )

  /** the student answers the open ask with what it names; looked at again later unless `review_` is false */
  const answer = (entry: Filed, review_ = true) =>
    Effect.gen(function* () {
      const ask = entry.asked
      if (ask === null) {
        return yield* Effect.die(new Error(`no ask recorded on ${entry.claim.item}`))
      }
      const answered = yield* answerAsk({
        tenantId: t,
        batchId: batch.id,
        itemId: itemOf(entry.claim.item).id,
        instanceId: entry.instanceId!,
        ask,
        as: asStudent(entry.student),
      })
      if (!answered || !review_) return
      review(entry, addMinutes(queue.now, random.int(4 * 60, 30 * 60)))
    })

  /**
   * Files the claim again. The files it already cites stay unless a new
   * picture replaces them or is added beside them; the note says what
   * changed, and by default claims nothing new was supplied.
   */
  const revise = (
    entry: Filed,
    options: {
      readonly payload?: Readonly<Record<string, unknown>>
      readonly note?: string
      readonly review?: boolean
      /** a picture taken again, in place of what the claim cited */
      readonly replace?: Picture
      /** a picture added beside what the claim cites */
      readonly add?: Picture
    } = {},
  ) =>
    Effect.gen(function* () {
      const me = asStudent(entry.student)
      const item = itemOf(entry.claim.item)
      const upload = (picture: Picture) =>
        stageProof(t, batch.id, item.id, picture.asset, picture.filename, me)
      if (options.replace !== undefined) {
        entry.attachments = [yield* upload(options.replace)]
        entry.pictures = [options.replace.asset]
      }
      if (options.add !== undefined) {
        entry.attachments = [...entry.attachments, yield* upload(options.add)]
        entry.pictures = [...entry.pictures, options.add.asset]
      }
      entry.payload = { ...entry.payload, ...options.payload }
      yield* assessment.appendEntryRevision(
        t,
        entry.entryId,
        {
          payload: { ...filedOn(item.spec, entry.payload), proof: [...entry.attachments] },
          note: options.note ?? '已核对材料，请重新审核',
        },
        me,
      )
      entry.revised = true
      yield* submit(entry, options.review ?? true)
    })

  return { submit, file, askOn, answer, revise }
}

export type Filing = ReturnType<typeof makeFiling>
