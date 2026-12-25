import { Effect } from 'effect'
import { db, uuids } from '../db/sql.ts'
import { requirementsOf } from '../review/supplement-db.ts'
import { changedFieldsOf } from './changes.ts'

// What a row of somebody's own story has to say beyond that it happened: what
// was changed in a claim handed in again, and what was sent when more was
// asked for. Read for the rows a page shows, never for the whole story.

/**
 * The fields each of these submissions answers differently from the one
 * before it, by the submitting event's id. A claim's first submission has
 * nothing to be compared with and is not here.
 */
export const resubmissionsOf = (tenantId: string, eventIds: readonly string[]) =>
  eventIds.length === 0
    ? Effect.succeed(new Map<string, readonly string[]>())
    : db
        .query((k) =>
          k
            .selectFrom('ReviewEvent as re')
            .innerJoin('ReviewInstance as ri', (join) =>
              join
                .onRef('ri.tenantId', '=', 're.tenantId')
                .onRef('ri.id', '=', 're.reviewInstanceId'),
            )
            .innerJoinLateral(
              (q) =>
                q
                  .selectFrom('ReviewInstance as earlier')
                  .select(['earlier.revisionId'])
                  .whereRef('earlier.tenantId', '=', 'ri.tenantId')
                  .whereRef('earlier.entryId', '=', 'ri.entryId')
                  .whereRef('earlier.roundNo', '<', 'ri.roundNo')
                  .orderBy('earlier.roundNo', 'desc')
                  .limit(1)
                  .as('before'),
              (join) => join.onTrue(),
            )
            .innerJoin('EntryRevision as was', (join) =>
              join
                .onRef('was.tenantId', '=', 'ri.tenantId')
                .onRef('was.id', '=', 'before.revisionId'),
            )
            .innerJoin('AssessmentItemRevision as asked', (join) =>
              join
                .onRef('asked.tenantId', '=', 'was.tenantId')
                .onRef('asked.id', '=', 'was.itemRevisionId'),
            )
            .innerJoin('EntryRevision as now', (join) =>
              join.onRef('now.tenantId', '=', 'ri.tenantId').onRef('now.id', '=', 'ri.revisionId'),
            )
            .innerJoin('AssessmentItemRevision as asks', (join) =>
              join
                .onRef('asks.tenantId', '=', 'now.tenantId')
                .onRef('asks.id', '=', 'now.itemRevisionId'),
            )
            .select([
              're.id as saidId',
              'asked.formConfig as formBefore',
              'was.payload as saidBefore',
              'asks.formConfig as formNow',
              'now.payload as saidNow',
            ])
            .where('re.tenantId', '=', tenantId)
            .where((eb) => eb('re.id', '=', eb.fn.any(uuids(eventIds))))
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              new Map(
                rows.map((row): [string, readonly string[]] => [
                  row.saidId,
                  changedFieldsOf(
                    { formConfig: row.formBefore, payload: row.saidBefore },
                    { formConfig: row.formNow, payload: row.saidNow },
                  ),
                ]),
              ),
          ),
        )

/** one piece of an answer: what somebody wrote, or a file they sent */
export type SuppliedPiece =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'file'; readonly attachmentId: string }

/** what came back for each of these asks, in the order it was asked for */
export const suppliedBy = (tenantId: string, requestIds: readonly string[]) =>
  requestIds.length === 0
    ? Effect.succeed(new Map<string, readonly SuppliedPiece[]>())
    : db
        .query((k) =>
          k
            .selectFrom('ReviewSupplementRequest as sr')
            .innerJoin('ReviewSupplementResponse as re', (join) =>
              join.onRef('re.tenantId', '=', 'sr.tenantId').onRef('re.requestId', '=', 'sr.id'),
            )
            .select(['sr.id', 'sr.requirements', 're.payload'])
            .where('sr.tenantId', '=', tenantId)
            .where((eb) => eb('sr.id', '=', eb.fn.any(uuids(requestIds))))
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              new Map(
                rows.map((row): [string, readonly SuppliedPiece[]] => {
                  const said = row.payload ?? {}
                  return [
                    row.id,
                    (requirementsOf(row.requirements) ?? []).flatMap(
                      ({ key }): readonly SuppliedPiece[] => {
                        const value = Object.hasOwn(said, key) ? said[key] : undefined
                        if (typeof value === 'string')
                          return value.trim() === '' ? [] : [{ kind: 'text', text: value.trim() }]
                        return Array.isArray(value)
                          ? value.flatMap((id) =>
                              typeof id === 'string' ? [{ kind: 'file', attachmentId: id }] : [],
                            )
                          : []
                      },
                    ),
                  ]
                }),
              ),
          ),
        )
