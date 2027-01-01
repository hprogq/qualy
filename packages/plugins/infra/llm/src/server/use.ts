import { Clock, Effect } from 'effect'
import { BadRequest } from '@qualy/api-kit/schema'
import { dayKey, daysUpTo, isZone } from '@qualy/date-format/days'
import { withDatabase, QueryFailed, type Orm } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import { MANAGE } from '../permissions.ts'
import { capabilitiesIn, serviceIn, type AiFeature, type AiUse, type OnDays } from '../plugin.ts'
import { LlmTenantUnavailable } from '../tenant-errors.ts'
import { shareOf } from './calls.ts'
import { load } from './conditions.ts'
import type { LlmSettings } from './config.ts'
import { callsByDay } from './db.ts'

// What an institution has used AI for lately, how much of what it may spend
// is gone, and who each ability is open to.
//
// Numbers alone. What was asked and answered is the conversations', which are
// read by the people they are of, and what it cost is the operator's: here it
// is a share of what there is.

/** as many days as it is told over */
const DAYS = 30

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
          budget: yield* shareOf(settings, { tenantId }, now),
        }
      }),
    )

  /** the people who may use each ability that is used by people */
  const reach = (as: Principal) =>
    Effect.gen(function* () {
      yield* rbac.require(as, MANAGE)
      // the service is asked for on its own as well: who may come in at all
      const used = [...(root ? [root] : []), ...caps].flatMap((c) =>
        c.kind === 'background' ? [] : [c],
      )
      const counted = yield* rbac.countPeopleWith(
        as.tenantId,
        used.map(({ permission }) => permission),
      )
      const everyone = !!root && (yield* safe(load(as.tenantId, root.code)))?.openToAll === true
      return used.map(({ code, permission }) => ({
        code,
        everyone: everyone && permission === root.permission,
        ...(counted.get(permission) ?? { people: 0, roles: [] }),
      }))
    })

  return { use, reach }
})
