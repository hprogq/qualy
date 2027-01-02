import { Effect } from 'effect'
import { askFor } from '../asks.ts'
import { addMinutes, awake } from '../context.ts'
import { randomStream } from '../random-stream.ts'
import { decideReviewAtCurrentStage, longestTime } from '../review-stage.ts'
import { LIVE_SERVICE, type LiveTermScene } from '../term-scenes.ts'
import type { Deciding } from './deciding.ts'
import type { Filing } from './filing.ts'
import type { Judge, JudgeOf } from './judging.ts'
import type { Filed, TermSetting } from './setting.ts'

// The cases of a term that is still running, and the claim filed once its
// question reopens.

export const playLiveScenes = (
  term: TermSetting,
  told: {
    readonly judgeOf: JudgeOf
    readonly filing: Filing
    readonly deciding: Deciding
  },
) => {
  const { assessment, t, lead, counsellors, at, queue, liveScenes, asStudent } = term
  const { judgeOf } = told
  const { file, askOn, answer, revise } = told.filing
  const { approveWith, walk, dated } = told.deciding
  // the counsellor a visitor signs in as keeps the records these scenes make
  const recorder = counsellors[0]!

  /** Live cases stop at their actual unfinished step, ready for the next person to act. */
  const playLive = (scene: LiveTermScene, order: number) => {
    const held: { entry?: Filed } = {}
    const when = (days: number, time: string) => addMinutes(at(days, time), order * 3)
    const on = (
      days: number,
      time: string,
      action: (entry: Filed) => Effect.Effect<void, unknown, unknown>,
    ) => queue.at(when(days, time), 'live-scene', () => action(held.entry!))
    const judged = (
      entry: Filed,
      action: (judge: Judge) => Effect.Effect<unknown, unknown, unknown>,
    ) =>
      Effect.gen(function* () {
        const judge = yield* judgeOf(entry.instanceId!, entry.student)
        if (judge === null)
          return yield* Effect.die(new Error(`live scene ${scene.kind}: no available reviewer`))
        yield* action(judge)
      })
    const reject = (reason: string, comment: string) => (entry: Filed) =>
      judged(entry, (judge) =>
        Effect.tap(
          decideReviewAtCurrentStage(
            assessment,
            t,
            entry.instanceId!,
            { decision: 'reject', reason, comment },
            judge.as,
          ),
          () =>
            Effect.sync(() => {
              entry.status = 'rejected'
            }),
        ),
      )
    const escalate = (entry: Filed) =>
      judged(entry, (judge) =>
        decideReviewAtCurrentStage(
          assessment,
          t,
          entry.instanceId!,
          {
            decision: 'escalate',
            reason: '认定标准存在争议',
            comment: '申报涉及材料认定口径，请专业负责人合议后复核',
          },
          judge.as,
        ),
      )
    const draws = randomStream('live-term-review', scene.student.number, scene.kind)
    const toCounsellor = (entry: Filed): Effect.Effect<void, unknown, unknown> =>
      Effect.gen(function* () {
        const judge = yield* judgeOf(entry.instanceId!, entry.student)
        if (judge === null)
          return yield* Effect.die(new Error(`live scene ${scene.kind}: review ended too early`))
        if (judge.round.chain.stageId.startsWith('counsellor')) return
        if (judge.round.chain.route === 'normal') yield* escalate(entry)
        else yield* approveWith(entry, judge, undefined, '已核对现有材料，提请下一步复核')
        queue.at(awake(addMinutes(queue.now, draws.int(45, 100))), 'live-review', () =>
          toCounsellor(entry),
        )
      })
    const fresh = scene.kind === 'fresh' || scene.kind === 'draft'
    queue.at(when(fresh ? 10 : 0, fresh ? '15:30' : '20:00'), 'live-scene', () =>
      Effect.map(file(scene.student, dated(scene.claim), true, scene.kind !== 'draft'), (entry) => {
        held.entry = entry
      }),
    )
    if (fresh) return

    if (scene.kind === 'revised' || scene.kind === 'multiple-revisions') {
      on(
        1,
        '10:20',
        reject('现有材料不足以支持申报内容', '时长截图不足以证明服务内容，请上传服务单位证明'),
      )
      on(2, '12:10', (entry) =>
        revise(entry, {
          payload: { evidence: 'certificate' },
          note: '已补充服务单位出具的志愿服务证明',
          add: { asset: LIVE_SERVICE.confirmation, filename: '志愿服务证明.jpg' },
          review: false,
        }),
      )
      if (scene.kind === 'multiple-revisions') {
        on(
          2,
          '18:00',
          reject('现有材料不足以支持申报内容', '证明未载明本次服务的具体职责，请补充服务鉴定意见'),
        )
        on(3, '12:30', (entry) =>
          revise(entry, {
            note: '已补充服务单位盖章的鉴定意见，列明服务职责',
            add: { asset: LIVE_SERVICE.duty, filename: '服务鉴定意见.jpg' },
            review: false,
          }),
        )
      }
    }
    if (scene.kind === 'escalated') on(2, '10:00', escalate)
    if (scene.kind === 'appealed') {
      on(1, '15:00', reject('现有材料不足以支持申报内容', '现有证书未附赛事认定通知，暂不予认定'))
      on(9, '09:30', (entry) =>
        Effect.gen(function* () {
          const round = yield* assessment.appealEntry(
            t,
            entry.entryId,
            { reason: '赛事主办方已公布认定通知，请结合通知重新核对本次获奖材料' },
            asStudent(entry.student),
          )
          entry.appealed = true
          entry.instanceId = round.id
        }),
      )
    }
    if (scene.kind === 'reopened') {
      on(1, '14:00', (entry) => walk(entry, { kind: 'approve' }, 90))
      on(6, '10:00', (entry) =>
        Effect.gen(function* () {
          const round = yield* assessment.reopenEntry(
            t,
            entry.entryId,
            { reason: '组委会发布获奖名单更正公告，请复核原认定与更正内容是否一致' },
            recorder,
          )
          entry.instanceId = round.id
        }),
      )
    }
    if (scene.kind === 'returned') {
      on(9, '14:00', (entry) =>
        Effect.gen(function* () {
          yield* assessment.interveneOnEntry(
            t,
            entry.entryId,
            {
              kind: 'return-for-revision',
              reason: '现有参与证明未说明活动安排，请补充活动通知和本人参与情况后重新提交',
              within: yield* longestTime(assessment, t, term.batch.id, lead),
            },
            lead,
          )
          entry.status = 'needs_revision'
        }),
      )
      return
    }
    if (scene.counsellor) on(9, '11:00', toCounsellor)
    if (scene.kind === 'supplement-waiting' || scene.kind === 'supplement-answered') {
      on(10, '13:00', (entry) =>
        judged(entry, (judge) => {
          const ask = askFor({
            item: entry.claim.item,
            payload: entry.payload,
            proof: entry.pictures[0]!,
          })
          if (ask === undefined)
            return Effect.die(new Error('live supplement has no matching evidence request'))
          // what waits for a counsellor is the one's a visitor signs in as
          return askOn(entry, ask, scene.counsellor ? recorder : judge.as)
        }),
      )
      if (scene.kind === 'supplement-answered') on(10, '16:00', (entry) => answer(entry, false))
    }
  }

  liveScenes.forEach(playLive)
}

// the persona's certificate, filed once filing reopens for its question
export const playLateCertificate = (
  term: TermSetting,
  judgeOf: JudgeOf,
  { file }: Filing,
  { approveWith }: Deciding,
) => {
  const { persona, scoped, at, queue } = term
  if (scoped === undefined) return
  const held: { entry?: Filed } = {}
  queue.at(at(...scoped.persona.files), 'episode', () =>
    Effect.map(file(persona, scoped.persona.claim, true), (entry) => {
      held.entry = entry
    }),
  )
  queue.at(at(...scoped.persona.approved), 'episode', () =>
    Effect.gen(function* () {
      const entry = held.entry!
      const judge = yield* judgeOf(entry.instanceId!, entry.student)
      if (judge === null) {
        return yield* Effect.die(new Error("nobody can decide the persona's late certificate"))
      }
      yield* approveWith(entry, judge, undefined, undefined)
      entry.status = 'approved'
    }),
  )
}
