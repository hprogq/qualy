import { cohortYear } from '../../calendar.ts'
import { Effect } from 'effect'
import {
  COMPETITIONS,
  RESEARCH_KINDS,
  RESEARCH_SUBJECTS,
  RESEARCH_TREATMENTS,
} from '../../catalog.ts'
import { addMinutes, awake, principalOf } from '../context.ts'
import { PROOF_ASSETS } from '../files.ts'
import { CET4_REPORTS, PAPERS } from '../papers.ts'
import { randomStream } from '../random-stream.ts'
import { decideReviewAtCurrentStage } from '../review-stage.ts'
import { CORRECTED_REPORT, SELECTION_AWARD_PROOFS } from '../selection-scenes.ts'
import type { Filing } from './filing.ts'
import { approval, type Form, type JudgeFor } from './judging.ts'
import { DAY, type SelectionSetting } from './setting.ts'

// What the applicants send in, and when.

export const fileApplications = (setting: SelectionSetting, { file }: Filing) => {
  const {
    ago,
    persona,
    classmates,
    classLead,
    applicants,
    others,
    cast,
    deskStories,
    queue,
    entryEnds,
  } = setting
  const fileVoid = (...args: Parameters<typeof file>) => Effect.asVoid(file(...args))

  for (const student of applicants) {
    // the persona's claims are written out below
    if (student.id === persona?.id) continue
    const random = randomStream('selection', 'filings', student.number)
    const deskStory = deskStories.find((scene) => scene.student.id === student.id)
    // the students the scenes follow file within the first two days
    const start = ago(16, '10:00').getTime() + random.next() * (cast.has(student.id) ? 2 : 8) * DAY
    const at = (offsetHours: number) =>
      new Date(Math.min(start + offsetHours * 3_600_000, entryEnds.getTime() - 3_600_000))
    // the students the scenes below follow send their papers in
    const lateStarter = random.chance(0.06) && !cast.has(student.id)
    // the forms the scenes below follow are left for them to judge
    const onDesk = (item: string) =>
      (item === 'conduct' && classmates.some((one) => one.id === student.id)) ||
      (item === 'transcript' && student === others[4]) ||
      item === deskStory?.item ||
      (student === classLead && ['application', 'transcript', 'cet4'].includes(item))
    // Some papers come in lacking something (papers.ts). The scenes' own
    // lack exactly what they are asked for or refused for: two classmates'
    // conduct forms their head teacher's page, one transcript its stamp.
    const flawedOnDesk = (item: string) =>
      item === deskStory?.item
        ? deskStory.flawed
        : item === 'conduct'
          ? student === classmates[1] || student === classmates[2]
          : student === classLead && item === 'application'
            ? false
            : true
    const report =
      deskStory?.kind === 'multiple-rounds'
        ? CET4_REPORTS.find((one) => one.score === CORRECTED_REPORT.original.score)!
        : random.pick(CET4_REPORTS)
    const papers = [
      ['application', {}],
      ['conduct', {}],
      ['transcript', {}],
      [
        'cet4',
        {
          'report-no': `${cohortYear(2024)}${random.int(10000000000, 99999999999)}`,
          score: report.score,
        },
      ],
    ] as const
    for (const [index, [item, payload]] of papers.entries()) {
      const paper = PAPERS[item]!
      const flawed = onDesk(item) ? flawedOnDesk(item) : random.chance(0.2)
      const whole = item === 'cet4' ? report.asset : paper.whole
      queue.at(at(index * 0.3), 'file', () =>
        Effect.asVoid(
          file(
            student,
            item,
            { ...payload },
            flawed ? paper.flawed : whole,
            paper.filename,
            !lateStarter && !(student === classLead && item === 'application'),
            onDesk(item),
          ),
        ),
      )
    }
    // the class lead a visitor signs in as has an award or two to show
    const drawn = Math.min(random.int(0, 6), Math.round(student.activity * 6))
    const competitions = student === classLead ? Math.max(2, drawn) : drawn
    for (let i = 0; i < competitions; i++) {
      const competition = random.weighted(COMPETITIONS)
      const award = random.pick(
        SELECTION_AWARD_PROOFS.filter((proof) => competition.levels.includes(proof.level)),
      )
      const certificate =
        award.proof === 'competition-1' && random.chance(0.12) ? 'competition-6' : award.proof
      queue.at(at(2 + i), 'file', () =>
        fileVoid(
          student,
          'competition',
          {
            name: competition.name,
            term: random.pick(['23-24-2', '24-25-1', '24-25-2', '25-26-1', '25-26-2']),
            level: award.level,
            rank: award.rank,
            team: award.team,
          },
          certificate,
          '获奖证书.jpg',
          !random.chance(0.05),
        ),
      )
    }
    const research = random.chance(0.45) || student === classLead ? random.int(1, 2) : 0
    let softwareFiled = false
    for (let i = 0; i < research; i++) {
      const kind = random.weighted(
        RESEARCH_KINDS.filter(
          (kind) =>
            kind.value === 'project_university' ||
            kind.value === 'project_provincial' ||
            (kind.value === 'software' && !softwareFiled),
        ),
      )
      const software = kind.value === 'software'
      softwareFiled ||= software
      const title = software
        ? '校园服务数据可视化平台 V1.0'
        : random.pick(RESEARCH_TREATMENTS).replace('{subject}', random.pick(RESEARCH_SUBJECTS))
      queue.at(at(10 + i), 'file', () =>
        fileVoid(
          student,
          'research',
          {
            title,
            term: random.pick(['24-25-1', '24-25-2', '25-26-1', '25-26-2']),
            kind: kind.value,
            role: software ? 'first' : 'lead',
            source: software ? `登记号 ${cohortYear(2025)}SR000000` : '大学生创新创业训练计划',
          },
          software
            ? PROOF_ASSETS.software[0]
            : kind.value === 'project_provincial'
              ? 'research-3'
              : PROOF_ASSETS.project[0],
          '成果证明.jpg',
          true,
        ),
      )
    }
  }
}

// The student a visitor signs in as sent one award in on the last
// evening; the step before the counsellor's, where the route has one,
// passed it within the hour, and it waits on the desk of the counsellor
// a visitor signs in as. Reviewers act in the day, so a run started in
// the small hours has that step taken the next morning, or not yet.
export const fileLastAward = (setting: SelectionSetting, judgeFor: JudgeFor, { file }: Filing) => {
  const { world, now, assessment, t, lead, persona, queue, entryEnds, filed } = setting
  if (persona === undefined) return
  const sentAt = new Date(entryEnds.getTime() - 5 * 3_600_000)
  const passedAt = awake(addMinutes(sentAt, 50))
  if (passedAt.getTime() < now.getTime())
    queue.at(passedAt, 'review', () =>
      Effect.gen(function* () {
        const entry = [...filed]
          .reverse()
          .find((one) => one.student.id === persona.id && one.item === 'competition')
        if (entry?.instanceId == null) return
        for (let step = 0; step < 3; step++) {
          const round = yield* assessment.getReviewInstance(t, entry.instanceId, lead)
          if (round.state !== 'active' || round.chain.stageId === 'counsellor') break
          const judge = yield* judgeFor(entry.instanceId)
          if (judge === null) break
          const form = judge.round.recognitionForm as Form
          yield* decideReviewAtCurrentStage(
            assessment,
            t,
            entry.instanceId,
            approval(form),
            judge.as,
          )
        }
        const desk = principalOf(t, world.staff.counsellors[0]!.id)
        const seen = yield* Effect.result(assessment.getReviewInstance(t, entry.instanceId, desk))
        if (seen._tag !== 'Success' || !seen.success.capabilities.canDecide)
          console.warn(
            "WARNING: the persona student's last award is not waiting for the counsellor persona",
          )
      }),
    )
  queue.at(sentAt, 'file', () =>
    Effect.asVoid(
      file(
        persona,
        'competition',
        {
          name: '中国大学生计算机设计大赛',
          term: '25-26-2',
          level: 'provincial',
          rank: 1,
          team: true,
        },
        'competition-1',
        '获奖证书.jpg',
        true,
        true,
      ),
    ),
  )
}
