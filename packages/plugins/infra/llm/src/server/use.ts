import { Clock, Effect } from 'effect'
import { BadRequest } from '@qualy/api-kit/schema'
import { dayKey, daysUpTo, isZone } from '@qualy/date-format/days'
import { withDatabase, QueryFailed, type Orm } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import { MANAGE } from '../permissions.ts'
import { capabilitiesIn, serviceIn, type AiFeature, type AiUse, type OnDays } from '../plugin.ts'
import { LlmTenantUnavailable } from '../tenant-errors.ts'
import type { LlmSettings } from './config.ts'
import { callsByDay, lastReserved, spentFrom, tenantSpentSince } from './db.ts'

// What an institution has used AI for lately, how much of what it may spend
// is gone, and who each ability is open to.
//
// Numbers alone. What was asked and answered is the conversations', which are
// read by the people they are of, and what it cost is the operator's: here it
// is a share of what there is.

/** as many days as it is told over */
const DAYS = 30
const DAY_MS = 86_400_000

const NOTHING: AiUse = { days: [], people: 0, abilities: [] }

export const makeUse = Effect.fn('Llm.makeUse')(function* (
  catalog: readonly AiFeature[],
  settings: LlmSettings,
) {
  const rbac = yield* Rbac
  const withDb = yield* withDatabase
  const safe = <A, E>(task: Effect.Effect<A, E | QueryFailed, Orm>) =>
    Effect.catchIf(withDb(task), (e): e is QueryFailed => e instanceof QueryFailed, Effect.die)
  const root = serviceIn(catalog)
  const caps = capabilitiesIn(catalog)
  const alone = caps.filter((c) => c.kind === 'background').map((c) => c.code)

  /** how far what may be spent is gone, by the same window it is allowed by */
  const budgetOf = Effect.fn('Llm.budgetOf')(function* (tenantId: string, now: number) {
    const { tenantMicros, tenantWindowDays } = settings.budgets
    const since = new Date(now - tenantWindowDays * DAY_MS)
    const spent = yield* tenantSpentSince({ tenantId, since })
    // the next call is turned away once what it asks for does not fit any more
    const next = yield* lastReserved(tenantId)
    const full = tenantMicros === 0n || spent + next > tenantMicros
    const from = full
      ? yield* spentFrom({ tenantId, since, micros: tenantMicros - next })
      : undefined
    return {
      days: tenantWindowDays,
      used: full ? 100 : Number((spent * 100n) / tenantMicros),
      spent: full,
      backOn: from
        ? new Date(new Date(from).getTime() + tenantWindowDays * DAY_MS).toISOString()
        : null,
    }
  })

  const use = (as: Principal, zone: string) =>
    safe(
      Effect.gen(function* () {
        yield* rbac.require(as, MANAGE)
        if (!isZone(zone)) return yield* new BadRequest({ message: `not a time zone: ${zone}` })
        if (!root) return yield* new LlmTenantUnavailable()
        const { tenantId } = as
        const now = yield* Clock.currentTimeMillis
        const starts = daysUpTo(now, DAYS, zone).slice(0, -1)
        const keys = starts.map((at) => dayKey(at, zone))
        const since = new Date(starts[0]!)
        const spread = (days: OnDays) => {
          const known = new Map(days.map(({ day, count }) => [day, count]))
          return keys.map((key) => known.get(key) ?? 0)
        }
        const told = root.used ? yield* root.used({ tenantId, since, zone }) : NOTHING
        const calls = alone.length ? yield* callsByDay({ tenantId, codes: alone, since, zone }) : []
        return {
          starts,
          days: spread(told.days),
          people: told.people,
          capabilities: caps.map(({ code, kind }) => {
            if (kind === 'background')
              return {
                code,
                days: spread(calls.filter(({ purpose }) => purpose === code)),
                people: null,
                operations: [],
              }
            const own = told.abilities.find((one) => one.code === code)
            return {
              code,
              days: spread(own?.days ?? []),
              people: own?.people ?? 0,
              operations: own?.operations ?? [],
            }
          }),
          budget: yield* budgetOf(tenantId, now),
        }
      }),
    )

  /** the people who may use each ability that is used by people */
  const reach = (as: Principal) =>
    Effect.gen(function* () {
      yield* rbac.require(as, MANAGE)
      const used = caps.flatMap((c) => (c.kind === 'conversation' ? [c] : []))
      const counted = yield* rbac.countPeopleWith(
        as.tenantId,
        used.map(({ permission }) => permission),
      )
      return used.map(({ code, permission }) => ({
        code,
        ...(counted.get(permission) ?? { people: 0, roles: [] }),
      }))
    })

  return { use, reach }
})
