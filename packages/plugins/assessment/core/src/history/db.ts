import { Effect } from 'effect'
import { sql } from 'kysely'
import { VOIDED_WITH_ITEM } from '../entry/db.ts'
import type { ScoredEntryRow } from '../scoring/db.ts'
import { db, epoch, instant, msOf, msOrNull } from '../db/sql.ts'
import type { ClaimChange, ClaimVersion } from './types.ts'

// A round as it stood at a moment, read from what the database noted down
// each time a part of it changed (db/baseline/0001_state_changes.sql).
//
// A moment is turned into a position in those notes once, and everything is
// read up to that position: how many notes there are after it, and when
// somebody asks, make no difference to the answer.

/** a place in the notes of a round: the number of its last note up to then */
export type Position = string

/** what the notes call each part, and what they say of it */
export interface RoundState {
  readonly name: string
  readonly description: string | null
  readonly range: string
  readonly timezone: string
  readonly status: 'draft' | 'active' | 'archived'
}
export interface GroupState {
  readonly parent: string | null
  readonly name: string
  readonly cap: string | null
  readonly floor: string | null
  readonly order: number
}
export interface ItemState {
  readonly title: string
  readonly type: string
  readonly status: 'draft' | 'active' | 'voided'
  readonly group: string
  readonly revision: string | null
  readonly order: number
}
export interface ParticipantState {
  readonly user: string
  readonly type: string
  readonly status: 'active' | 'excluded'
  readonly lineage: readonly { readonly nodeId: string; readonly nodeTypeId: string }[]
}

/**
 * Waits for whoever is writing on this round. An operation takes its time
 * under the round's lock, so once the lock has been free, nothing noted later
 * carries a time that has already passed.
 */
export const settle = (tenantId: string, batchId: string) =>
  db.query((k) =>
    k
      .selectFrom('AssessmentBatch')
      .select('id')
      .where('tenantId', '=', tenantId)
      .where('id', '=', batchId)
      .forShare()
      .execute(),
  )

/** the database's own clock, which is the one the notes are timed by */
export const databaseNow = () =>
  db
    .query((k) =>
      k
        .selectNoFrom(sql<number>`(extract(epoch from clock_timestamp()) * 1000)::float8`.as('now'))
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => Number(row.now)))

/** the last note of a round up to a moment; null before there is any */
export const positionAt = (tenantId: string, batchId: string, at: number) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchStateChange')
        .select((eb) => sql<string | null>`max(${eb.ref('id')})::text`.as('position'))
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('recordedAt', '<=', instant(at))
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row): Position | null => row?.position ?? null))

/**
 * When a round last came out of being a draft. Before that it is still being
 * written, questions are thrown away with their versions, and there is no
 * round to speak of; null while it is one.
 */
export const begunAt = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom((eb) =>
          eb
            .selectFrom('BatchStateChange')
            .select([
              'recordedAt',
              sql<string>`state->>'status'`.as('status'),
              sql<string | null>`lag(state->>'status') over (order by id)`.as('before'),
            ])
            .where('tenantId', '=', tenantId)
            .where('batchId', '=', batchId)
            .where('kind', '=', 'round')
            .as('told'),
        )
        .select(sql<number | null>`extract(epoch from max(told.recorded_at)) * 1000`.as('at'))
        .where(sql<boolean>`told.status = 'active' and told.before = 'draft'`)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => msOrNull(row?.at)))

/** every part of one kind as it stood, by its id; what was gone by then is not here */
const partsAt =
  <State>(kind: string) =>
  (tenantId: string, batchId: string, position: Position) =>
    db
      .query((k) =>
        k
          .selectFrom('BatchStateChange')
          .select(['subjectId', 'state'])
          .distinctOn('subjectId')
          .where('tenantId', '=', tenantId)
          .where('batchId', '=', batchId)
          .where('kind', '=', kind)
          .where('id', '<=', sql<never>`${position}::bigint`)
          .orderBy('subjectId')
          .orderBy('id', 'desc')
          .execute(),
      )
      .pipe(
        Effect.map(
          (rows): ReadonlyMap<string, State> =>
            new Map(
              rows.flatMap(({ subjectId, state }) =>
                state === null ? [] : [[subjectId, state as State] as const],
              ),
            ),
        ),
      )

export const roundAt = partsAt<RoundState>('round')
export const groupsAt = partsAt<GroupState>('group')
export const itemsAt = partsAt<ItemState>('item')
export const participantsAt = partsAt<ParticipantState>('participant')

/** a claim as it stood, with the version whoever judges it was reading */
export interface ClaimAt extends ScoredEntryRow {
  readonly submittedRevisionId: string | null
  readonly decidedAt: number | null
}

/** every claim of the round as it stood, with what it was determined as */
export const claimsAt = (tenantId: string, batchId: string, position: Position) =>
  db
    .query((k) =>
      k
        .with('stood', (cte) =>
          cte
            .selectFrom('BatchStateChange')
            .select(['subjectId', 'state', 'tenantId'])
            .distinctOn('subjectId')
            .where('tenantId', '=', tenantId)
            .where('batchId', '=', batchId)
            .where('kind', '=', 'entry')
            .where('id', '<=', sql<never>`${position}::bigint`)
            .orderBy('subjectId')
            .orderBy('id', 'desc'),
        )
        .selectFrom('stood')
        .innerJoin('Entry as e', (join) =>
          join.onRef('e.tenantId', '=', 'stood.tenantId').onRef('e.id', '=', 'stood.subjectId'),
        )
        .leftJoin('EntryRecognition as rec', (join) =>
          join
            .onRef('rec.tenantId', '=', 'stood.tenantId')
            .on(sql<boolean>`rec.id = (stood.state->>'recognition')::uuid`),
        )
        .select([
          'stood.subjectId as entryId',
          'rec.values as recognition',
          sql<{
            item: string
            participant: string
            source: string
            status: string
            revision: string | null
            submitted: string | null
            recognition: string | null
          }>`stood.state`.as('state'),
        ])
        // cancelled with its question: said on its own trail, or by the
        // closing word of the review it was in - by an act up to then, which
        // the time both of them carry tells. Asked of the few that are
        // cancelled at all, and not of every claim of the round.
        .select((eb) =>
          eb
            .case()
            .when(sql<string>`stood.state->>'status'`, '=', 'voided')
            .then(
              eb.exists(
                eb
                  .selectFrom('BatchStateChange as c')
                  .select(eb.lit(1).as('one'))
                  .whereRef('c.tenantId', '=', 'stood.tenantId')
                  .where('c.batchId', '=', batchId)
                  .where('c.kind', '=', 'entry')
                  .whereRef('c.subjectId', '=', 'stood.subjectId')
                  .where('c.id', '<=', sql<never>`${position}::bigint`)
                  .where(sql<boolean>`c.state->>'status' = 'voided'`)
                  .where((or) =>
                    or.or([
                      or.exists(
                        or
                          .selectFrom('EntryEvent as ee')
                          .select(or.lit(1).as('one'))
                          .whereRef('ee.tenantId', '=', 'c.tenantId')
                          .whereRef('ee.entryId', '=', 'c.subjectId')
                          .whereRef('ee.createdAt', '=', 'c.beganAt')
                          .where('ee.kind', '=', VOIDED_WITH_ITEM),
                      ),
                      or.exists(
                        or
                          .selectFrom('ReviewEvent as re')
                          .innerJoin('ReviewInstance as ri', (join) =>
                            join
                              .onRef('ri.tenantId', '=', 're.tenantId')
                              .onRef('ri.id', '=', 're.reviewInstanceId'),
                          )
                          .select(or.lit(1).as('one'))
                          .whereRef('ri.tenantId', '=', 'c.tenantId')
                          .whereRef('ri.entryId', '=', 'c.subjectId')
                          .whereRef('re.createdAt', '=', 'c.beganAt')
                          .where('re.kind', '=', 'cancelled-item-voided'),
                      ),
                    ]),
                  ),
              ),
            )
            .else(false)
            .end()
            .as('voidedWithItem'),
        )
        .select([epoch('e.created_at').as('createdMs'), epoch('rec.created_at').as('decidedMs')])
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): ClaimAt => {
          const { entryId, state, recognition, voidedWithItem, createdMs, decidedMs } = row
          return {
            id: entryId,
            participantId: state.participant,
            itemId: state.item,
            status: state.status,
            revisionId: state.revision,
            submittedRevisionId: state.submitted,
            recognitionId: state.recognition,
            recognition: recognition ?? {},
            wasSubmitted: state.submitted !== null,
            voidedWithItem: voidedWithItem === true,
            source: state.source,
            createdAt: msOf(createdMs),
            decidedAt: msOrNull(decidedMs),
          }
        }),
      ),
    )

/** what these versions of claims say, by their ids */
export const claimVersionsOf = (tenantId: string, revisionIds: readonly string[]) =>
  revisionIds.length === 0
    ? Effect.succeed(new Map<string, ClaimVersion>())
    : db
        .query((k) =>
          k
            .selectFrom('EntryRevision')
            .select(['id', 'payload'])
            .select([epoch('created_at').as('createdMs')])
            .where('tenantId', '=', tenantId)
            .where('id', 'in', [...revisionIds])
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows): ReadonlyMap<string, ClaimVersion> =>
              new Map(
                rows.map(({ id, payload, createdMs }) => [
                  id,
                  { payload, createdAt: msOf(createdMs) },
                ]),
              ),
          ),
        )

/**
 * The claims of one person that are not what they were at a position, by what
 * their status and determination were then and are now.
 */
export const personClaimsSince = (
  tenantId: string,
  batchId: string,
  participantId: string,
  position: Position,
) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry as e')
        .innerJoin('AssessmentItem as i', (join) =>
          join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
        )
        .leftJoinLateral(
          (eb) =>
            eb
              .selectFrom('BatchStateChange as c')
              .select([
                sql<string>`c.state->>'status'`.as('status'),
                sql<string | null>`c.state->>'recognition'`.as('recognition'),
              ])
              .whereRef('c.tenantId', '=', 'e.tenantId')
              .whereRef('c.batchId', '=', 'e.batchId')
              .where('c.kind', '=', 'entry')
              .whereRef('c.subjectId', '=', 'e.id')
              .where('c.id', '<=', sql<never>`${position}::bigint`)
              .orderBy('c.id', 'desc')
              .limit(1)
              .as('was'),
          (join) => join.onTrue(),
        )
        // a conclusion under appeal, or looked at again, stands until that ends
        .leftJoin('ReviewInstance as r', (join) =>
          join
            .onRef('r.tenantId', '=', 'e.tenantId')
            .onRef('r.id', '=', 'e.currentReviewInstanceId')
            .on('r.state', '!=', 'completed')
            .on('r.origin', 'in', ['appeal', 'reopen'])
            .on(
              sql<boolean>`r.created_at > (select n.recorded_at from batch_state_changes n
                where n.id = ${position}::bigint)`,
            ),
        )
        .select([
          'e.id as entryId',
          'e.itemId as itemId',
          'i.title as itemTitle',
          'was.status as was',
          'e.status as is',
          sql<boolean>`was.recognition is distinct from e.current_recognition_id::text`.as('moved'),
          sql<'appeal' | 'reopen' | null>`r.origin`.as('round'),
        ])
        .where('e.tenantId', '=', tenantId)
        .where('e.batchId', '=', batchId)
        .where('e.participantId', '=', participantId)
        .where((eb) =>
          eb.or([
            sql<boolean>`was.status is distinct from e.status`,
            sql<boolean>`was.recognition is distinct from e.current_recognition_id::text`,
            eb('r.id', 'is not', null),
          ]),
        )
        .orderBy('i.title')
        .orderBy('e.id')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map(({ moved, was, ...row }): ClaimChange => ({
          ...row,
          was: was ?? null,
          redetermined: moved && was === row.is,
        })),
      ),
    )
