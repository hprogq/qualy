import { randomUUID } from 'node:crypto'
import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { stageWorkbook } from '../files.ts'
import { filledTemplate } from '../lists.ts'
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
      const bytes = yield* Effect.promise(() =>
        filledTemplate(template.bytes, item.spec, rows, basis),
      )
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
          people: people.map((one) => participants.get(one.id)!),
        },
        payload,
        ...(Object.keys(values).length === 0 ? {} : { recognition: { values } }),
        basis,
      }
      const seen = yield* assessment.previewRecordTargets(t, batch.id, request, as)
      yield* assessment.recordForPeople(
        t,
        batch.id,
        {
          ...request,
          stamp: seen.stamp,
          idempotencyKey: randomUUID(),
        },
        as,
      )
    })

  return { importRows, recordFor }
}

export type Recording = ReturnType<typeof makeRecording>
