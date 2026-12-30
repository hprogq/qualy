import { Effect } from 'effect'
import { type ExpressionBuilder, sql } from 'kysely'
import type { AuthorizationScope } from '@qualy/rbac-contract'
import { db, epoch, instant, jsonb, msOrNull, type Schema } from '../db/sql.ts'
import type { ReviewReasons } from '../review/reasons.ts'
import type { ResponseTerms } from '../review/terms.ts'
import { withinReach } from './visibility.ts'

// The round itself: its row, its settings, the counter its configuration moves
// and the record of what became of it.

/**
 * Serializes this plugin's structural writes with org's, auth's and rbac's.
 *
 * A round's anchors and its appointments stand on units: a unit is binned
 * under this lock after asking, under it, what still stands there. A write
 * on an existing batch that holds both takes the batch's own lock first and
 * this one after it - a roster write here, an appointment or a revocation
 * inside rbac, which takes this lock itself - because every other write on
 * the batch holds the batch's lock while its inserts ask for a key share on
 * the tenant row, and the other order would have each wait on the other.
 * Creating a batch takes only this one: there is no batch yet to wait on.
 */
export const lockTenant = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('Tenant')
      .select(sql<number>`1`.as('locked'))
      .where('id', '=', tenantId)
      .forUpdate()
      .execute(),
  )

/** who the rest of this transaction is done by, for the record of what it changes */
const actingAs = (as: { readonly userId: string } | null) =>
  sql<string>`set_config('qualy.assessment_actor', ${as?.userId ?? ''}, true)`

/** the same, for the one write that has no round to hold yet */
export const actAs = (as: { readonly userId: string }) =>
  db.query((k) => k.selectNoFrom(actingAs(as).as('actor')).execute())

/**
 * Serializes writes on one batch; also how "does it exist" is asked before
 * one. Whoever holds it says who they are - null is the clock - and what they
 * go on to change is recorded as theirs.
 */
export const lockBatch = (
  tenantId: string,
  batchId: string,
  as: { readonly userId: string } | null,
) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentBatch')
        .select(['id', 'status', 'configRevision', 'scoreGroupsVersion'])
        .select(actingAs(as).as('actor'))
        .where('tenantId', '=', tenantId)
        .where('id', '=', batchId)
        .forUpdate()
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row ?? null))

export interface BatchRow {
  id: string
  name: string
  descriptionMd: string | null
  materialRange: string
  timezone: string
  status: string
  configRevision: number
  currentPhaseId: string | null
  /** what that phase is called, so a list can say where a batch has got to */
  currentPhaseName: string | null
  /** people currently on the roster; zero until the batch is activated */
  participantCount: number
  createdAt: number
  /** the reasons as configured on the batch, read through review/reasons.ts */
  reviewReasons: unknown
  /** how long somebody may be given to answer, read through review/terms.ts */
  responseDaysMin: number | null
  responseDaysMax: number | null
  responseDaysPreset: number | null
  /** whether the reader this row was selected for may administer it */
  manageable: boolean
}

/** what the batch's current phase is called, beside the batch row */
export const currentPhaseName = (eb: ExpressionBuilder<Schema, 'AssessmentBatch'>) =>
  eb
    .selectFrom('BatchPhase as p')
    .select('p.displayName')
    .whereRef('p.tenantId', '=', 'AssessmentBatch.tenantId')
    .whereRef('p.id', '=', 'AssessmentBatch.currentPhaseId')

/** how many people are on the batch's roster now */
export const participantCount = (eb: ExpressionBuilder<Schema, 'AssessmentBatch'>) =>
  eb
    .selectFrom('BatchParticipant as bp')
    .select((count) => count.fn.countAll<string>().as('n'))
    .whereRef('bp.tenantId', '=', 'AssessmentBatch.tenantId')
    .whereRef('bp.batchId', '=', 'AssessmentBatch.id')
    .where('bp.status', '=', 'active')

export const batchSelection = (k: Parameters<Parameters<typeof db.query>[0]>[0]) =>
  k
    .selectFrom('AssessmentBatch')
    .select([
      'id',
      'name',
      'descriptionMd',
      'timezone',
      'status',
      'configRevision',
      'currentPhaseId',
      'reviewReasons',
      'responseDaysMin',
      'responseDaysMax',
      'responseDaysPreset',
    ])
    .select((eb) => [
      eb.cast<string>('materialRange', 'text').as('materialRange'),
      epoch('created_at').as('createdAt'),
      participantCount(eb).as('participantCount'),
      // the first thing anybody asks of a running batch is where it has got
      // to, and an id does not answer that
      currentPhaseName(eb).as('currentPhaseName'),
    ])

export const toBatchRow = (row: Record<string, unknown>): BatchRow =>
  ({
    ...row,
    createdAt: msOrNull(row.createdAt),
    participantCount: Number(row.participantCount ?? 0),
    manageable: row.manageable === true,
  }) as BatchRow

export const oneBatch = (
  tenantId: string,
  batchId: string,
  viewer?: { held: AuthorizationScope },
) =>
  db
    .query((k) =>
      (viewer === undefined
        ? batchSelection(k).select(sql<boolean>`false`.as('manageable'))
        : batchSelection(k).select(withinReach(viewer.held).as('manageable'))
      )
        .where('tenantId', '=', tenantId)
        .where('id', '=', batchId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row === undefined ? null : toBatchRow(row as never))))

/**
 * Whether the database knows this zone by name.
 *
 * The zone is bound into `AT TIME ZONE` wherever a round's day boundaries are
 * worked out, so the database is the one whose answer counts: the platform's
 * own zone list accepts offsets PostgreSQL reads with the opposite sign, and
 * legacy aliases it does not know at all.
 */
export const knownTimeZone = (zone: string) =>
  db
    .query((k) =>
      k
        .selectNoFrom(
          sql<boolean>`exists (select 1 from pg_timezone_names where name = ${zone})`.as('known'),
        )
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => row.known === true))

const responseDays = (terms: ResponseTerms | null) => ({
  responseDaysMin: terms?.min ?? null,
  responseDaysMax: terms?.max ?? null,
  responseDaysPreset: terms?.preset ?? null,
})

export const insertBatch = (input: {
  tenantId: string
  name: string
  descriptionMd: string | null
  materialStart: string
  materialEnd: string
  timezone?: string
  /** the reasons this batch opens with; its own to keep from here on */
  reviewReasons: ReviewReasons
  responseTerms: ResponseTerms | null
}) =>
  db.query((k) =>
    k
      .insertInto('AssessmentBatch')
      .values({
        tenantId: input.tenantId,
        name: input.name,
        descriptionMd: input.descriptionMd,
        materialRange: sql`daterange(${input.materialStart}::date, ${input.materialEnd}::date)`,
        reviewReasons: sql`${JSON.stringify(input.reviewReasons)}::jsonb`,
        ...responseDays(input.responseTerms),
        ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
      } as never)
      .returning('id')
      .executeTakeFirstOrThrow(),
  )

/** idempotent replacement of the population definition */
/**
 * The distinct units the people in a batch stand at, as frozen when they were
 * added. What a round is anchored to, now that nothing else is.
 */
/** the units a round is administered from, frozen when it was created */
export const managementAnchors = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchManagementAnchor')
        .select('orgNodeId')
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map((row) => row.orgNodeId)))

export const insertManagementAnchors = (
  tenantId: string,
  batchId: string,
  orgNodeIds: readonly string[],
) =>
  orgNodeIds.length === 0
    ? Effect.void
    : db
        .query((k) =>
          k
            .insertInto('BatchManagementAnchor')
            .values(
              [...new Set(orgNodeIds)].map((orgNodeId) => ({
                tenantId,
                batchId,
                orgNodeId,
              })) as never,
            )
            .onConflict((conflict) => conflict.doNothing())
            .execute(),
        )
        .pipe(Effect.asVoid)

export const rosterAnchors = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipant')
        .select('assessmentAnchorNodeId')
        .distinct()
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('status', '=', 'active')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map((row) => row.assessmentAnchorNodeId)))

export const updateBatchFields = (
  tenantId: string,
  batchId: string,
  fields: {
    name?: string
    descriptionMd?: string | null
    materialStart?: string
    materialEnd?: string
    timezone?: string
    status?: string
    reviewReasons?: ReviewReasons
    responseTerms?: ResponseTerms | null
  },
) =>
  db.query((k) =>
    k
      .updateTable('AssessmentBatch')
      .set({
        ...(fields.name !== undefined ? { name: fields.name } : {}),
        ...(fields.descriptionMd !== undefined ? { descriptionMd: fields.descriptionMd } : {}),
        ...(fields.materialStart !== undefined
          ? {
              materialRange: sql`daterange(${fields.materialStart}::date, ${fields.materialEnd}::date)`,
            }
          : {}),
        ...(fields.timezone !== undefined ? { timezone: fields.timezone } : {}),
        ...(fields.status !== undefined ? { status: fields.status } : {}),
        ...(fields.reviewReasons !== undefined
          ? { reviewReasons: sql`${JSON.stringify(fields.reviewReasons)}::jsonb` }
          : {}),
        ...(fields.responseTerms !== undefined ? responseDays(fields.responseTerms) : {}),
        updatedAt: sql`now()`,
      } as never)
      .where('tenantId', '=', tenantId)
      .where('id', '=', batchId)
      .execute(),
  )

export const setCurrentPhase = (tenantId: string, batchId: string, phaseId: string | null) =>
  db.query((k) =>
    k
      .updateTable('AssessmentBatch')
      .set({ currentPhaseId: phaseId, updatedAt: sql`now()` })
      .where('tenantId', '=', tenantId)
      .where('id', '=', batchId)
      .execute(),
  )

export const bumpConfigRevision = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .updateTable('AssessmentBatch')
        .set({ configRevision: sql`config_revision + 1`, updatedAt: sql`now()` })
        .where('tenantId', '=', tenantId)
        .where('id', '=', batchId)
        .returning('configRevision')
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => row.configRevision))

export const insertConfigEvent = (input: {
  tenantId: string
  batchId: string
  revision: number
  actorId: string | null
  diff: Record<string, unknown>
  reason: string | null
}) =>
  db.query((k) =>
    k
      .insertInto('BatchConfigRevision')
      .values({
        tenantId: input.tenantId,
        batchId: input.batchId,
        revision: input.revision,
        actorId: input.actorId,
        diff: jsonb(input.diff),
        reason: input.reason,
      } as never)
      .execute(),
  )

/**
 * When this round was last closed, if it ever was.
 *
 * A reopened round keeps every stage it ran before, entry instants and all,
 * so "which stage is in effect" computed from the plan alone would answer
 * with the one it ended on - and that stage's profile would be live again
 * the moment somebody reopened the round for a date next week.
 */
export const lastArchivedAt = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchLifecycleEvent')
        .select([epoch('occurred_at').as('occurredAt')])
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('kind', '=', 'archived')
        .orderBy('occurredAt', 'desc')
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) =>
        row === undefined ? null : msOrNull((row as unknown as Record<string, unknown>).occurredAt),
      ),
    )

/** when each of these rounds was last closed, for the ones that ever were */
export const lastArchivedFor = (tenantId: string, batchIds: readonly string[]) =>
  batchIds.length === 0
    ? Effect.succeed([] as { batchId: string; occurredAt: number }[])
    : db
        .query((k) =>
          k
            .selectFrom('BatchLifecycleEvent')
            .select('batchId')
            .select([
              sql<number>`(extract(epoch from max(occurred_at)) * 1000)::float8`.as('occurredAt'),
            ])
            .where('tenantId', '=', tenantId)
            .where('kind', '=', 'archived')
            .where('batchId', 'in', batchIds as string[])
            .groupBy('batchId')
            .execute(),
        )
        .pipe(
          Effect.map((rows) =>
            (rows as unknown as Record<string, unknown>[]).map((row) => ({
              batchId: row.batchId as string,
              occurredAt: msOrNull(row.occurredAt),
            })),
          ),
        )

export const insertLifecycleEvent = (input: {
  tenantId: string
  batchId: string
  kind: 'archived' | 'reopened'
  occurredAt: number
  actorId?: string | null
  reason?: string | null
}) =>
  db.query((k) =>
    k
      .insertInto('BatchLifecycleEvent')
      .values({
        tenantId: input.tenantId,
        batchId: input.batchId,
        kind: input.kind,
        occurredAt: instant(input.occurredAt),
        actorId: input.actorId ?? null,
        reason: input.reason ?? null,
      } as never)
      .execute(),
  )

/** what has happened to a batch as a whole, oldest first */
export const lifecycleEvents = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchLifecycleEvent')
        .select(['kind', 'occurredAt', 'actorId', 'reason'])
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .orderBy('occurredAt', 'asc')
        .execute(),
    )
    .pipe(
      Effect.map(
        (rows) =>
          rows as unknown as {
            kind: string
            occurredAt: string
            actorId: string | null
            reason: string | null
          }[],
      ),
    )

/** a draft nobody ever started, removed with the rows that hang off it */
export const deleteBatchRow = (tenantId: string, batchId: string) =>
  db.query((k) =>
    k
      .deleteFrom('AssessmentBatch')
      .where('tenantId', '=', tenantId)
      .where('id', '=', batchId)
      .execute(),
  )
