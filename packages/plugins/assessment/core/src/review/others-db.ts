import { Effect } from 'effect'
import { db, epoch, msOf, uuids } from '../db/sql.ts'
import type { OtherState } from './other-states.ts'
import { OPEN_REVIEW_STATES } from './reviewers-db.ts'
import { requirementsOf, type SupplementRequirement } from './supplement-db.ts'

// What else the person whose claim is being judged has handed in: under any
// question, in this round and in the ones before it.

export interface OtherClaimRow {
  readonly entryId: string
  readonly batchId: string
  readonly batchName: string
  readonly itemId: string
  readonly itemTitle: string
  readonly itemType: string
  readonly state: OtherState
  readonly submittedAt: number
  /** the version last handed in, which is all anybody but its owner reads */
  readonly revisionId: string
  readonly revisionNo: number
  readonly payload: unknown
  readonly note: string | null
  readonly formConfig: unknown
  readonly displayConfig: unknown
}

const stateOf = (status: string, round: string | null): OtherState =>
  round === 'awaiting_supplement'
    ? 'asked'
    : status === 'needs_revision'
      ? 'returned'
      : // a decided claim that is contested or looked at again is out once more
        status === 'in_review' || OPEN_REVIEW_STATES.some((open) => open === round)
        ? 'review'
        : status === 'approved'
          ? 'settled'
          : 'refused'

/**
 * Everything this person filed themselves and has handed in, the latest
 * first. A draft and a claim taken back are nobody's to read, one given up
 * claims nothing, and what the office recorded was never filed (§32.122).
 */
export const otherClaimsOf = (input: {
  readonly tenantId: string
  readonly userId: string
  /** the claim these are read beside, which is not one of them */
  readonly besides: string
  /** only those of these rounds */
  readonly batchIds?: readonly string[] | undefined
  /** only this one */
  readonly entryId?: string | undefined
}) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry as e')
        .innerJoin('BatchParticipant as bp', (join) =>
          join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
        )
        .innerJoin('AssessmentBatch as b', (join) =>
          join.onRef('b.tenantId', '=', 'e.tenantId').onRef('b.id', '=', 'e.batchId'),
        )
        .innerJoin('AssessmentItem as i', (join) =>
          join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
        )
        .innerJoin('EntryRevision as er', (join) =>
          join
            .onRef('er.tenantId', '=', 'e.tenantId')
            .onRef('er.id', '=', 'e.lastSubmittedRevisionId'),
        )
        .innerJoin('AssessmentItemRevision as ir', (join) =>
          join.onRef('ir.tenantId', '=', 'er.tenantId').onRef('ir.id', '=', 'er.itemRevisionId'),
        )
        .leftJoin('ReviewInstance as ri', (join) =>
          join
            .onRef('ri.tenantId', '=', 'e.tenantId')
            .onRef('ri.id', '=', 'e.currentReviewInstanceId'),
        )
        .select([
          'e.id as entryId',
          'e.batchId',
          'b.name as batchName',
          'e.itemId',
          'i.title as itemTitle',
          'i.itemType',
          'e.status',
          'ri.state as round',
          'er.id as revisionId',
          'er.revisionNo',
          'er.payload',
          'er.note',
          'ir.formConfig',
          'ir.displayConfig',
          epoch('er.created_at').as('submittedMs'),
        ])
        .where('e.tenantId', '=', input.tenantId)
        .where('bp.userId', '=', input.userId)
        .where('bp.status', '=', 'active')
        .where('e.id', '<>', input.besides)
        .where('e.source', '=', 'self')
        .where('e.status', 'not in', ['draft', 'voided'])
        .$if(input.batchIds !== undefined, (query) =>
          query.where((eb) => eb('e.batchId', '=', eb.fn.any(uuids(input.batchIds ?? [])))),
        )
        .$if(input.entryId !== undefined, (query) => query.where('e.id', '=', input.entryId ?? ''))
        .orderBy('er.createdAt', 'desc')
        .orderBy('e.id', 'desc')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): OtherClaimRow => ({
          entryId: row.entryId,
          batchId: row.batchId,
          batchName: row.batchName,
          itemId: row.itemId,
          itemTitle: row.itemTitle,
          itemType: row.itemType,
          state: stateOf(row.status, row.round),
          submittedAt: msOf(row.submittedMs),
          revisionId: row.revisionId,
          revisionNo: row.revisionNo,
          payload: row.payload,
          note: row.note,
          formConfig: row.formConfig,
          displayConfig: row.displayConfig,
        })),
      ),
    )

/** a file somebody handed in with a claim: with the claim itself, or when asked for more */
export interface HandedFile {
  readonly attachmentId: string
  readonly added: boolean
}

/** what was handed in with a claim when more was asked for, ask by ask */
export const answeredAsksOf = (tenantId: string, entryId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewSupplementResponse as re')
        .innerJoin('ReviewSupplementRequest as sr', (join) =>
          join.onRef('sr.tenantId', '=', 're.tenantId').onRef('sr.id', '=', 're.requestId'),
        )
        .innerJoin('ReviewInstance as ri', (join) =>
          join.onRef('ri.tenantId', '=', 'sr.tenantId').onRef('ri.id', '=', 'sr.reviewInstanceId'),
        )
        .select(['sr.requirements', 're.payload'])
        .where('re.tenantId', '=', tenantId)
        .where('ri.entryId', '=', entryId)
        .orderBy('ri.roundNo')
        .orderBy('sr.requestNo')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map(
          (
            row,
          ): {
            readonly requirements: readonly SupplementRequirement[]
            readonly payload: unknown
          } => ({ requirements: requirementsOf(row.requirements) ?? [], payload: row.payload }),
        ),
      ),
    )

/** the files handed in with each of these claims, in its order, by the claim */
export const filesOfClaims = (
  tenantId: string,
  claims: readonly { readonly entryId: string; readonly revisionId: string }[],
) =>
  claims.length === 0
    ? Effect.succeed<ReadonlyMap<string, readonly HandedFile[]>>(new Map())
    : db
        .query((k) =>
          k
            .selectFrom('EntryRevisionAttachment as era')
            .innerJoin('EntryRevision as er', (join) =>
              join.onRef('er.tenantId', '=', 'era.tenantId').onRef('er.id', '=', 'era.revisionId'),
            )
            .select((eb) => [
              'er.entryId as entryId',
              'era.attachmentId as attachmentId',
              eb.lit(0).$castTo<number>().as('ask'),
              'era.position as position',
            ])
            .where('era.tenantId', '=', tenantId)
            .where((eb) =>
              eb(
                'era.revisionId',
                '=',
                eb.fn.any(uuids(claims.map(({ revisionId }) => revisionId))),
              ),
            )
            .unionAll(
              k
                .selectFrom('ReviewSupplementAttachment as rsa')
                .innerJoin('ReviewSupplementResponse as re', (join) =>
                  join
                    .onRef('re.tenantId', '=', 'rsa.tenantId')
                    .onRef('re.id', '=', 'rsa.responseId'),
                )
                .innerJoin('ReviewSupplementRequest as sr', (join) =>
                  join.onRef('sr.tenantId', '=', 're.tenantId').onRef('sr.id', '=', 're.requestId'),
                )
                .innerJoin('ReviewInstance as ri', (join) =>
                  join
                    .onRef('ri.tenantId', '=', 'sr.tenantId')
                    .onRef('ri.id', '=', 'sr.reviewInstanceId'),
                )
                .select([
                  'ri.entryId as entryId',
                  'rsa.attachmentId as attachmentId',
                  'sr.requestNo as ask',
                  'rsa.position as position',
                ])
                .where('rsa.tenantId', '=', tenantId)
                .where((eb) =>
                  eb('ri.entryId', '=', eb.fn.any(uuids(claims.map(({ entryId }) => entryId)))),
                ),
            )
            .orderBy('entryId')
            .orderBy('ask')
            .orderBy('position')
            .execute(),
        )
        .pipe(
          Effect.map((rows): ReadonlyMap<string, readonly HandedFile[]> => {
            const files = new Map<string, HandedFile[]>()
            for (const { entryId, attachmentId, ask } of rows) {
              const held = files.get(entryId) ?? []
              if (!held.some((file) => file.attachmentId === attachmentId)) {
                held.push({ attachmentId, added: ask > 0 })
              }
              files.set(entryId, held)
            }
            return files
          }),
        )
