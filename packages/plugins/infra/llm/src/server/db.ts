import { createHash } from 'node:crypto'
import { Effect } from 'effect'
import { sql } from 'kysely'
import { Db } from '@qualy/plugin-database/plugin'
import { entities } from '../db/entities.ts'
import type { DataClass } from '../profiles.ts'

// The gateway's view of its own two tables.
//
// Instants come in as parameters rather than from `now()`, as in storage: the
// budget window and the abandoned-call sweep are tested on a clock the suite
// moves, and postgres asked for the time would answer from another one.

export const db = Db.scope([...entities] as const)

const lockKey = (namespace: string, id: string): bigint => {
  const digest = createHash('sha256').update(`${namespace}:${id}`).digest()
  return BigInt.asIntN(64, digest.readBigUInt64BE(0))
}

/**
 * Holds one tenant's spending still until the transaction ends.
 *
 * Read what was spent, decide, insert the reservation: two calls doing that
 * at once without a lock both see the same room and both take it.
 */
export const lockTenantSpending = (tenantId: string) =>
  db.query((k) =>
    sql`select pg_advisory_xact_lock(${lockKey('llm-spending', tenantId).toString()}::bigint)`.execute(
      k,
    ),
  )

/** micros as the row hands them over: the driver's bigint is a string */
const microsOf = (value: unknown): bigint => BigInt(String(value ?? 0))

/** settled cost where there is one, the reservation where the call is still out */
const charged = sql<string>`coalesce(sum(coalesce(cost_micros, reserved_cost_micros)), 0)`

export const tenantSpentSince = (input: { tenantId: string; since: Date }) =>
  db
    .query((k) =>
      k
        .selectFrom('LlmCall')
        .select(charged.as('spent'))
        .where('tenantId', '=', input.tenantId)
        .where('createdAt', '>=', input.since)
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => microsOf(row.spent)))

export const runSpent = (input: { tenantId: string; runRef: string }) =>
  db
    .query((k) =>
      k
        .selectFrom('LlmCall')
        .select(charged.as('spent'))
        .where('tenantId', '=', input.tenantId)
        .where('runRef', '=', input.runRef)
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => microsOf(row.spent)))

export const insertReservation = (input: {
  tenantId: string
  purpose: string
  dataClass: DataClass
  profile: string
  runRef: string | null
  reservedCostMicros: bigint
  createdAt: Date
}) =>
  db
    .query((k) =>
      k
        .insertInto('LlmCall')
        .values({
          tenantId: input.tenantId,
          purpose: input.purpose,
          dataClass: input.dataClass,
          profile: input.profile,
          runRef: input.runRef,
          reservedCostMicros: input.reservedCostMicros,
          createdAt: input.createdAt,
        })
        .returning(['id'])
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => String(row.id)))

export type SettledStatus = 'succeeded' | 'invalid_output' | 'failed' | 'unknown'

export interface Settlement {
  readonly status: SettledStatus
  readonly costMicros: bigint
  readonly usage:
    | {
        readonly inputTokens: number
        readonly cachedInputTokens: number
        readonly outputTokens: number
        readonly reasoningTokens: number
      }
    | undefined
  readonly errorCode: string | null
  readonly latencyMs: number | null
  readonly settledAt: Date
}

/**
 * Records what one call came to.
 *
 * Only a call still out can be settled, and only once: a sweep that already
 * wrote it off and a late answer arriving afterwards must not both count.
 */
export const settleCall = (callId: string, settlement: Settlement) =>
  db
    .query((k) =>
      k
        .updateTable('LlmCall')
        .set({
          status: settlement.status,
          costMicros: settlement.costMicros,
          usageKnown: settlement.usage !== undefined,
          inputTokens: settlement.usage?.inputTokens ?? null,
          cachedInputTokens: settlement.usage?.cachedInputTokens ?? null,
          outputTokens: settlement.usage?.outputTokens ?? null,
          reasoningTokens: settlement.usage?.reasoningTokens ?? null,
          errorCode: settlement.errorCode,
          latencyMs: settlement.latencyMs,
          settledAt: settlement.settledAt,
        })
        .where('id', '=', callId)
        .where('status', '=', 'reserved')
        .returning(['id'])
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/**
 * Writes off calls nobody came back for: the process that made them stopped
 * before it settled them.
 *
 * Charged at the reservation, with usage unknown - the request may well have
 * been answered and billed, and nothing here can find out.
 */
export const writeOffAbandoned = (input: { reservedBefore: Date; now: Date }) =>
  db
    .query((k) =>
      k
        .updateTable('LlmCall')
        .set((eb) => ({
          status: 'unknown',
          costMicros: eb.ref('reservedCostMicros'),
          usageKnown: false,
          errorCode: 'abandoned',
          settledAt: input.now,
        }))
        .where('status', '=', 'reserved')
        .where('createdAt', '<', input.reservedBefore)
        .returning(['id'])
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.length))

export interface TenantSwitchRow {
  readonly enabled: boolean
  readonly generation: number
  readonly termsVersion: string | null
}

export const tenantSwitch = (tenantId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('LlmTenantSwitch')
        .select(['enabled', 'generation', 'termsVersion'])
        .where('tenantId', '=', tenantId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map(
        (row): TenantSwitchRow | undefined =>
          row && {
            enabled: Boolean(row.enabled),
            generation: Number(row.generation),
            termsVersion: row.termsVersion ?? null,
          },
      ),
    )
