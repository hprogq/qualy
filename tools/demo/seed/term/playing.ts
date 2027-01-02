import { Effect } from 'effect'
import { HELD_LAST_SEMESTER, typedMonth } from '../../calendar.ts'
import { sql } from 'kysely'
import { runSql } from '@qualy/plugin-database/testkit'
import { SCRIPTED_APPEALS, type ScriptedAppeal } from '../../catalog.ts'
import { SCRIPTED_ASKS } from '../asks.ts'
import type { Claim } from '../claims.ts'
import { addMinutes } from '../context.ts'
import { type Episode, EPISODE_DOORS, TRIAL_ITEM } from '../episodes.ts'
import { decideReviewAtCurrentStage, longestTime } from '../review-stage.ts'
import { voidedDescription } from '../stages.ts'
import type { Deciding } from './deciding.ts'
import type { Filing } from './filing.ts'
import type { Judge, JudgeOf } from './judging.ts'
import type { Recording } from './recording.ts'
import type { makeRerouting } from './rerouting.ts'
import type { Filed, TermSetting } from './setting.ts'

// The term of the student a visitor signs in as, written out (episodes.ts).

/** when the contest of the certificate issued a semester late was held */
const HELD_BEFORE = typedMonth(HELD_LAST_SEMESTER)

export const playEpisodes = (
  term: TermSetting,
  told: {
    readonly judgeOf: JudgeOf
    readonly filing: Filing
    readonly recording: Recording
    readonly deciding: Deciding
    readonly rerouteCompetition: ReturnType<typeof makeRerouting>
  },
) => {
  const {
    world,
    episodes,
    persona,
    assessment,
    t,
    lead,
    counsellors,
    at,
    batch,
    participants,
    present,
    onLeave,
    queue,
    itemOf,
    asStudent,
    announcement,
  } = term
  const { judgeOf, rerouteCompetition } = told
  const { file, askOn, answer, revise } = told.filing
  const { recordFor } = told.recording
  const { approveWith, walk, determinedWith, dated } = told.deciding
  // the counsellor a visitor signs in as keeps the records these episodes make
  const recorder = counsellors[0]!

  const play = (episode: Episode, order: number) => {
    const held: { entry?: Filed } = {}
    // episodes of one term keep a few minutes apart
    const on = (
      days: number,
      time: string,
      run: (entry: Filed) => Effect.Effect<void, unknown, unknown>,
    ) => queue.at(addMinutes(at(days, time), order * 7), 'episode', () => run(held.entry!))
    const fileAt = (days: number, time: string, claim: Claim) =>
      queue.at(addMinutes(at(days, time), order * 7), 'episode', () =>
        Effect.map(file(persona, dated(claim), true), (entry) => {
          held.entry = entry
        }),
      )
    /** the step judging now, as whoever sits there sees it */
    const judged = (
      entry: Filed,
      act: (judge: Judge) => Effect.Effect<unknown, unknown, unknown>,
    ) =>
      Effect.gen(function* () {
        const judge = yield* judgeOf(entry.instanceId!, entry.student)
        if (judge === null) return yield* Effect.die(new Error(`episode ${episode.kind}: no judge`))
        yield* act(judge)
      })
    const approveNow =
      (comment?: string, override?: Readonly<Record<string, unknown>>) => (entry: Filed) =>
        judged(entry, (judge) =>
          Effect.tap(approveWith(entry, judge, override, comment), () =>
            Effect.sync(() => {
              entry.status = 'approved'
            }),
          ),
        )
    const rejectNow = (reason: string, comment: string) => (entry: Filed) =>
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
    const appeal = (reason: ScriptedAppeal) => (entry: Filed) =>
      Effect.gen(function* () {
        const round = yield* assessment.appealEntry(
          t,
          entry.entryId,
          { reason: SCRIPTED_APPEALS[reason] },
          asStudent(entry.student),
        )
        entry.appealed = true
        entry.instanceId = round.id
      })

    switch (episode.kind) {
      case 'supplement': {
        const { ask } = SCRIPTED_ASKS.placeInList
        fileAt(0, '20:30', episode.claim!)
        on(1, '19:30', (entry) => judged(entry, (judge) => askOn(entry, ask, judge.as)))
        on(2, '12:10', (entry) => answer(entry, false))
        on(2, '20:40', approveNow())
        return
      }
      case 'revise':
        fileAt(0, '21:00', episode.claim!)
        on(
          1,
          '19:50',
          rejectNow(
            '现有材料不足以支持申报内容',
            '仅有志愿服务平台的时长截图，请补充服务单位盖章的服务证明',
          ),
        )
        on(2, '13:00', (entry) =>
          revise(entry, {
            payload: { evidence: 'certificate' },
            note: '已补充服务单位盖章的志愿服务证明',
            add: { asset: 'service-1', filename: '志愿服务证明.jpg' },
            review: false,
          }),
        )
        on(3, '19:30', approveNow())
        return
      case 'rounds':
        fileAt(0, '21:10', episode.claim!)
        on(1, '20:05', rejectNow('证明材料无法清晰辨识', '证书照片模糊，请重新上传清晰的证书'))
        on(2, '12:30', (entry) =>
          revise(entry, {
            note: '已重新拍摄证书',
            replace: { asset: 'campus-2', filename: '荣誉证书.jpg' },
            review: false,
          }),
        )
        on(
          2,
          '20:15',
          rejectNow(
            '申报内容与证明材料不一致',
            '证书上为第二名，与申报的第一名不一致，请核对后修改',
          ),
        )
        on(3, '12:40', (entry) =>
          revise(entry, {
            payload: episode.corrected ?? {},
            note: '已按证书改为第二名',
            review: false,
          }),
        )
        on(3, '20:10', approveNow())
        return
      case 'return':
        fileAt(0, '21:30', episode.claim!)
        on(1, '10:30', (entry) =>
          Effect.gen(function* () {
            yield* assessment.interveneOnEntry(
              t,
              entry.entryId,
              {
                kind: 'return-for-revision',
                reason: '证书为团体奖项，请补充赛事成绩册中本队所在页，证明本人为参赛队员',
                within: yield* longestTime(assessment, t, batch.id, lead),
              },
              lead,
            )
            entry.status = 'needs_revision'
          }),
        )
        on(1, '20:30', (entry) =>
          revise(entry, {
            note: '已上传赛事成绩册中本队所在页',
            add: { asset: 'roster-1', filename: '赛事成绩册.jpg' },
            review: false,
          }),
        )
        on(2, '19:40', approveNow())
        return
      case 'panel':
        fileAt(1, '20:00', episode.claim!)
        on(2, '19:30', (entry) =>
          judged(entry, (judge) =>
            decideReviewAtCurrentStage(
              assessment,
              t,
              entry.instanceId!,
              {
                decision: 'escalate',
                reason: '认定标准存在争议',
                comment: '证书只写参赛队获奖、未列队员，能否按该生获奖认定请专业负责人核定',
              },
              judge.as,
            ),
          ),
        )
        on(3, '10:00', (entry) => walk(entry, { kind: 'approve' }, 4 * 60))
        return
      case 'appeal-corrected': {
        // filed with the wrong certificate; the right one comes in answer
        // to an ask made inside the appeal
        const { ask } = SCRIPTED_ASKS.rightCertificate
        fileAt(0, '22:00', episode.claim!)
        on(
          1,
          '20:20',
          rejectNow('申报内容与证明材料不一致', '所附证书为市级程序设计竞赛，与申报的竞赛不符'),
        )
        on(9, '10:40', appeal('wrongCertificate'))
        on(9, '15:00', (entry) => judged(entry, (judge) => askOn(entry, ask, judge.as)))
        on(9, '20:10', (entry) => answer(entry, false))
        on(10, '10:00', (entry) =>
          walk(entry, { kind: 'approve', comment: '补充的获奖证书真实有效，予以认定' }, 5 * 60),
        )
        return
      }
      case 'appeal-upheld':
        fileAt(1, '21:00', episode.claim!)
        on(
          2,
          '20:00',
          rejectNow(
            '相关时间不在有效范围内',
            `证书写明活动在 ${HELD_BEFORE} 举办，不在本学期材料范围内`,
          ),
        )
        on(9, '11:10', appeal('issuedThisTerm'))
        on(9, '18:00', (entry) =>
          walk(
            entry,
            {
              kind: 'reject',
              reason: '相关时间不在有效范围内',
              comment: `经复核，该活动于 ${HELD_BEFORE} 举办，属上一学期，维持原决定`,
            },
            5 * 60,
          ),
        )
        return
      case 'reopen': {
        const { ask } = SCRIPTED_ASKS.correctedList
        fileAt(0, '20:50', episode.claim!)
        on(1, '20:30', approveNow('官网公示名单中该生为二等奖，按公示名单认定', { rank: 2 }))
        on(...EPISODE_DOORS.reopen.at, (entry) =>
          Effect.gen(function* () {
            const round = yield* assessment.reopenEntry(
              t,
              entry.entryId,
              { reason: '组委会已发布获奖名单更正公告，该生奖项与原认定不符，请复核' },
              recorder,
            )
            entry.instanceId = round.id
          }),
        )
        on(6, '14:30', (entry) => judged(entry, (judge) => askOn(entry, ask, judge.as)))
        on(6, '20:40', (entry) => answer(entry, false))
        on(7, '10:00', (entry) =>
          walk(
            entry,
            {
              kind: 'approve',
              override: { rank: 1 },
              comment: '按组委会更正后的获奖名单认定为一等奖',
            },
            4 * 60,
          ),
        )
        return
      }
      case 'raise':
        fileAt(1, '20:40', episode.claim!)
        on(2, '19:50', approveNow())
        on(12, '10:00', (entry) =>
          Effect.gen(function* () {
            const values = yield* determinedWith(entry, { participation: '0.5' })
            yield* assessment.redetermineEntry(
              t,
              entry.entryId,
              {
                decision: 'approve',
                recognition: { values },
                reason: '经核对活动通知，工作人员参与分为 0.5 分，原认定按观众计算',
              },
              lead,
            )
          }),
        )
        return
      case 'revoke': {
        // the same afternoon filed twice, and both approved; the second
        // is the one the inspection office revokes
        const earlier: { entry?: Filed } = {}
        queue.at(addMinutes(at(0, '21:10'), order * 7), 'episode', () =>
          Effect.map(file(persona, episode.first!, true), (entry) => {
            earlier.entry = entry
          }),
        )
        queue.at(addMinutes(at(1, '20:10'), order * 7), 'episode', () =>
          approveNow()(earlier.entry!),
        )
        fileAt(2, '21:40', episode.claim!)
        on(3, '21:00', approveNow())
        on(12, '10:20', (entry) =>
          Effect.gen(function* () {
            yield* assessment.redetermineEntry(
              t,
              entry.entryId,
              {
                decision: 'reject',
                reason: '与本学期另一条「图书馆志愿服务」申报为同一次活动，按重复申报处理',
              },
              lead,
            )
            entry.status = 'rejected'
          }),
        )
        return
      }
      case 'record-void': {
        const recorded: { entryId?: string } = {}
        queue.at(addMinutes(at(2, '16:30'), order * 7), 'episode', () =>
          Effect.gen(function* () {
            yield* recordFor(
              'moral-other',
              [persona],
              { value: '-0.5', basis: '寝室违规使用大功率电器，宿管中心通报' },
              '学生公寓管理中心通报',
              recorder,
            )
            const row = (
              (yield* runSql(sql`
                select e.id from entries e
                 where e.participant_id = ${participants.get(persona.id)!}
                   and e.item_id = ${itemOf('moral-other').id}
                   and e.source = 'record'
                 order by e.created_at desc, e.id desc limit 1`)) as { rows: { id: string }[] }
            ).rows[0]!
            recorded.entryId = row.id
          }),
        )
        queue.at(addMinutes(at(...EPISODE_DOORS['record-void'].at), order * 7), 'episode', () =>
          Effect.asVoid(
            assessment.interveneOnEntry(
              t,
              recorded.entryId!,
              {
                kind: 'void',
                reason: '经宿管中心复核，违规电器属同寝室他人，撤销对该生的扣分',
              },
              recorder,
            ),
          ),
        )
        return
      }
      case 'item-void': {
        fileAt(0, '20:10', episode.claim!)
        // a few classmates tried the new question too
        const others = present
          .filter(
            (one) =>
              one.id !== persona.id &&
              !world.personas.has(one.id) &&
              !onLeave.some((away) => away.id === one.id),
          )
          .sort((a, b) => b.activity - a.activity)
          .slice(0, 5)
        others.forEach((student, index) =>
          queue.at(addMinutes(at(0, '21:00'), index * 23), 'episode', () =>
            Effect.asVoid(
              // with the platform's record of their own, the one shared picture
              file(
                student,
                {
                  ...episode.claim!,
                  payload: { ...episode.claim!.payload, hours: 8 },
                  proof: 'practice-2',
                },
                true,
              ),
            ),
          ),
        )
        // the lead voids it, and says so where the batch announced it
        queue.at(addMinutes(at(1, '11:00'), order * 7), 'episode', () =>
          Effect.gen(function* () {
            yield* assessment.setItemStatus(
              t,
              itemOf(TRIAL_ITEM.key).id,
              {
                status: 'voided',
                reason: '本题与「社会实践与志愿服务」重复，已停用，请在该题申报',
              },
              lead,
            )
            announcement.text = voidedDescription(announcement.text)
            yield* assessment.updateBatch(
              t,
              batch.id,
              { descriptionMd: announcement.text, reason: '试行题目已停用，同步更新批次说明' },
              lead,
            )
          }),
        )
        const refiled: { entry?: Filed } = {}
        queue.at(addMinutes(at(1, '20:40'), order * 7), 'episode', () =>
          Effect.map(file(persona, episode.refiled!, true), (entry) => {
            refiled.entry = entry
          }),
        )
        queue.at(addMinutes(at(2, '20:00'), order * 7), 'episode', () =>
          approveNow()(refiled.entry!),
        )
        return
      }
      case 'reroute':
        fileAt(1, '21:00', episode.claim!)
        queue.at(addMinutes(at(3, '10:30'), order * 7), 'route-change', () =>
          rerouteCompetition(held),
        )
        return
    }
  }

  episodes.forEach((episode, order) => play(episode, order))
}
