import { Effect } from 'effect'
import { allowanceOf, countsFrom, type Holder } from '@qualy/allowance-contract'
import type { Metered } from '@qualy/allowance-contract/plugin'
import { withDatabase } from '@qualy/plugin-database/server'
import { UploadRefused } from '../errors.ts'
import { StorageConfig, type StorageLimits } from './config.ts'
import { advisoryLock, committedOf, lockKey, usageOf } from './db.ts'

// Who is allowed to start an upload, and how two of them at once are stopped
// from both being allowed.
//
// The thing being rationed is not disk. It is the right to hold an upload
// ticket: a ticket names a key, reserves a size and expires on its own, so an
// account that asks for a thousand and uploads nothing has still taken a
// thousand tickets' worth of somebody's allowance. Charging only for objects
// that exist would make that free.

const HOUR_MS = 60 * 60 * 1000

/** the namespaces the two locks are derived in; distinct so they cannot collide */
const TENANT_LOCK = '@qualy/plugin-storage/tenant'
const OWNER_LOCK = '@qualy/plugin-storage/owner'

export interface Admission {
  readonly tenantId: string
  readonly ownerUserId: string
  /** what the ticket will reserve, already checked against the file ceiling */
  readonly bytes: bigint
  /** for the owner's personal space, which has room of its own */
  readonly personal: boolean
  readonly now: number
}

/** what is weighed, by the names a limit of an institution's own would be given under */
export const TENANT_BYTES = 'storage.tenant'
export const OWNER_BYTES = 'storage.owner'
export const PERSONAL_BYTES = 'storage.personal'
export const PERSONAL_UPLOADS = 'storage.personal-uploads'

const tenantRoomOf = (limits: StorageLimits) => ({ amount: limits.tenantHardBytes, period: null })
const personalRoomOf = (limits: StorageLimits) => ({
  amount: limits.personalBytesPerOwner,
  period: null,
})

/** the same two as somebody who looks after the institutions sees them */
export const tenantMeter = Effect.gen(function* () {
  const { limits } = yield* StorageConfig
  const withDb = yield* withDatabase
  const metered: Metered = {
    configured: tenantRoomOf(limits),
    used: (tenantId) => withDb(committedOf(tenantId)).pipe(Effect.orDie),
  }
  return metered
})
export const personalMeter = Effect.map(StorageConfig, ({ limits }): Metered => ({
  configured: personalRoomOf(limits),
}))

/** the room somebody has in their personal space, and what they may put there for a time */
export const personalAllowance = (holder: Required<Holder>, limits: StorageLimits) =>
  Effect.gen(function* () {
    const over = { kind: 'rolling', days: limits.personalUploadDays } as const
    const room = yield* allowanceOf(PERSONAL_BYTES, holder, personalRoomOf(limits))
    const uploads = yield* allowanceOf(PERSONAL_UPLOADS, holder, {
      amount: limits.personalUploadBytesPerOwner,
      period: over,
    })
    return { room: room.amount, uploads: uploads.amount, period: uploads.period ?? over }
  })

const refuse = (reason: UploadRefused['reason']) => Effect.fail(new UploadRefused({ reason }))
type Usage = Effect.Success<ReturnType<typeof usageOf>>

/** there is room among what this person hands in to the business */
const ownRoom = (holder: Required<Holder>, usage: Usage, bytes: bigint, limits: StorageLimits) =>
  Effect.gen(function* () {
    const own = yield* allowanceOf(OWNER_BYTES, holder, {
      amount: limits.maxStoredBytesPerOwner,
      period: null,
    })
    const reserved = usage.reservedBytes - usage.personal.reserved
    if (usage.storedBytes + reserved + bytes > own.amount)
      return yield* refuse('owner-quota-exceeded')
  })

/** there is room in the institution as a whole, and how much that is in all */
const tenantRoom = (tenantId: string, usage: Usage, bytes: bigint, limits: StorageLimits) =>
  Effect.gen(function* () {
    const all = yield* allowanceOf(TENANT_BYTES, { tenantId }, tenantRoomOf(limits))
    if (usage.tenantCommittedBytes + bytes > all.amount)
      return yield* refuse('tenant-quota-exceeded')
    return all.amount
  })

const held = ({ tenantId, ownerUserId }: Pick<Admission, 'tenantId' | 'ownerUserId'>) =>
  Effect.gen(function* () {
    yield* advisoryLock(lockKey(TENANT_LOCK, tenantId))
    yield* advisoryLock(lockKey(OWNER_LOCK, `${tenantId}/${ownerUserId}`))
  })

/**
 * The same judgement for a file that is there already and is handed in to the
 * business as well: it weighs on its owner as anything else they hand in, and
 * there is no ticket and no rate to it.
 */
export const admitHandedIn = (input: Omit<Admission, 'personal'>, limits: StorageLimits) =>
  Effect.gen(function* () {
    yield* held(input)
    const usage = yield* usageOf({
      tenantId: input.tenantId,
      ownerUserId: input.ownerUserId,
      rateWindowFrom: input.now,
      personalFrom: input.now,
    })
    const holder = { tenantId: input.tenantId, userId: input.ownerUserId }
    yield* ownRoom(holder, usage, input.bytes, limits)
    yield* tenantRoom(input.tenantId, usage, input.bytes, limits)
  })

/**
 * Reads usage under the locks that make the reading true.
 *
 * `sum → validate → insert` without a lock is the classic oversell: two
 * fibers read 90 of a 100 limit, both find 10 fits, and the tenant ends up at
 * 110. The advisory locks are transaction-scoped, so the second reader waits
 * until the first has committed its insert and then reads a total that
 * includes it.
 *
 * Always tenant before owner. Two orders is a deadlock waiting for the day one
 * caller reserves for somebody in another tenant.
 */
export const admit = (input: Admission, limits: StorageLimits) =>
  Effect.gen(function* () {
    yield* held(input)

    const holder = { tenantId: input.tenantId, userId: input.ownerUserId }
    const personal = yield* personalAllowance(holder, limits)
    const usage = yield* usageOf({
      tenantId: input.tenantId,
      ownerUserId: input.ownerUserId,
      rateWindowFrom: input.now - HOUR_MS,
      personalFrom: countsFrom(personal.period, input.now),
    })

    if (usage.recentPrepares >= limits.prepareRatePerHour) return yield* refuse('rate-limited')
    if (usage.activeReservations >= limits.maxActiveReservationsPerOwner) {
      return yield* refuse('too-many-reservations')
    }
    if (usage.reservedBytes + input.bytes > limits.maxReservedBytesPerOwner) {
      return yield* refuse('owner-quota-exceeded')
    }
    // Every outstanding ticket is a future staged attachment, so the staged
    // and stored limits have to weigh them too. Counting only what exists lets
    // two tickets each fit under the same remaining room and both be granted -
    // the same oversell the advisory lock closes for reserved bytes, one level
    // further along.
    if (usage.stagedBytes + usage.reservedBytes + input.bytes > limits.maxStagedBytesPerOwner) {
      return yield* refuse('owner-quota-exceeded')
    }
    if (input.personal) {
      if (usage.personal.bytes + usage.personal.reserved + input.bytes > personal.room)
        return yield* refuse('personal-space-full')
      if (usage.personal.uploaded + usage.personal.reserved + input.bytes > personal.uploads)
        return yield* refuse('personal-uploads-exceeded')
    } else {
      yield* ownRoom(holder, usage, input.bytes, limits)
    }
    const room = yield* tenantRoom(input.tenantId, usage, input.bytes, limits)

    return { committed: usage.tenantCommittedBytes + input.bytes, room }
  })

/**
 * What the operator should hear about, once an upload has been allowed.
 *
 * A tenant that crosses the warning line has not done anything wrong, so this
 * is not a refusal; it is the only warning anybody gets before the hard limit
 * starts refusing uploads, and it goes to the log rather than to the person
 * uploading, who cannot act on it. One with room of its own is warned about at
 * the same share of it.
 */
export const tenantPressure = (
  { committed, room }: { readonly committed: bigint; readonly room: bigint },
  limits: StorageLimits,
): 'critical' | 'warning' | null => {
  const past = (line: bigint) => committed * limits.tenantHardBytes >= line * room
  return past(limits.tenantCriticalBytes)
    ? 'critical'
    : past(limits.tenantWarningBytes)
      ? 'warning'
      : null
}
