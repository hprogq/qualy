import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, epoch, msOf } from '../db/sql.ts'
import type { ClaimState, Note } from './score-moves.ts'
import type { GroupState, ItemState } from './db.ts'

// What the notes of a round say that one person's total depends on: its
// groups, the questions they have claims on or are granted by, their claims,
// and when they came into it. Everybody else's claims are left where they are.

export const notesAbout = (
  tenantId: string,
  batchId: string,
  participantId: string,
  granting: readonly string[],
) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchStateChange as c')
        .select(['c.kind', 'c.subjectId', 'c.state'])
        .select([
          sql<string>`c.id::text`.as('position'),
          epoch('c.recorded_at').as('at'),
          sql<string>`c.recorded_at::text`.as('moment'),
        ])
        .where('c.tenantId', '=', tenantId)
        .where('c.batchId', '=', batchId)
        .where((eb) => {
          const own = eb
            .selectFrom('Entry as e')
            .where('e.tenantId', '=', tenantId)
            .where('e.batchId', '=', batchId)
            .where('e.participantId', '=', participantId)
          return eb.or([
            eb('c.kind', '=', 'group'),
            eb.and([eb('c.kind', '=', 'participant'), eb('c.subjectId', '=', participantId)]),
            eb.and([eb('c.kind', '=', 'entry'), eb('c.subjectId', 'in', own.select('e.id'))]),
            eb.and([
              eb('c.kind', '=', 'item'),
              eb.or([
                eb('c.subjectId', 'in', own.select('e.itemId')),
                ...(granting.length === 0
                  ? []
                  : [
                      eb(
                        'c.subjectId',
                        'in',
                        eb
                          .selectFrom('AssessmentItem as i')
                          .select('i.id')
                          .where('i.tenantId', '=', tenantId)
                          .where('i.batchId', '=', batchId)
                          .where('i.itemType', 'in', [...granting]),
                      ),
                    ]),
              ]),
            ]),
          ])
        })
        .orderBy('c.id')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): Note => {
          const common = {
            position: row.position,
            at: msOf(row.at),
            moment: row.moment,
            subjectId: row.subjectId,
          }
          switch (row.kind) {
            case 'group':
              return { ...common, kind: 'group', state: row.state as GroupState | null }
            case 'item':
              return { ...common, kind: 'item', state: row.state as ItemState | null }
            case 'entry':
              return { ...common, kind: 'entry', state: row.state as ClaimState | null }
            default:
              return {
                ...common,
                kind: 'participant',
                state: row.state as { status: string } | null,
              }
          }
        }),
      ),
    )

/** what these determinations say, and who they were made by: a review, the office, a rule */
export const determinationsByIdOf = (tenantId: string, ids: readonly string[]) =>
  ids.length === 0
    ? Effect.succeed(new Map<string, { values: Record<string, unknown>; source: string }>())
    : db
        .query((k) =>
          k
            .selectFrom('EntryRecognition')
            .select(['id', 'values', 'source'])
            .where('tenantId', '=', tenantId)
            .where('id', 'in', [...ids])
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) => new Map(rows.map(({ id, values, source }) => [id, { values, source }])),
          ),
        )
