import { Effect } from 'effect'
import ExcelJS from 'exceljs'
import { sql } from 'kysely'
import type { Assessment } from '@qualy/plugin-assessment/testkit'
import { runSql } from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import type { ItemSpec } from '../../rules.ts'
import { stageWorkbook } from '../files.ts'
import { randomStream } from '../random-stream.ts'
import { historyBasis } from '../selection-scenes.ts'
import type { MajorKey, Student } from '../world.ts'
import type { Acts } from './acts.ts'
import type { SelectionSetting } from './setting.ts'

// What the college imports into the selection.

/** rows into an administrative question through its own template, determinations filled in */
const importInto = (
  assessment: Effect.Success<typeof Assessment>,
  t: string,
  batchId: string,
  item: { id: string; spec: ItemSpec },
  rows: readonly { student: Student; values: Record<string, string | number> }[],
  basis: string,
  as: Principal,
) =>
  Effect.gen(function* () {
    const template = yield* assessment.administrativeImportTemplate(t, item.id, 'zh-CN', as)
    const book = new ExcelJS.Workbook()
    yield* Effect.promise(() => book.xlsx.load(template.bytes as unknown as ArrayBuffer))
    const sheet = book.getWorksheet('行政认定')!
    const headers = (sheet.getRow(1).values as unknown[]).slice(1).map((cell) => String(cell ?? ''))
    const scoring = item.spec.scoring
    for (const row of rows) {
      const cells = headers.map((): string | number => '')
      cells[0] = row.student.number
      cells[1] = row.student.name
      for (const field of item.spec.fields) {
        const column = headers.indexOf(field.label)
        const value = row.values[field.key]
        if (column >= 0 && value !== undefined) cells[column] = value
      }
      if (scoring.kind === 'formula') {
        // a determination's column is headed by the formula's own title in the
        // sheet's language; the label is tried first, the declared order after
        const determined = headers
          .map((header, column) => ({ header, column }))
          .filter(({ header }) => header.startsWith('认定：'))
        Object.values(scoring.recognitions).forEach((recognition, order) => {
          const column =
            determined.find(({ header }) => header === `认定：${recognition.label}`)?.column ??
            determined[order]?.column
          const value =
            recognition.fromField === undefined ? undefined : row.values[recognition.fromField]
          if (column !== undefined && value !== undefined) cells[column] = value
        })
      }
      cells[headers.length - 1] = basis
      sheet.addRow(cells)
    }
    const bytes = Buffer.from(yield* Effect.promise(() => book.xlsx.writeBuffer()))
    const attachmentId = yield* stageWorkbook(t, bytes, `${item.spec.title}.xlsx`, as)
    const revision = (yield* assessment.getItem(t, item.id, as)).currentRevision!.id
    yield* assessment.commitAdministrativeImport(
      t,
      batchId,
      {
        attachmentId,
        itemId: item.id,
        expectedItemRevisionId: revision,
        defaultBasis: basis,
        confirmWarnings: true,
      },
      as,
    )
  })

export const importRecords = (setting: SelectionSetting, acts: Acts) => {
  const {
    history,
    assessment,
    t,
    lead,
    counsellors,
    ago,
    batch,
    items,
    cohort,
    sourceParticipants,
    applicants,
    others,
    participants,
    queue,
  } = setting
  const { desk, scene, recordOne } = acts

  queue.at(ago(15, '16:20'), 'import', () =>
    Effect.gen(function* () {
      const importer = counsellors[0]!
      // a place in the major and the major's size, over the whole grade,
      // applicants or not
      const bySize = new Map<MajorKey, number>()
      for (const student of cohort) bySize.set(student.major, (bySize.get(student.major) ?? 0) + 1)
      const ranked = new Map<MajorKey, Student[]>()
      for (const student of [...cohort].sort((a, b) => b.standing - a.standing)) {
        const list = ranked.get(student.major) ?? []
        list.push(student)
        ranked.set(student.major, list)
      }
      const gradesOf = (student: Student) => {
        const rank = (ranked.get(student.major) ?? []).indexOf(student) + 1
        const draw = randomStream('selection', 'grades', student.number)
        const average = (84 + student.standing * 13 + draw.next() * 1.5).toFixed(2)
        return { average, rank, size: bySize.get(student.major) ?? 1 }
      }
      // the registry's export dropped one applicant's row; the counsellor
      // records theirs by hand from the certificate the registry sends
      // three days on (the same applicant whose transcript lacks its stamp)
      const lateGrades = others[4]
      yield* importInto(
        assessment,
        t,
        batch.id,
        items.get('grades')!,
        applicants
          .filter((student) => student !== lateGrades)
          .map((student) => ({ student, values: gradesOf(student) })),
        '教务处前三学年成绩导出',
        importer,
      )
      if (lateGrades !== undefined) {
        const values = gradesOf(lateGrades)
        scene(ago(12, '10:00'), () =>
          recordOne('grades', lateGrades, values, '教务处补发成绩证明（导出时漏行）', desk),
        )
      }

      // Read the supplied batches once. An unfinished term is an explicit
      // provisional source, not an implicit live dependency of this import.
      const basis = historyBasis(history, queue.now)
      const rows: { student: Student; values: Record<string, string> }[] = []
      for (const student of applicants) {
        let moral = 0
        let sports = 0
        for (const [index, { batchId }] of history.entries()) {
          const participantId = sourceParticipants[index]!.get(student.id)!
          const result = yield* assessment.getParticipantResult(t, batchId, participantId, lead)
          const section = (name: string) =>
            Number(result.groups.find((group) => group.name === name)?.final ?? 0)
          moral += section('品德行为表现')
          sports += section('文体表现')
        }
        const terms = history.length
        const m = Math.round((moral / terms) * 100) / 100
        const s = Math.round((sports / terms) * 100) / 100
        rows.push({
          student,
          values: { moral: m.toFixed(2), sports: s.toFixed(2), combined: (m + s).toFixed(2) },
        })
      }
      // one row goes in with last year's averages: taken back four days
      // on, and the right ones recorded by hand
      const mistaken = others[5]
      const right = rows.find((row) => row.student === mistaken)
      const shifted = (values: Record<string, string>) => {
        const moral = Number(values['moral']) + 0.6
        const sports = Math.max(0, Number(values['sports']) - 0.35)
        return {
          moral: moral.toFixed(2),
          sports: sports.toFixed(2),
          combined: (moral + sports).toFixed(2),
        }
      }
      yield* importInto(
        assessment,
        t,
        batch.id,
        items.get('conduct-sports')!,
        rows.map((row) => (row === right ? { ...row, values: shifted(row.values) } : row)),
        basis,
        importer,
      )
      if (mistaken !== undefined && right !== undefined) {
        scene(ago(11, '15:00'), () =>
          Effect.gen(function* () {
            const entry = (
              (yield* runSql(sql`
                select e.id from entries e
                 where e.participant_id = ${participants.get(mistaken.id)!}
                   and e.item_id = ${items.get('conduct-sports')!.id}
                   and e.status <> 'voided'`)) as { rows: { id: string }[] }
            ).rows[0]!
            yield* assessment.interveneOnEntry(
              t,
              entry.id,
              { kind: 'void', reason: '导入时误用了上一学年的品德与文体均值' },
              desk,
            )
          }),
        )
        scene(ago(11, '15:10'), () =>
          recordOne(
            'conduct-sports',
            mistaken,
            right.values,
            `${basis}；更正导入时误用的往年均值`,
            desk,
          ),
        )
      }
    }),
  )
}
