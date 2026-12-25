import { Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type { BatchAuthority } from '../batch/authority.ts'
import { AccessInvalid, type BatchNotFound, BatchReadOnly } from '../errors.ts'
import { BATCH_STAFF_CODES } from '../permissions.ts'
import type { ServiceContext } from '../server/context.ts'
import { type ChosenStaff, isNamed, staffChosen } from './choosing.ts'
import { turnOff, turnOn } from './db.ts'
import { type Duty, emptiedBy } from './duties.ts'
import type { Denial } from './holdings.ts'
import type { Staff } from './staff.ts'

// What a round turns off for somebody, whoever gave it to them, and on again.
// It narrows this round alone: what the organization gave them stands.

export interface Turning {
  readonly whom: ChosenStaff
  readonly codes: readonly string[]
  readonly off: boolean
  readonly reason: string | null
}

export interface TurningMethods {
  readonly turnAccess: (
    tenantId: string,
    batchId: string,
    asked: Turning,
    as: Principal,
  ) => Effect.Effect<
    { readonly people: number },
    BatchNotFound | BatchReadOnly | AccessInvalid | AccessDenied
  >
}

/** the people and capabilities it comes to: what somebody holds goes off, what is off comes on */
export const turnedPairs = (
  staff: Pick<Staff, 'holdings' | 'denials'>,
  {
    userIds,
    codes,
    off,
  }: {
    readonly userIds: readonly string[]
    readonly codes: readonly string[]
    readonly off: boolean
  },
): readonly { readonly userId: string; readonly code: string }[] => {
  const people = new Set(userIds)
  const found = new Map<string, { userId: string; code: string }>()
  const add = (userId: string, code: string) => found.set(`${userId}/${code}`, { userId, code })
  if (!off) {
    for (const { userId, code } of staff.denials) {
      if (people.has(userId) && codes.includes(code)) add(userId, code)
    }
    return [...found.values()]
  }
  const already = new Set(staff.denials.map(({ userId, code }) => `${userId}/${code}`))
  for (const holding of staff.holdings) {
    if (!people.has(holding.userId)) continue
    for (const { code, standing } of holding.codes) {
      if (standing.is !== 'held' || !codes.includes(code)) continue
      if (!already.has(`${holding.userId}/${code}`)) add(holding.userId, code)
    }
  }
  return [...found.values()]
}

/** the steps nobody would be left for */
export const emptiedByTurning = (
  staff: Staff,
  asked: { readonly userIds: readonly string[]; readonly codes: readonly string[] },
): readonly Duty[] => {
  const more = turnedPairs(staff, { ...asked, off: true }).map(({ userId, code }): Denial => ({
    userId,
    code,
    reason: null,
    denied: { at: staff.now, by: null },
  }))
  return emptiedBy(staff.duties, staff.dutiesIf({ denials: [...staff.denials, ...more] }))
}

export const makeTurningMethods = (
  { withDb }: Pick<ServiceContext, 'withDb'>,
  readStaff: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<Staff, never, never>,
  { requireBatchAdministration, lockManagedBatch }: BatchAuthority,
): TurningMethods => ({
  turnAccess: Effect.fn('Assessment.turnAccess')(function* (tenantId, batchId, asked, as) {
    yield* requireBatchAdministration(tenantId, batchId, as)
    if (!asked.codes.every((code) => (BATCH_STAFF_CODES as readonly string[]).includes(code))) {
      return yield* new AccessInvalid({ reason: 'permission-not-known' })
    }
    return yield* withDb(
      transaction(
        Effect.gen(function* () {
          const locked = yield* lockManagedBatch(tenantId, batchId, as)
          // turning something on for a closed round hands it back for the day
          // it reopens; turning it off only narrows, and stays open
          if (locked.status === 'archived' && !asked.off) return yield* new BatchReadOnly()
          const staff = yield* readStaff(tenantId, batchId, as)
          const chosen = staffChosen(staff, asked.whom)
          // nobody edits their own standing: whoever could take their own
          // authority away could lock themselves out of the round they answer
          // for. Everybody on a list is everybody but whoever asks.
          if (isNamed(asked.whom) && chosen.includes(as.userId)) {
            return yield* new AccessInvalid({ reason: 'self-adjustment' })
          }
          const pairs = turnedPairs(staff, {
            userIds: chosen.filter((id) => id !== as.userId),
            codes: asked.codes,
            off: asked.off,
          })
          if (pairs.length === 0) return yield* new AccessInvalid({ reason: 'nothing-left' })
          const userIds = [...new Set(pairs.map(({ userId }) => userId))]
          if (asked.off) {
            yield* turnOff({
              tenantId,
              batchId,
              off: pairs.map(({ userId, code }) => ({ whose: userId, code })),
              reason: asked.reason,
              by: as.userId,
            })
          } else {
            yield* turnOn({ tenantId, batchId, userIds, codes: asked.codes })
          }
          return { people: userIds.length }
        }),
      ),
    ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
  }),
})
