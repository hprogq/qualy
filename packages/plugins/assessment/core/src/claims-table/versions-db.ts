import { Effect } from 'effect'
import { db } from '../db/sql.ts'
import { type FieldColumn, fieldColumnsOf } from './columns.ts'

/** a question's fields as columns, whichever version of its form each claim was filed under */
export const fieldColumnsOfItem = (tenantId: string, batchId: string, itemId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentItemRevision as ir')
        .innerJoin('AssessmentItem as i', (join) =>
          join.onRef('i.tenantId', '=', 'ir.tenantId').onRef('i.id', '=', 'ir.itemId'),
        )
        .select(['ir.id', 'ir.formConfig', 'i.currentRevisionId'])
        .where('i.tenantId', '=', tenantId)
        .where('i.batchId', '=', batchId)
        .where('i.id', '=', itemId)
        .execute(),
    )
    .pipe(
      Effect.map((rows): readonly FieldColumn[] =>
        fieldColumnsOf(rows.find((row) => row.id === row.currentRevisionId) ?? null, rows),
      ),
    )
