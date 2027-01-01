import { createHash } from 'node:crypto'
import { Effect } from 'effect'
import { sql } from 'kysely'
import { Db } from '@qualy/plugin-database/plugin'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { entities } from '../db/entities.ts'
import type { DataClass } from '../profiles.ts'

// The gateway's ledger, as queries.
//
// Instants come in as parameters rather than from `now()`, as in storage: the
// budget window and the abandoned-call sweep are tested on a clock the suite
// moves, and postgres asked for the time would answer from another one.

export const db = Db.scope([...entities] as const)

const tenantDb = Db.scope([...orgEntities] as const)
export const lockTenant = (tenantId: string) =>
  tenantDb.query((k) =>
    k
      .selectFrom('Tenant')
      .select(sql<number>`1`.as('locked'))
      .where('id', '=', tenantId)
      .forUpdate()
      .execute(),
  )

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

/** in credits: what it came to where that is known, the reservation where the call is still out */
const charged = sql<string>`coalesce(sum(coalesce(credit_micros, reserved_credit_micros)), 0)`

/** whose calls are added up: all of an institution, or those one person of it waited for */
export interface Spender {
  readonly tenantId: string
  readonly userId?: string | undefined
}

export const spentSince = ({ tenantId, userId, since }: Spender & { since: Date }) =>
  db
    .query((k) =>
      k
        .selectFrom('LlmCall')
        .select(charged.as('spent'))
        .where('tenantId', '=', tenantId)
        .$if(userId !== undefined, (q) => q.where('userId', '=', userId!))
        .where('createdAt', '>=', since)
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => microsOf(row.spent)))

/** what the last call was let through at: about what the next one will ask for */
export const lastReserved = ({ tenantId, userId }: Spender) =>
  db
    .query((k) =>
      k
        .selectFrom('LlmCall')
        .select('reservedCreditMicros')
        .where('tenantId', '=', tenantId)
        .$if(userId !== undefined, (q) => q.where('userId', '=', userId!))
        .orderBy('createdAt', 'desc')
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => microsOf(row?.reservedCreditMicros)))

/**
 * The call since whose making so much has been spent. Once it is out of the
 * window, what came after it is all that counts, and is less than that.
 */
export const spentFrom = ({
  tenantId,
  userId,
  since,
  micros,
}: Spender & { since: Date; micros: bigint }) =>
  db
    .query((k) =>
      k
        .selectFrom(
          k
            .selectFrom('LlmCall')
            .select([
              'createdAt',
              sql<string>`sum(coalesce(credit_micros, reserved_credit_micros)) over (order by created_at desc, id desc)`.as(
                'after',
              ),
            ])
            .where('tenantId', '=', tenantId)
            .$if(userId !== undefined, (q) => q.where('userId', '=', userId!))
            .where('createdAt', '>=', since)
            .as('call'),
        )
        .select('call.createdAt')
        .where('call.after', '>=', String(micros))
        .orderBy('call.createdAt', 'desc')
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row?.createdAt))

/** when an administrator last let what somebody may spend begin anew */
export const resetOf = ({ tenantId, userId }: Required<Spender>) =>
  db
    .query((k) =>
      k
        .selectFrom('LlmPersonReset')
        .select('resetAt')
        .where('tenantId', '=', tenantId)
        .where('userId', '=', userId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row === undefined ? null : new Date(row.resetAt))))

/** whether an administrator let them go past a limit of their own */
export const exemptionOf = ({ tenantId, userId }: Required<Spender>) =>
  db
    .query((k) =>
      k
        .selectFrom('LlmPersonExemption')
        .select('userId')
        .where('tenantId', '=', tenantId)
        .where('userId', '=', userId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/** true where that was not so before */
export const putExemption = ({
  tenantId,
  userId,
  at,
  by,
}: {
  tenantId: string
  userId: string
  at: Date
  by: string
}) =>
  db
    .query((k) =>
      k
        .insertInto('LlmPersonExemption')
        .values({ tenantId, userId, grantedAt: at, grantedBy: by })
        .onConflict((x) => x.columns(['tenantId', 'userId']).doNothing())
        .returning('userId')
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

export const dropExemption = ({ tenantId, userId }: { tenantId: string; userId: string }) =>
  db
    .query((k) =>
      k
        .deleteFrom('LlmPersonExemption')
        .where('tenantId', '=', tenantId)
        .where('userId', '=', userId)
        .returning('userId')
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

export const putReset = ({
  tenantId,
  userId,
  at,
}: {
  tenantId: string
  userId: string
  at: Date
}) =>
  db.query((k) =>
    k
      .insertInto('LlmPersonReset')
      .values({ tenantId, userId, resetAt: at })
      .onConflict((x) => x.columns(['tenantId', 'userId']).doUpdateSet({ resetAt: at }))
      .execute(),
  )

/** what is on record of one call, whatever it was made for */
export interface CallRecord {
  readonly id: string
  /** the model that was asked */
  readonly profile: string
  readonly status: string
  readonly inputTokens: number | null
  readonly outputTokens: number | null
  readonly costMicros: bigint | null
  readonly latencyMs: number | null
}

/** some calls as they are on record, for whoever has to account for what was asked with them */
export const callsOf = (tenantId: string, ids: readonly string[]) =>
  ids.length === 0
    ? Effect.succeed<readonly CallRecord[]>([])
    : db
        .query((k) =>
          k
            .selectFrom('LlmCall')
            .select([
              'id',
              'profile',
              'status',
              'inputTokens',
              'outputTokens',
              'costMicros',
              'latencyMs',
            ])
            .where('tenantId', '=', tenantId)
            .where('id', 'in', [...ids])
            .execute(),
        )
        .pipe(
          Effect.map((rows): readonly CallRecord[] =>
            rows.map((row) => ({
              ...row,
              costMicros: row.costMicros === null ? null : microsOf(row.costMicros),
            })),
          ),
        )

/** the calls made for these abilities on each day, in the calendar of a zone */
export const callsByDay = (input: {
  tenantId: string
  codes: readonly string[]
  since: Date
  zone: string
}) =>
  db.query((k) =>
    k
      .selectFrom('LlmCall')
      .select((eb) => [
        'purpose',
        sql<string>`to_char(created_at at time zone ${input.zone}, 'YYYY-MM-DD')`.as('day'),
        eb.cast<number>(eb.fn.countAll(), 'integer').as('count'),
      ])
      .where('tenantId', '=', input.tenantId)
      .where('purpose', 'in', input.codes as string[])
      .where('createdAt', '>=', input.since)
      .groupBy(['purpose', 'day'])
      .execute(),
  )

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
  userId: string | null
  purpose: string
  step: string | null
  dataClass: DataClass
  profile: string
  runRef: string | null
  reservedCostMicros: bigint
  reservedCreditMicros: bigint
  createdAt: Date
}) =>
  db
    .query((k) =>
      k
        .insertInto('LlmCall')
        .values({
          tenantId: input.tenantId,
          userId: input.userId,
          purpose: input.purpose,
          step: input.step,
          dataClass: input.dataClass,
          profile: input.profile,
          runRef: input.runRef,
          reservedCostMicros: input.reservedCostMicros,
          reservedCreditMicros: input.reservedCreditMicros,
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
  readonly creditMicros: bigint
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
 * Records what one call came to, and returns what the ledger now charges it.
 *
 * Only a call still out can be settled, and only once: a sweep that already
 * wrote it off and a late answer arriving afterwards must not both count. The
 * one exception is the sweep's own guess - a call it wrote off as abandoned
 * at its reservation - which the call's real outcome replaces, so the row
 * ends up saying what actually happened. Undefined when neither holds, which
 * the caller reads back rather than reporting a cost the ledger does not have.
 */
export const settleCall = (callId: string, settlement: Settlement) =>
  db
    .query((k) =>
      k
        .updateTable('LlmCall')
        .set({
          status: settlement.status,
          costMicros: settlement.costMicros,
          creditMicros: settlement.creditMicros,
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
        .where((eb) =>
          eb.or([
            eb('status', '=', 'reserved'),
            eb.and([eb('status', '=', 'unknown'), eb('errorCode', '=', ABANDONED)]),
          ]),
        )
        .returning(['costMicros'])
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row === undefined ? undefined : microsOf(row.costMicros))))

/** what the ledger charges one call, and how it is filed */
export const chargedFor = (callId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('LlmCall')
        .select(['status', 'costMicros', 'reservedCostMicros'])
        .where('id', '=', callId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) =>
        row === undefined
          ? undefined
          : {
              status: row.status,
              costMicros: microsOf(row.costMicros ?? row.reservedCostMicros),
            },
      ),
    )

export const ABANDONED = 'abandoned'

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
          creditMicros: eb.ref('reservedCreditMicros'),
          usageKnown: false,
          errorCode: ABANDONED,
          settledAt: input.now,
        }))
        .where('status', '=', 'reserved')
        .where('createdAt', '<', input.reservedBefore)
        .returning(['id'])
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.length))

/**
 * Deletes one batch of calls whose record has outlived its retention.
 *
 * A call is kept until its settlement is older than the cutoff. A call still
 * reserved is never deleted - it has not been settled, so its retention has
 * not begun. A call that belongs to a run is kept while any call of that run
 * is still reserved or settled inside the retention, so a run's spending is
 * never half forgotten while the run can still be charged against.
 */
export const purgeExpiredCalls = (input: { settledBefore: Date; limit: number }) =>
  db
    .query((k) =>
      k
        .deleteFrom('LlmCall')
        .where('id', 'in', (eb) =>
          eb
            .selectFrom('LlmCall as expired')
            .select('expired.id')
            .where('expired.status', '<>', 'reserved')
            .where('expired.settledAt', '<', input.settledBefore)
            .where((inner) =>
              inner.or([
                inner('expired.runRef', 'is', null),
                inner.not(
                  inner.exists(
                    inner
                      .selectFrom('LlmCall as live')
                      .select(sql<number>`1`.as('one'))
                      .whereRef('live.tenantId', '=', 'expired.tenantId')
                      .whereRef('live.runRef', '=', 'expired.runRef')
                      .where((live) =>
                        live.or([
                          live('live.status', '=', 'reserved'),
                          live('live.settledAt', '>=', input.settledBefore),
                        ]),
                      ),
                  ),
                ),
              ]),
            )
            .orderBy('expired.settledAt')
            .limit(input.limit),
        )
        .returning(['id'])
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.length))
