import { randomUUID } from 'node:crypto'
import { Effect } from 'effect'
import ExcelJS from 'exceljs'
import type { Principal } from '@qualy/rbac-contract'
import type { FieldSpec } from '../../rules.ts'
import { stageWorkbook } from '../files.ts'
import type { Student } from '../world.ts'
import type { TermSetting } from './setting.ts'

// How the offices of a term put what they determined on record: a list
// imported, or people named one by one.

export const makeRecording = (term: TermSetting) => {
  const { assessment, t, batch, participants, itemOf } = term

  const importRows = (
    key: string,
    rows: readonly { student: Student; values: Record<string, string | number> }[],
    basis: string,
    as: Principal,
  ) =>
    Effect.gen(function* () {
      if (rows.length === 0) return
      const item = itemOf(key)
      const template = yield* assessment.administrativeImportTemplate(t, item.id, 'zh-CN', as)
      const book = new ExcelJS.Workbook()
      yield* Effect.promise(() => book.xlsx.load(template.bytes as unknown as ArrayBuffer))
      const sheet = book.getWorksheet('行政认定')!
      const headers = (sheet.getRow(1).values as unknown[])
        .slice(1)
        .map((cell) => String(cell ?? ''))
      const columnOf = (field: FieldSpec) => headers.findIndex((header) => header === field.label)
      for (const row of rows) {
        const cells = headers.map((): string | number => '')
        cells[0] = row.student.number
        cells[1] = row.student.name
        for (const field of item.spec.fields) {
          const value = row.values[field.key]
          if (value === undefined) continue
          const column = columnOf(field)
          if (column < 0) continue
          cells[column] =
            field.type === 'choice'
              ? (field.options.find((option) => option.value === value)?.label ?? String(value))
              : value
        }
        // an import is the office's own determination, so every determined
        // value is written out, from the field that would have pre-filled it
        const scoring = item.spec.scoring
        if (scoring.kind === 'formula') {
          const determined = headers
            .map((header, column) => ({ header, column }))
            .filter(({ header }) => header.startsWith('认定：'))
          Object.entries(scoring.recognitions).forEach(([, recognition], order) => {
            const column =
              determined.find(({ header }) => header === `认定：${recognition.label}`)?.column ??
              determined[order]?.column
            if (column === undefined || recognition.fromField === undefined) return
            const field = item.spec.fields.find((one) => one.key === recognition.fromField)
            if (field === undefined) return
            const value = row.values[field.key]
            if (value === undefined) return
            cells[column] =
              field.type === 'choice'
                ? (field.options.find((option) => option.value === value)?.label ?? String(value))
                : value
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
        batch.id,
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

  const recordFor = (
    key: string,
    people: readonly Student[],
    payload: Record<string, unknown>,
    basis: string,
    as: Principal,
  ) =>
    Effect.gen(function* () {
      if (people.length === 0) return
      const item = itemOf(key)
      // a record is the office's determination: each determined value is
      // written out, from the field that would have pre-filled it
      const stored = (yield* assessment.getItem(t, item.id, as)).currentRevision!.scoringConfig as {
        recognitions?: Record<string, { defaultFromFieldId: string | null }>
      }
      const values = Object.fromEntries(
        Object.entries(stored.recognitions ?? {}).flatMap(([id, recognition]) =>
          recognition.defaultFromFieldId === null
            ? []
            : [[id, payload[recognition.defaultFromFieldId]]],
        ),
      )
      const request = {
        itemId: item.id,
        target: {
          kind: 'people' as const,
          participantIds: people.map((one) => participants.get(one.id)!),
        },
        payload,
        ...(Object.keys(values).length === 0 ? {} : { recognition: { values } }),
        basis,
      }
      const seen = yield* assessment.previewAdministrativeRecord(t, batch.id, request, as)
      yield* assessment.recordAdministrativeBatch(
        t,
        batch.id,
        {
          ...request,
          excludedParticipantIds: [],
          expectedTargetFingerprint: seen.targetFingerprint,
          idempotencyKey: randomUUID(),
        },
        as,
      )
    })

  return { importRows, recordFor }
}

export type Recording = ReturnType<typeof makeRecording>
