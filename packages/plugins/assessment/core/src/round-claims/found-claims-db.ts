import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, epoch, msOf, msOrNull, uuids } from '../db/sql.ts'
import { identityPartsOf, type LinePart, lineOf } from '../entry/identity.ts'

// The claims something was found in, as they are read beside one another:
// whose each is, who determined it when, and in what words.

export interface FoundClaimRow {
  readonly entryId: string
  readonly itemId: string
  readonly itemTitle: string
  readonly status: string
  readonly participantId: string
  readonly participantUserId: string
  readonly participantName: string
  readonly unitName: string | null
  readonly name: readonly LinePart[]
  /** the version of the question it was filed under, and what was filed */
  readonly revisionId: string
  readonly payload: unknown
  readonly filedAt: number
  /** what it stands determined as, under which version, by whom and why; none while it is undecided */
  readonly determined: {
    readonly revisionId: string
    readonly values: Readonly<Record<string, unknown>>
    readonly at: number
    readonly byName: string | null
    readonly why: string | null
  } | null
}

export const foundClaimRows = (tenantId: string, entryIds: readonly string[]) =>
  entryIds.length === 0
    ? Effect.succeed(new Map<string, FoundClaimRow>())
    : db
        .query((k) =>
          k
            .selectFrom('Entry as e')
            .innerJoin('AssessmentItem as i', (join) =>
              join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
            )
            .innerJoin('BatchParticipant as bp', (join) =>
              join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
            )
            .innerJoin('User as su', (join) =>
              join.onRef('su.tenantId', '=', 'bp.tenantId').onRef('su.id', '=', 'bp.userId'),
            )
            .innerJoin('EntryRevision as er', (join) =>
              join
                .onRef('er.tenantId', '=', 'e.tenantId')
                .onRef('er.id', '=', 'e.lastSubmittedRevisionId'),
            )
            .innerJoin('AssessmentItemRevision as ir', (join) =>
              join
                .onRef('ir.tenantId', '=', 'er.tenantId')
                .onRef('ir.id', '=', 'er.itemRevisionId'),
            )
            .leftJoin('OrgNode as un', (join) =>
              join
                .onRef('un.tenantId', '=', 'bp.tenantId')
                .onRef('un.id', '=', 'bp.assessmentAnchorNodeId'),
            )
            .leftJoin('EntryRecognition as rec', (join) =>
              join
                .onRef('rec.tenantId', '=', 'e.tenantId')
                .onRef('rec.id', '=', 'e.currentRecognitionId')
                .on('e.status', '=', 'approved'),
            )
            .leftJoin('ReviewEvent as word', (join) =>
              join
                .onRef('word.tenantId', '=', 'rec.tenantId')
                .onRef('word.id', '=', 'rec.reviewEventId'),
            )
            // one made outside any round is recorded with it, at its one instant
            .leftJoin('EntryEvent as said', (join) =>
              join
                .onRef('said.tenantId', '=', 'rec.tenantId')
                .onRef('said.entryId', '=', 'rec.entryId')
                .onRef('said.createdAt', '=', 'rec.createdAt')
                .on('rec.source', '=', 'redetermination'),
            )
            .leftJoin('User as judge', (join) =>
              join
                .onRef('judge.tenantId', '=', 'rec.tenantId')
                .onRef('judge.id', '=', 'rec.createdBy'),
            )
            .select([
              'e.id as entryId',
              'e.itemId',
              'i.title as itemTitle',
              'e.status',
              'bp.id as participantId',
              'bp.userId as participantUserId',
              'su.displayName as participantName',
              'un.name as unitName',
              'er.itemRevisionId as revisionId',
              'er.payload',
              'ir.formConfig',
              'ir.displayConfig',
              epoch('er.created_at').as('writtenMs'),
              'rec.itemRevisionId as judgedUnder',
              'rec.values as determined',
              epoch('rec.created_at').as('determinedMs'),
              'judge.displayName as byName',
              sql<string | null>`coalesce(
                nullif(btrim(word.recognition_reason), ''), nullif(btrim(said.reason), ''),
                nullif(btrim(word.comment), ''),
                case when rec.source in ('record', 'import') then nullif(btrim(er.note), '') end)`.as(
                'why',
              ),
            ])
            .where('e.tenantId', '=', tenantId)
            .where((eb) => eb('e.id', '=', eb.fn.any(uuids(entryIds))))
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              new Map(
                rows.map((row): readonly [string, FoundClaimRow] => [
                  row.entryId,
                  {
                    entryId: row.entryId,
                    itemId: row.itemId,
                    itemTitle: row.itemTitle,
                    status: row.status,
                    participantId: row.participantId,
                    participantUserId: row.participantUserId,
                    participantName: row.participantName,
                    unitName: row.unitName,
                    name: lineOf(identityPartsOf(row)),
                    revisionId: row.revisionId,
                    payload: row.payload,
                    filedAt: msOf(row.writtenMs),
                    determined:
                      row.determined === null || row.judgedUnder === null
                        ? null
                        : {
                            revisionId: row.judgedUnder,
                            values: row.determined,
                            at: msOrNull(row.determinedMs) ?? 0,
                            byName: row.byName,
                            why: row.why,
                          },
                  },
                ]),
              ),
          ),
        )
