import { Effect } from 'effect'
import { CADRE_POSTS } from '../../catalog.ts'
import library from '../../library.json' with { type: 'json' }
import type { Student } from '../world.ts'
import type { Recording } from './recording.ts'
import type { TermSetting } from './setting.ts'

// What the offices send during a term, and who goes on leave.

/** a value along a distribution given as evenly spaced quantiles */
const interpolate = (quantiles: readonly number[], u: number) => {
  const position = u * (quantiles.length - 1)
  const low = Math.floor(position)
  const high = Math.min(low + 1, quantiles.length - 1)
  return quantiles[low]! + (quantiles[high]! - quantiles[low]!) * (position - low)
}

export const recordOffices = (term: TermSetting, { importRows, recordFor }: Recording) => {
  const {
    world,
    plan,
    random,
    assessment,
    t,
    lead,
    counsellors,
    at,
    batch,
    items,
    participants,
    present,
    onLeave,
    queue,
  } = term

  const summary = library.terms[plan.term] as unknown as {
    students: number
    weightedByMajor: Record<string, number[]>
    numbers: Record<string, { frequencies?: Record<string, number>; quantiles?: number[] }>
    selfStudyAbsences: Record<string, number>
    moralOther: Record<string, number>
  }

  const byStanding = [...present].sort((a, b) => b.standing - a.standing)
  const frequencies = (name: string) => summary.numbers[name]?.frequencies ?? {}

  queue.at(at(1, '10:12'), 'import', () =>
    Effect.gen(function* () {
      const importer = counsellors[0]!
      // grades, as the dean's office exported them
      yield* importRows(
        'academic-base',
        present.map((student) => {
          const quantiles = summary.weightedByMajor[student.major] ?? summary.weightedByMajor['se']!
          const u = Math.min(0.999, 0.8 * student.standing + 0.2 * random.next())
          const score = Math.round(interpolate(quantiles, u) * 100) / 100
          return {
            student,
            values: {
              average: (Math.round((score / 0.75) * 100) / 100).toFixed(2),
              score: score.toFixed(2),
            },
          }
        }),
        '教务处本学期成绩导出',
        importer,
      )
      const allRound = frequencies('allRound')
      const excellent = byStanding.slice(0, allRound['2'] ?? 0)
      const good = byStanding.slice(excellent.length, excellent.length + (allRound['1'] ?? 0))
      yield* importRows(
        'all-round',
        [
          ...excellent.map((student) => ({ student, values: { tier: 'excellent' } })),
          ...good.map((student) => ({ student, values: { tier: 'good' } })),
        ],
        '教务处本学期成绩导出',
        importer,
      )
      const failingRows: { student: Student; values: Record<string, number> }[] = []
      const lowest = [...byStanding].reverse()
      let at_ = 0
      for (const [count, n] of Object.entries(frequencies('failing')).sort(
        (a, b) => Number(a[0]) - Number(b[0]),
      )) {
        for (let i = 0; i < n && at_ < lowest.length; i++) {
          failingRows.push({ student: lowest[at_++]!, values: { courses: -Number(count) } })
        }
      }
      yield* importRows('failing', failingRows, '教务处本学期成绩导出', importer)
      if (items.has('youth-study')) {
        const youth = Object.entries(frequencies('youthStudy'))
        const total = youth.reduce((sum, [, n]) => sum + n, 0)
        yield* importRows(
          'youth-study',
          present.map((student) => {
            let pickAt = random.next() * total
            let value = '1'
            for (const [score, n] of youth) {
              pickAt -= n
              if (pickAt < 0) {
                value = score
                break
              }
            }
            return { student, values: { score: Number(value).toFixed(2) } }
          }),
          '团委青年大学习完成情况',
          importer,
        )
      }
      // the dormitory office's list: whole rooms, the leader and three others
      const dorm = frequencies('dorm')
      const rooms = Math.min(dorm['1'] ?? 0, Math.floor(present.length / 4))
      const shuffled = [...present].sort(() => random.next() - 0.5)
      const dormRows: { student: Student; values: Record<string, string> }[] = []
      for (let room = 0; room < rooms; room++) {
        const members = shuffled.slice(room * 4, room * 4 + 4)
        const number = `${random.int(1, 12)}号楼${random.int(1, 6)}${String(random.int(1, 30)).padStart(2, '0')}`
        const average = (90 + random.next() * 8).toFixed(1)
        members.forEach((student, index) =>
          dormRows.push({
            student,
            values: { room: number, role: index === 0 ? 'leader' : 'member', average },
          }),
        )
      }
      yield* importRows('dorm', dormRows, '学生公寓管理中心卫生检查汇总', importer)
      // student posts, from the class committees and the student unions
      const cadreRows: { student: Student; values: Record<string, string> }[] = []
      const cadreCount = Object.values(
        (library.terms[plan.term] as unknown as { cadres: Record<string, { n: number }> }).cadres,
      ).reduce((sum, one) => sum + one.n, 0)
      const leading = new Set([...world.classLeads.values()].flat())
      const posted = [...present]
        .sort(
          (a, b) =>
            b.activity + (leading.has(b.id) ? 1 : 0) - (a.activity + (leading.has(a.id) ? 1 : 0)),
        )
        .slice(0, Math.max(cadreCount, 120))
      for (const student of posted) {
        const post = random.weighted(CADRE_POSTS)
        cadreRows.push({ student, values: { post: post.post, tier: post.tier } })
      }
      yield* importRows('cadre', cadreRows, '学院团委学生干部名单', importer)
    }),
  )

  queue.at(at(2, '15:40'), 'record', () =>
    Effect.gen(function* () {
      const recorder = counsellors[1]!
      const absences = Object.entries(summary.selfStudyAbsences)
      const pool = [...present].sort(() => random.next() - 0.5)
      let taken = 0
      for (const [count, n] of absences) {
        const people = pool.slice(taken, taken + Math.min(n, 40))
        taken += people.length
        yield* recordFor(
          'self-study',
          people,
          { absences: Number(count) },
          '年级早晚自习考勤统计',
          recorder,
        )
      }
      const reprimands = summary.moralOther['减分'] ?? 0
      if (reprimands > 0) {
        const people = pool.slice(taken, taken + Math.min(reprimands, 40))
        taken += people.length
        yield* recordFor(
          'moral-other',
          people,
          { value: '-0.5', basis: '早晚自习缺席五次以上，年级通报批评' },
          '年级通报（示例）',
          recorder,
        )
      }
      const praised = pool.slice(taken, taken + 1)
      yield* recordFor(
        'moral-other',
        praised,
        { value: '1', basis: '及时发现并上报同学心理危机，经辅导员核实' },
        '心理健康教育中心反馈',
        recorder,
      )
    }),
  )

  // leave taken during the term

  for (const student of onLeave) {
    if (!participants.has(student.id)) continue
    queue.at(at(6, '10:30'), 'leave', () =>
      Effect.asVoid(
        assessment.removeParticipants(
          t,
          batch.id,
          {
            whom: { participantIds: [participants.get(student.id)!] },
            reason: '本学期办理休学',
          },
          lead,
        ),
      ),
    )
  }
}
