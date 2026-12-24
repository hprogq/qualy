import { Effect } from 'effect'
import { db } from '../db/sql.ts'
import { type HeldEntries, type HeldInRound, PARTICIPANT_SOURCES } from './limit.ts'

// How much of a question's allowance somebody has used.

/**
 * Entries one participant holds on one item and in their whole round, voided
 * ones excepted, the round's split by the door each came in through. A roster
 * row belongs to one round, so the participant alone scopes the second count.
 */
export const heldEntriesOf = (tenantId: string, itemId: string, participantId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry')
        .select(({ fn }) => [
          fn.countAll<string>().filterWhere('itemId', '=', itemId).as('onItem'),
          fn
            .countAll<string>()
            .filterWhere('source', 'in', [...PARTICIPANT_SOURCES])
            .as('participant'),
          fn
            .countAll<string>()
            .filterWhere('source', 'not in', [...PARTICIPANT_SOURCES])
            .as('administrative'),
        ])
        .where('tenantId', '=', tenantId)
        .where('participantId', '=', participantId)
        .where('status', '<>', 'voided')
        .executeTakeFirstOrThrow(),
    )
    .pipe(
      Effect.map((row): HeldEntries => ({
        onItem: Number(row.onItem),
        inRound: {
          participant: Number(row.participant),
          administrative: Number(row.administrative),
        },
      })),
    )

/** the round half of `heldEntriesOf` alone, for a reader asking about no one question */
export const heldInRoundOf = (tenantId: string, participantId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry')
        .select(({ fn }) => [
          fn
            .countAll<string>()
            .filterWhere('source', 'in', [...PARTICIPANT_SOURCES])
            .as('participant'),
          fn
            .countAll<string>()
            .filterWhere('source', 'not in', [...PARTICIPANT_SOURCES])
            .as('administrative'),
        ])
        .where('tenantId', '=', tenantId)
        .where('participantId', '=', participantId)
        .where('status', '<>', 'voided')
        .executeTakeFirstOrThrow(),
    )
    .pipe(
      Effect.map((row): HeldInRound => ({
        participant: Number(row.participant),
        administrative: Number(row.administrative),
      })),
    )
