import { Clock, Effect, Layer } from 'effect'
import {
  Allowances,
  OwnLimits,
  type AllowancesShape,
  type Held,
  type OwnLimit,
} from '@qualy/allowance-contract'
import { Db } from '@qualy/plugin-database/plugin'
import { withDatabase, type Orm } from '@qualy/plugin-database/server'
import { entities } from '../db/entities.ts'

// Who may have how much, where an institution was given something else than
// the deployment gives everybody.

const db = Db.scope([...entities] as const)

const bigintOf = (value: unknown) => (value == null ? null : BigInt(String(value)))
const dateOf = (value: unknown) => (value == null ? null : new Date(value as Date))

const ownLimit = (tenantId: string, meter: string, of: Held) =>
  db.query((k) =>
    k
      .selectFrom('TenantAllowance')
      .select(['amount', 'countsFrom'])
      .where('tenantId', '=', tenantId)
      .where('meter', '=', meter)
      .where('heldBy', '=', of)
      .executeTakeFirst(),
  )

/** says one thing of a limit and keeps the other; a row that says nothing goes */
const say = Effect.fnUntraced(function* (
  tenantId: string,
  { meter, of }: Pick<OwnLimit, 'meter' | 'of'>,
  said: { readonly amount: bigint | null } | { readonly countsFrom: Date },
  changedAt: Date,
) {
  const now = yield* ownLimit(tenantId, meter, of)
  const next = {
    amount: bigintOf(now?.amount),
    countsFrom: dateOf(now?.countsFrom),
    ...said,
    changedAt,
  }
  if (next.amount === null && next.countsFrom === null) {
    yield* db.query((k) =>
      k
        .deleteFrom('TenantAllowance')
        .where('tenantId', '=', tenantId)
        .where('meter', '=', meter)
        .where('heldBy', '=', of)
        .execute(),
    )
    return
  }
  yield* db.query((k) =>
    k
      .insertInto('TenantAllowance')
      .values({ tenantId, meter, heldBy: of, ...next })
      .onConflict((c) => c.columns(['tenantId', 'meter', 'heldBy']).doUpdateSet(next))
      .execute(),
  )
})

const allowancesLayer: Layer.Layer<never, never, Orm> = Layer.effect(
  Allowances,
  Effect.map(withDatabase, (withDb): AllowancesShape => ({
    of: (meter, { tenantId, userId }, configured) =>
      withDb(ownLimit(tenantId, meter, userId === undefined ? 'tenant' : 'person')).pipe(
        Effect.orDie,
        Effect.map((own) => {
          if (own === undefined) return configured
          const from = dateOf(own.countsFrom)?.getTime()
          const { period } = configured
          return {
            amount: bigintOf(own.amount) ?? configured.amount,
            period: from !== undefined && period?.kind === 'rolling' ? { ...period, from } : period,
          }
        }),
      ),
  })),
)

const ownLimitsLayer: Layer.Layer<OwnLimits, never, Orm> = Layer.effect(
  OwnLimits,
  Effect.map(withDatabase, (withDb) =>
    OwnLimits.of({
      list: (tenantId) =>
        withDb(
          db.query((k) =>
            k
              .selectFrom('TenantAllowance')
              .select(['meter', 'heldBy', 'amount', 'countsFrom'])
              .where('tenantId', '=', tenantId)
              .orderBy('meter')
              .orderBy('heldBy', 'desc')
              .execute(),
          ),
        ).pipe(
          Effect.orDie,
          Effect.map((rows) =>
            rows.map((row) => ({
              meter: row.meter,
              of: row.heldBy as Held,
              amount: bigintOf(row.amount),
              from: dateOf(row.countsFrom),
            })),
          ),
        ),
      give: Effect.fn('OwnLimits.give')(function* (tenantId, meter, amount) {
        const now = new Date(yield* Clock.currentTimeMillis)
        yield* withDb(say(tenantId, meter, { amount }, now)).pipe(Effect.orDie)
      }),
      beginAnew: Effect.fn('OwnLimits.beginAnew')(function* (tenantId, meter) {
        const now = new Date(yield* Clock.currentTimeMillis)
        yield* withDb(say(tenantId, meter, { countsFrom: now }, now)).pipe(Effect.orDie)
      }),
    }),
  ),
)

export const serviceLayer = Layer.mergeAll(allowancesLayer, ownLimitsLayer)
