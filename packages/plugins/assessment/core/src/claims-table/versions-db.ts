import { Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { db } from '../db/sql.ts'
import { readScoringPlan } from '../scoring/read-plan.ts'
import { namingFieldsOf } from '../entry/summary.ts'
import { type FieldColumn, fieldColumnKey, fieldColumnsOf } from './columns.ts'
import { judgedColumnsOf } from './judged.ts'

/** every version of a question, or of all that are asked in the round */
const versionsOf = (tenantId: string, batchId: string, itemId: string | null) =>
  db.query((k) =>
    k
      .selectFrom('AssessmentItemRevision as ir')
      .innerJoin('AssessmentItem as i', (join) =>
        join.onRef('i.tenantId', '=', 'ir.tenantId').onRef('i.id', '=', 'ir.itemId'),
      )
      .select(['ir.id', 'ir.itemId', 'ir.formConfig', 'ir.displayConfig', 'ir.scoringPlan'])
      .select('i.currentRevisionId')
      .where('i.tenantId', '=', tenantId)
      .where('i.batchId', '=', batchId)
      .$if(itemId === null, (query) => query.where('i.status', '=', 'active'))
      .$if(itemId !== null, (query) => query.where('i.id', '=', itemId!))
      .orderBy('i.sortOrder')
      .orderBy('i.id')
      .orderBy('ir.revisionNo')
      .execute(),
  )

type Versions = Effect.Success<ReturnType<typeof versionsOf>>

const columnsOf = (rows: Versions) =>
  fieldColumnsOf(rows.find((row) => row.id === row.currentRevisionId) ?? null, rows)

/** a question's fields as columns, whichever version of its form each claim was filed under */
export const fieldColumnsOfItem = (tenantId: string, batchId: string, itemId: string) =>
  versionsOf(tenantId, batchId, itemId).pipe(Effect.map(columnsOf))

const judgedOf = (rows: Versions, locale: SupportedLocale) =>
  Effect.gen(function* () {
    const versions = yield* Effect.forEach(rows, (row) =>
      // a version this build cannot read tells what was filed under it, and
      // not what it was determined as
      readScoringPlan(row).pipe(
        Effect.option,
        Effect.map((plan) => ({ id: row.id, plan: plan._tag === 'Some' ? plan.value : null })),
      ),
    )
    return judgedColumnsOf(
      columnsOf(rows),
      rows[0]?.currentRevisionId ?? null,
      versions,
      locale,
    ) satisfies readonly FieldColumn[]
  })

/** the same with what its claims were determined as in them, and what only a reviewer determines */
export const judgedColumnsOfItem = (
  tenantId: string,
  batchId: string,
  itemId: string,
  locale: SupportedLocale,
) => versionsOf(tenantId, batchId, itemId).pipe(Effect.flatMap((rows) => judgedOf(rows, locale)))

/** a question with its fields as columns, and every form its claims were filed under */
export interface QuestionColumns {
  readonly itemId: string
  readonly fields: readonly FieldColumn[]
  /** the columns the question tells its claims apart by */
  readonly namedBy: ReadonlySet<string>
  readonly forms: ReadonlyMap<
    string,
    { readonly formConfig: unknown; readonly displayConfig: unknown }
  >
}

/** the questions asked in the round, in the order they are asked, or the one named */
export const questionColumnsIn = (
  tenantId: string,
  batchId: string,
  itemId: string | null,
  locale: SupportedLocale,
) =>
  Effect.gen(function* () {
    const questions = new Map<string, Versions[number][]>()
    for (const row of yield* versionsOf(tenantId, batchId, itemId)) {
      const versions = questions.get(row.itemId)
      if (versions === undefined) questions.set(row.itemId, [row])
      else versions.push(row)
    }
    return yield* Effect.forEach(questions, ([id, rows]) =>
      Effect.map(judgedOf(rows, locale), (fields): QuestionColumns => ({
        itemId: id,
        fields,
        namedBy: new Set(
          namingFieldsOf(
            rows.find((row) => row.id === row.currentRevisionId) ?? {
              formConfig: null,
              displayConfig: null,
            },
          ).map(fieldColumnKey),
        ),
        forms: new Map(rows.map((row) => [row.id, row])),
      })),
    )
  })
