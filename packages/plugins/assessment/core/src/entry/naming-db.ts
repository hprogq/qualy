import { Effect } from 'effect'
import { db, uuids } from '../db/sql.ts'
import { identityPartsOf, type LinePart, lineOf } from './identity.ts'

/** a claim as a list of other things names it: the question, and its own identity line */
export interface NamedClaim {
  readonly entryId: string
  readonly itemTitle: string
  readonly name: readonly LinePart[]
}

/**
 * What each of these claims is called.
 *
 * `current` is the owner's own work, drafts included. Anybody else is shown
 * the version last handed in: what the owner is writing is theirs until then.
 */
export const claimNamesOf = (
  tenantId: string,
  entryIds: readonly string[],
  version: 'current' | 'submitted',
) =>
  entryIds.length === 0
    ? Effect.succeed([] as readonly NamedClaim[])
    : db
        .query((k) =>
          k
            .selectFrom('Entry as e')
            .innerJoin('AssessmentItem as i', (join) =>
              join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
            )
            .innerJoin('EntryRevision as er', (join) =>
              join
                .onRef('er.tenantId', '=', 'e.tenantId')
                .onRef(
                  'er.id',
                  '=',
                  version === 'current' ? 'e.currentRevisionId' : 'e.lastSubmittedRevisionId',
                ),
            )
            .innerJoin('AssessmentItemRevision as ir', (join) =>
              join
                .onRef('ir.tenantId', '=', 'er.tenantId')
                .onRef('ir.id', '=', 'er.itemRevisionId'),
            )
            .select([
              'e.id as entryId',
              'i.title as itemTitle',
              'ir.formConfig',
              'ir.displayConfig',
              'er.payload',
            ])
            .where('e.tenantId', '=', tenantId)
            .where((eb) => eb('e.id', '=', eb.fn.any(uuids(entryIds))))
            .execute(),
        )
        .pipe(
          Effect.map((rows) =>
            rows.map((row): NamedClaim => ({
              entryId: String(row.entryId),
              itemTitle: row.itemTitle,
              name: lineOf(identityPartsOf(row)),
            })),
          ),
        )
