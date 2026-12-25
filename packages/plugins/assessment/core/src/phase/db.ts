import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, epoch, instant, jsonb, msOrNull, uuids } from '../db/sql.ts'

// The stages of a round, what each is open for, and what happened to them.

export interface PhaseRow {
  id: string
  ordinal: number
  phaseKey: string
  displayName: string
  description: string
  entryNote: string
  plannedEntryAt: number | null
  actualEntryAt: number | null
  permissionProfile: readonly string[]
  sourceTemplateId: string | null
  sourceTemplateVersion: number | null
}

/**
 * The phases of several batches at once, ordered within each.
 *
 * A list that shows where every batch has got to needs every batch's plan,
 * and asking per row is how a page of twenty becomes twenty-one round trips.
 */
export const phaseRowsForBatches = (tenantId: string, batchIds: readonly string[]) =>
  batchIds.length === 0
    ? Effect.succeed([] as (PhaseRow & { batchId: string })[])
    : db
        .query((k) =>
          k
            .selectFrom('BatchPhase')
            .select([
              'id',
              'batchId',
              'ordinal',
              'phaseKey',
              'displayName',
              'description',
              'entryNote',
              'permissionProfile',
              'sourceTemplateId',
              'sourceTemplateVersion',
            ])
            .select([
              epoch('planned_entry_at').as('plannedEntryAt'),
              epoch('actual_entry_at').as('actualEntryAt'),
            ])
            .where('tenantId', '=', tenantId)
            .where('batchId', 'in', batchIds as string[])
            .orderBy('batchId')
            .orderBy('ordinal')
            .execute(),
        )
        .pipe(
          Effect.map((rows) =>
            (rows as unknown as Record<string, unknown>[]).map(
              (row) =>
                ({
                  ...row,
                  plannedEntryAt: msOrNull(row.plannedEntryAt),
                  actualEntryAt: msOrNull(row.actualEntryAt),
                }) as unknown as PhaseRow & { batchId: string },
            ),
          ),
        )

export const listPhaseRows = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchPhase')
        .select([
          'id',
          'ordinal',
          'phaseKey',
          'displayName',
          'description',
          'entryNote',
          'permissionProfile',
          'sourceTemplateId',
          'sourceTemplateVersion',
        ])
        .select([
          epoch('planned_entry_at').as('plannedEntryAt'),
          epoch('actual_entry_at').as('actualEntryAt'),
        ])
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .orderBy('ordinal')
        .execute(),
    )
    .pipe(
      Effect.map((found) =>
        (found as unknown as Record<string, unknown>[]).map(
          (row) =>
            ({
              ...row,
              plannedEntryAt: msOrNull(row.plannedEntryAt),
              actualEntryAt: msOrNull(row.actualEntryAt),
            }) as unknown as PhaseRow,
        ),
      ),
    )

export const insertPhase = (input: {
  tenantId: string
  batchId: string
  ordinal: number
  phaseKey: string
  displayName: string
  description: string
  entryNote: string
  permissionProfile: readonly string[]
  plannedEntryAt?: number | null
  sourceTemplateId?: string
  sourceTemplateVersion?: number
}) =>
  db
    .query((k) =>
      k
        .insertInto('BatchPhase')
        .values({
          tenantId: input.tenantId,
          batchId: input.batchId,
          ordinal: input.ordinal,
          phaseKey: input.phaseKey,
          displayName: input.displayName,
          description: input.description,
          entryNote: input.entryNote,
          permissionProfile: jsonb(input.permissionProfile),
          plannedEntryAt: input.plannedEntryAt == null ? null : instant(input.plannedEntryAt),
          ...(input.sourceTemplateId !== undefined
            ? {
                sourceTemplateId: input.sourceTemplateId,
                sourceTemplateVersion: input.sourceTemplateVersion,
              }
            : {}),
        } as never)
        .returning('id')
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => row.id))

export const updatePhaseFields = (
  tenantId: string,
  phaseId: string,
  fields: {
    displayName?: string
    phaseKey?: string
    description?: string
    entryNote?: string
    permissionProfile?: readonly string[]
  },
) =>
  db.query((k) =>
    k
      .updateTable('BatchPhase')
      .set({
        ...(fields.displayName !== undefined ? { displayName: fields.displayName } : {}),
        ...(fields.phaseKey !== undefined ? { phaseKey: fields.phaseKey } : {}),
        ...(fields.description !== undefined ? { description: fields.description } : {}),
        ...(fields.entryNote !== undefined ? { entryNote: fields.entryNote } : {}),
        ...(fields.permissionProfile !== undefined
          ? { permissionProfile: jsonb(fields.permissionProfile) }
          : {}),
        updatedAt: sql`now()`,
      } as never)
      .where('tenantId', '=', tenantId)
      .where('id', '=', phaseId)
      .execute(),
  )

/** further than any plan is long */
const ASIDE = 1_000_000

/**
 * Takes these phases out of the row. No two phases may share a place, not even
 * while they change places, so whichever move step aside before any is seated.
 */
export const stepAside = (tenantId: string, ids: readonly string[]) =>
  ids.length === 0
    ? Effect.void
    : db.query((k) =>
        k
          .updateTable('BatchPhase')
          .set({ ordinal: sql`ordinal + ${ASIDE}` } as never)
          .where('tenantId', '=', tenantId)
          .where((eb) => eb('id', '=', eb.fn.any(uuids(ids))))
          .execute(),
      )

/** puts each of these phases at its place in the row, with the time it is to begin at */
export const seatPhases = (
  tenantId: string,
  seats: readonly {
    readonly id: string
    readonly ordinal: number
    readonly plannedEntryAt: number | null
  }[],
) =>
  seats.length === 0
    ? Effect.void
    : db.query((k) =>
        k
          .updateTable('BatchPhase')
          .from(
            sql<{ id: string; ordinal: number; planned: number | null }>`(
              select * from unnest(
                ${uuids(seats.map(({ id }) => id))},
                ${seats.map(({ ordinal }) => ordinal)}::int[],
                ${seats.map(({ plannedEntryAt }) => plannedEntryAt)}::float8[]
              ) as s (id, ordinal, planned))`.as('seat'),
          )
          .set({
            ordinal: sql`seat.ordinal`,
            plannedEntryAt: sql`to_timestamp(seat.planned / 1000.0)`,
            updatedAt: sql`now()`,
          } as never)
          .where('BatchPhase.tenantId', '=', tenantId)
          .whereRef('BatchPhase.id', '=', 'seat.id')
          .execute(),
      )

export const deletePhases = (tenantId: string, batchId: string, ids: readonly string[]) =>
  ids.length === 0
    ? Effect.void
    : db.query((k) =>
        k
          .deleteFrom('BatchPhase')
          .where('tenantId', '=', tenantId)
          .where('batchId', '=', batchId)
          .where('id', 'in', ids)
          .execute(),
      )

/**
 * Ratifies one boundary: the actual is written once and never overwritten,
 * so a concurrent ratification converges instead of rewriting history.
 * Returns whether this call was the one that wrote it.
 */
export const setPhaseActual = (tenantId: string, phaseId: string, actualMs: number) =>
  db
    .query((k) =>
      k
        .updateTable('BatchPhase')
        .set({ actualEntryAt: instant(actualMs), updatedAt: sql`now()` } as never)
        .where('tenantId', '=', tenantId)
        .where('id', '=', phaseId)
        .where('actualEntryAt', 'is', null)
        .returning('id')
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

export const insertPhaseEvent = (input: {
  tenantId: string
  phaseId: string
  kind: string
  plannedAt?: number | null
  actualAt?: number
  processedAt?: number
  actorId?: string | null
  reason?: string | null
}) =>
  db.query((k) =>
    k
      .insertInto('PhaseEvent')
      .values({
        tenantId: input.tenantId,
        phaseId: input.phaseId,
        kind: input.kind,
        plannedAt: input.plannedAt == null ? null : instant(input.plannedAt),
        actualAt: input.actualAt === undefined ? null : instant(input.actualAt),
        processedAt: input.processedAt === undefined ? null : instant(input.processedAt),
        actorId: input.actorId ?? null,
        reason: input.reason ?? null,
      } as never)
      .execute(),
  )

/** every scope row of a batch's phases, for the plan read */
export const scopesForBatch = (tenantId: string, batchId: string) =>
  Effect.all({
    items: db
      .query((k) =>
        k
          .selectFrom('PhaseItemScope')
          .innerJoin('BatchPhase', (join) =>
            join
              .onRef('BatchPhase.id', '=', 'PhaseItemScope.phaseId')
              .onRef('BatchPhase.tenantId', '=', 'PhaseItemScope.tenantId'),
          )
          .select(['PhaseItemScope.phaseId', 'PhaseItemScope.itemId'])
          .where('PhaseItemScope.tenantId', '=', tenantId)
          .where('BatchPhase.batchId', '=', batchId)
          .orderBy('PhaseItemScope.itemId')
          .execute(),
      )
      .pipe(Effect.map((found) => found as { phaseId: string; itemId: string }[])),
    participants: db
      .query((k) =>
        k
          .selectFrom('PhaseParticipantScope')
          .innerJoin('BatchPhase', (join) =>
            join
              .onRef('BatchPhase.id', '=', 'PhaseParticipantScope.phaseId')
              .onRef('BatchPhase.tenantId', '=', 'PhaseParticipantScope.tenantId'),
          )
          .innerJoin('BatchParticipant', (join) =>
            join
              .onRef('BatchParticipant.id', '=', 'PhaseParticipantScope.participantId')
              .onRef('BatchParticipant.tenantId', '=', 'PhaseParticipantScope.tenantId'),
          )
          .select([
            'PhaseParticipantScope.phaseId',
            'PhaseParticipantScope.participantId',
            'BatchParticipant.status',
          ])
          .where('PhaseParticipantScope.tenantId', '=', tenantId)
          .where('BatchPhase.batchId', '=', batchId)
          .orderBy('PhaseParticipantScope.participantId')
          .execute(),
      )
      .pipe(
        Effect.map(
          (found) => found as { phaseId: string; participantId: string; status: string }[],
        ),
      ),
  })

/** idempotent replacement of one phase's two allowances */
export const replacePhaseScopes = (
  tenantId: string,
  phaseId: string,
  scopes: { items: readonly string[]; participants: readonly string[] },
) =>
  Effect.gen(function* () {
    yield* db.query((k) =>
      k
        .deleteFrom('PhaseItemScope')
        .where('tenantId', '=', tenantId)
        .where('phaseId', '=', phaseId)
        .execute(),
    )
    yield* db.query((k) =>
      k
        .deleteFrom('PhaseParticipantScope')
        .where('tenantId', '=', tenantId)
        .where('phaseId', '=', phaseId)
        .execute(),
    )
    if (scopes.items.length > 0) {
      yield* db.query((k) =>
        k
          .insertInto('PhaseItemScope')
          .values(scopes.items.map((itemId) => ({ tenantId, phaseId, itemId })))
          .execute(),
      )
    }
    if (scopes.participants.length > 0) {
      yield* db.query((k) =>
        k
          .insertInto('PhaseParticipantScope')
          .values(
            scopes.participants.map((participantId) => ({ tenantId, phaseId, participantId })),
          )
          .execute(),
      )
    }
  })

/** the items of a batch, for validating an item allowance */
export const batchItemIds = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentItem')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .execute(),
    )
    .pipe(Effect.map((found) => new Set(found.map((row) => row.id))))

/** the participant rows of a batch, for validating a participant allowance */
export const batchParticipantIds = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipant')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .execute(),
    )
    .pipe(Effect.map((found) => new Set(found.map((row) => row.id))))

/** the two allowances of one phase, for the gate */
export const phaseScopes = (tenantId: string, phaseId: string) =>
  Effect.all({
    items: db
      .query((k) =>
        k
          .selectFrom('PhaseItemScope')
          .select('itemId')
          .where('tenantId', '=', tenantId)
          .where('phaseId', '=', phaseId)
          .execute(),
      )
      .pipe(Effect.map((found) => new Set(found.map((row) => row.itemId)))),
    participants: db
      .query((k) =>
        k
          .selectFrom('PhaseParticipantScope')
          .select('participantId')
          .where('tenantId', '=', tenantId)
          .where('phaseId', '=', phaseId)
          .execute(),
      )
      .pipe(Effect.map((found) => new Set(found.map((row) => row.participantId)))),
  })

/**
 * Every batch that may have a boundary the clock has crossed, across tenants.
 *
 * The scheduler acts as the system rather than for a principal, so this one
 * query is deliberately not tenant-scoped. It is a candidate query and may
 * over-approximate: the engine decides inside each batch's transaction what
 * actually crosses. It may never under-approximate, which is why the
 * predicate is the weakest one a crossing implies - an unentered scheduled
 * phase whose planned instant has passed. The armed-prefix rule (a manual
 * boundary ahead of it) is the engine's to apply, not this statement's.
 */
export const batchesWithDueBoundaries = (now: number, limit: number) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentBatch')
        .select(['AssessmentBatch.tenantId', 'AssessmentBatch.id'])
        .where('AssessmentBatch.status', '=', 'active')
        .where((eb) =>
          eb.exists(
            eb
              .selectFrom('BatchPhase as due')
              .select('due.id')
              .whereRef('due.tenantId', '=', 'AssessmentBatch.tenantId')
              .whereRef('due.batchId', '=', 'AssessmentBatch.id')
              .where('due.actualEntryAt', 'is', null)
              .where('due.plannedEntryAt', 'is not', null)
              .where('due.plannedEntryAt', '<=', instant(now)),
          ),
        )
        .orderBy('AssessmentBatch.id')
        .limit(limit)
        .execute(),
    )
    .pipe(Effect.map((found) => found as { tenantId: string; id: string }[]))

/**
 * The next instant the diary commits any active batch to, or null.
 *
 * The deadline the phase scheduler sleeps towards. Same posture as the
 * candidate query above: system-wide, and allowed to over-approximate -
 * an instant the engine will refuse to ratify only costs a wasted wake-up,
 * and the fallback cadence bounds what an under-approximation could ever
 * cost. No lower bound on the instant on purpose: one already in the past
 * right after a sweep means the engine left it (an armed manual boundary
 * ahead of it, or more due batches than one sweep takes), and the caller
 * decides how soon to look again.
 */
export const nextDueBoundaryAt = db
  .query((k) =>
    k
      .selectFrom('BatchPhase')
      .innerJoin('AssessmentBatch', (join) =>
        join
          .onRef('AssessmentBatch.tenantId', '=', 'BatchPhase.tenantId')
          .onRef('AssessmentBatch.id', '=', 'BatchPhase.batchId'),
      )
      .select(
        sql<number | null>`(extract(epoch from min(planned_entry_at)) * 1000)::float8`.as('at'),
      )
      .where('AssessmentBatch.status', '=', 'active')
      .where('BatchPhase.actualEntryAt', 'is', null)
      .where('BatchPhase.plannedEntryAt', 'is not', null)
      .executeTakeFirst(),
  )
  .pipe(Effect.map((row) => msOrNull(row?.at ?? null)))
