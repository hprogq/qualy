import { Effect } from 'effect'
import { addMinutes, principalOf } from '../context.ts'
import { cet4ReportFor, PAPERS } from '../papers.ts'
import { randomStream } from '../random-stream.ts'
import { CORRECTED_REPORT } from '../selection-scenes.ts'
import type { Acts } from './acts.ts'
import type { JudgeFor } from './judging.ts'
import type { SelectionSetting } from './setting.ts'

// The qualifying papers on the counsellor's desk.

export const playPapers = (setting: SelectionSetting, judgeFor: JudgeFor, acts: Acts) => {
  const { world, assessment, t, lead, ago, classLead, deskStories } = setting
  const {
    desk,
    scene,
    reviewing,
    pointerOf,
    decideAs,
    askAs,
    answerAs,
    appealAs,
    reviseAs,
    papersOf,
  } = acts

  // Each paper reaches a different, real stopping point. These are reserved
  // before the chance filings are queued, so ordinary reviews cannot finish
  // them before the account used in the demonstration opens its desk.
  for (const story of deskStories) {
    const entry = () => papersOf(story.student, story.item)
    const minute = randomStream('selection', 'desk-time', story.student.number, story.kind).int(
      0,
      25,
    )
    const at = (days: number, time: string, run: () => Effect.Effect<unknown, unknown, unknown>) =>
      scene(addMinutes(ago(days, time), minute), run)
    const classReviewers = (world.classLeads.get(story.student.classKey) ?? []).map((id) =>
      principalOf(t, id),
    )
    const settlePanel = () =>
      Effect.gen(function* () {
        for (let ballot = 0; ballot < classReviewers.length; ballot++) {
          const round = yield* pointerOf(entry())
          const view = yield* assessment.getReviewInstance(t, round!, lead)
          if (view.chain.stageId !== 'class-panel') break
          // A normal-stage reviewer who escalated is excluded from this
          // round's panel. Resolve its eligible reviewer after every ballot;
          // finished-stage reviewers cannot even read the current round.
          const judge = yield* judgeFor(round!)
          if (judge === null) {
            return yield* Effect.die(new Error('Selection panel has no eligible reviewer'))
          }
          yield* decideAs(entry(), judge.as, {
            decision: 'approve',
            comment: '已与班级考核记录核对，提交辅导员复核',
          })
        }
      })
    switch (story.kind) {
      case 'initial':
        break
      case 'revised':
        at(13, '10:00', () =>
          decideAs(entry(), desk, { decision: 'reject', ...PAPERS['transcript']!.refusal! }),
        )
        at(7, '19:00', () =>
          reviseAs(entry(), '已到教务处重新申请盖章成绩单', {
            replace: PAPERS['transcript']!.whole,
          }),
        )
        break
      case 'multiple-rounds':
        at(13, '11:00', () =>
          decideAs(entry(), desk, { decision: 'reject', ...PAPERS['cet4']!.refusal! }),
        )
        at(12, '20:00', () =>
          reviseAs(entry(), '已上传完整的成绩报告单', {
            replace: CORRECTED_REPORT.complete.asset,
          }),
        )
        at(10, '15:00', () =>
          decideAs(entry(), desk, {
            decision: 'reject',
            reason: '申报内容与证明材料不一致',
            comment: '完整报告单显示 531 分，填写为 562 分，请核对笔试成绩',
          }),
        )
        at(7, '20:00', () =>
          reviseAs(entry(), '已按完整报告单改正笔试成绩', {
            payload: { score: CORRECTED_REPORT.corrected.score },
          }),
        )
        break
      case 'awaiting-supplement':
        at(3, '14:00', () => askAs(entry(), desk))
        break
      case 'answered-supplement':
        at(4, '09:00', () => askAs(entry(), desk))
        at(2, '19:00', () => answerAs(entry()))
        break
      case 'appeal':
        at(10, '20:00', () =>
          decideAs(entry(), classReviewers[0]!, {
            decision: 'reject',
            ...PAPERS['conduct']!.refusal!,
          }),
        )
        if (reviewing) {
          at(5, '19:00', () => appealAs(entry(), 'pageLeftOut'))
          at(4, '20:00', () => askAs(entry(), classReviewers[1]!))
          at(3, '19:00', () => answerAs(entry()))
          at(2, '20:00', settlePanel)
        }
        break
      case 'reopen':
        at(12, '20:00', () => decideAs(entry(), classReviewers[0]!, { decision: 'approve' }))
        if (reviewing) {
          at(4, '11:00', () =>
            assessment.reopenEntry(
              t,
              entry().entryId,
              { reason: '学院复核发现考核表与班级登记的服务情况有出入，请重新核对原始记录' },
              desk,
            ),
          )
          at(3, '20:00', settlePanel)
        }
        break
      case 'escalated':
        at(8, '20:00', () =>
          decideAs(entry(), classReviewers[0]!, {
            decision: 'escalate',
            reason: '认定标准存在争议',
            comment: '跨学院志愿服务已在考核表列出，本班登记尚未补录，请复核其是否可认定',
          }),
        )
        at(7, '20:00', settlePanel)
        break
    }
  }

  // A class lead also has unfinished work of their own. Their classmates
  // judge their conduct; a counsellor handles these qualifying papers.
  if (classLead !== undefined) {
    scene(ago(3, '10:10'), () => askAs(papersOf(classLead, 'transcript'), desk))
    scene(ago(12, '11:40'), () =>
      decideAs(papersOf(classLead, 'cet4'), desk, {
        decision: 'reject',
        ...PAPERS['cet4']!.refusal!,
      }),
    )
    scene(ago(7, '21:10'), () =>
      reviseAs(papersOf(classLead, 'cet4'), '已补上完整成绩页，保留原来填写的笔试成绩', {
        replace: cet4ReportFor(papersOf(classLead, 'cet4').payload['score'])!,
      }),
    )
  }
}
