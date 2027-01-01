import { randomUUID } from 'node:crypto'
import { Effect, Layer } from 'effect'
import { TestClock } from 'effect/testing'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Allowances, type AllowancesShape } from '@qualy/allowance-contract'
import { databaseFor, createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import type { TestContext } from '@qualy/plugin-database/testkit'
import type { Orm } from '@qualy/plugin-database/server'
import { entities } from '../src/db/entities.ts'
import { cleanupLayer, StorageCleanup } from '../src/server/cleanup.ts'
import { DEFAULT_LIMITS, StorageConfig, type StorageLimits } from '../src/server/config.ts'
import { registryLayer, type StorageBackends } from '../src/server/registry.ts'
import { Storage, serviceLayer } from '../src/server/service.ts'
import { backendLayer, memoryBackend, type MemoryBackend } from '../src/testkit/index.ts'
import { ok, reasonIn } from './support/harness.ts'

// The files that are somebody's own: what they weigh and against whom, that
// what is used is never swept away, and what taking one away comes to.

const stack = (url: string, backend: MemoryBackend, limits: Partial<StorageLimits>) =>
  Layer.mergeAll(serviceLayer, cleanupLayer).pipe(
    Layer.provideMerge(
      backendLayer(backend).pipe(
        Layer.provideMerge(registryLayer),
        Layer.provideMerge(
          Layer.succeed(StorageConfig, {
            defaultBackend: backend.code,
            limits: { ...DEFAULT_LIMITS, ...limits },
          }),
        ),
      ),
    ),
    Layer.provideMerge(databaseFor(url, { entities: [...entities] })),
    Layer.provideMerge(TestClock.layer()),
  )

interface Owner {
  readonly tenantId: string
  readonly ownerUserId: string
}
const somebody = (tenantId: string = randomUUID()): Owner => ({
  tenantId,
  ownerUserId: randomUUID(),
})
const DAY = 24 * 60 * 60 * 1000

describe.skipIf(!postgresAvailable)('a personal space', () => {
  let context: TestContext
  let backend: MemoryBackend
  beforeAll(async () => {
    context = await createTestContext('storage-personal')
  })
  afterAll(async () => {
    await context?.dispose()
  })
  beforeEach(async () => {
    backend = memoryBackend()
    await context.query('truncate storage_upload_reservations, storage_attachments cascade')
  })

  const run = <A, E>(
    effect: Effect.Effect<A, E, Storage | StorageCleanup | StorageBackends | Orm>,
    limits: Partial<StorageLimits> = {},
  ) =>
    Effect.runPromiseExit(
      Effect.scoped(Effect.provide(effect, stack(context.url, backend, limits))),
    )

  /** a file of so many bytes, uploaded, and used by something where it is kept */
  const put = (
    owner: Owner,
    bytes: number,
    { personal = true, kept = true, name = 'plan.pdf' } = {},
  ) =>
    Effect.gen(function* () {
      const storage = yield* Storage
      const ticket = yield* storage.prepareUpload({
        ...owner,
        filename: name,
        declaredMime: 'application/pdf',
        size: BigInt(bytes),
        personal,
      })
      backend.put(`attachments/${owner.tenantId}/${ticket.attachmentId}`, Buffer.alloc(bytes, 1))
      yield* storage.completeUpload({ ...owner, reservationId: ticket.reservationId })
      if (kept) yield* storage.bind({ ...owner, attachmentId: ticket.attachmentId })
      return ticket.attachmentId
    })
  const readable = ({ tenantId }: Owner, attachmentId: string) =>
    Effect.flatMap(Storage, (storage) =>
      storage.open({ tenantId, attachmentId }, () => Effect.void),
    ).pipe(
      Effect.as(true),
      Effect.catch(() => Effect.succeed(false)),
    )

  it('has room of its own, which what is handed in takes nothing from, and the other way round', async () => {
    const owner = somebody()
    const limits = { personalBytesPerOwner: 1000n, maxStoredBytesPerOwner: 1000n }
    const seen = ok(
      await run(
        Effect.gen(function* () {
          const storage = yield* Storage
          yield* put(owner, 900)
          yield* put(owner, 900, { personal: false })
          return {
            space: yield* storage.personalSpace(owner),
            files: yield* storage.personalFiles(owner, { order: 'latest', page: 1, pageSize: 20 }),
            other: yield* storage.personalSpace(somebody(owner.tenantId)),
          }
        }),
        limits,
      ),
    )
    expect(seen.space).toMatchObject({ used: 900n, room: 1000n, uploaded: 900n })
    // a file of the business is none of theirs to look through
    expect(seen.files).toMatchObject({ total: 1, files: [{ size: 900n }] })
    expect(seen.other.used).toBe(0n)
    expect(reasonIn(await run(put(owner, 200), limits))).toBe('personal-space-full')
    expect(reasonIn(await run(put(owner, 200, { personal: false }), limits))).toBe(
      'owner-quota-exceeded',
    )
  })

  it('never has what is used swept away, and lets go of what was chosen and not sent', async () => {
    const owner = somebody()
    const seen = ok(
      await run(
        Effect.gen(function* () {
          const { sweepStagedAttachments, sweepReleasedAttachments } = yield* StorageCleanup
          const sent = yield* put(owner, 100)
          const unsent = yield* put(owner, 100, { kept: false })
          yield* TestClock.adjust(25 * 60 * 60 * 1000)
          const swept = yield* sweepStagedAttachments
          // nor years after, for as long as nobody takes it away
          yield* TestClock.adjust(10 * 365 * DAY)
          yield* sweepStagedAttachments
          const released = yield* sweepReleasedAttachments
          return {
            swept,
            released,
            sent: yield* readable(owner, sent),
            unsent: yield* readable(owner, unsent),
          }
        }),
      ),
    )
    expect(seen).toEqual({
      swept: { claimed: 1, removed: 1 },
      released: { claimed: 0, removed: 0 },
      sent: true,
      unsent: false,
    })
    expect(backend.keys()).toHaveLength(1)
  })

  it('gives the room back at once, and keeps the object for its years', async () => {
    const owner = somebody()
    const seen = ok(
      await run(
        Effect.gen(function* () {
          const storage = yield* Storage
          const { sweepReleasedAttachments, sweepStagedAttachments } = yield* StorageCleanup
          const file = yield* put(owner, 600)
          // not somebody else's to take away, whichever institution they are of
          const stranger = yield* storage.release(somebody(owner.tenantId), [file])
          const elsewhere = yield* storage.release({ ...owner, tenantId: randomUUID() }, [file])
          const gone = yield* storage.release(owner, [file])
          const again = yield* storage.release(owner, [file])
          const space = yield* storage.personalSpace(owner)
          const there = yield* readable(owner, file)
          yield* TestClock.adjust((3 * 365 - 1) * DAY)
          yield* sweepStagedAttachments
          const early = yield* sweepReleasedAttachments
          const kept = backend.keys().length
          yield* TestClock.adjust(2 * DAY)
          return {
            stranger,
            elsewhere,
            gone,
            again,
            space,
            there,
            early,
            kept,
            late: yield* sweepReleasedAttachments,
          }
        }),
        { personalBytesPerOwner: 1000n },
      ),
    )
    const nothing = { files: 0, bytes: 0n }
    expect(seen).toMatchObject({ stranger: nothing, elsewhere: nothing, again: nothing })
    expect(seen.gone).toEqual({ files: 1, bytes: 600n })
    expect(seen.space).toMatchObject({ used: 0n, uploaded: 600n })
    expect(seen.there).toBe(false)
    expect(seen).toMatchObject({ early: { removed: 0 }, kept: 1, late: { removed: 1 } })
    expect(backend.keys()).toHaveLength(0)
  })

  it('hands a file in to the business, which keeps it whatever becomes of the other', async () => {
    const owner = somebody()
    const limits = { personalBytesPerOwner: 1000n, maxStoredBytesPerOwner: 1000n }
    const seen = ok(
      await run(
        Effect.gen(function* () {
          const storage = yield* Storage
          const { sweepReleasedAttachments } = yield* StorageCleanup
          const file = yield* put(owner, 600)
          const handIn = (by: Owner, attachmentId: string) =>
            Effect.result(storage.handIn({ ...by, attachmentId }))
          const kept = yield* storage.handIn({ ...owner, attachmentId: file })
          // it weighs as what they hand in, and a second one has no room there
          const again = yield* handIn(owner, file)
          const stranger = yield* handIn(somebody(owner.tenantId), file)
          const twice = yield* handIn(owner, kept.id)
          const space = yield* storage.personalSpace(owner)
          yield* storage.release(owner, [file])
          const gone = yield* handIn(owner, file)
          yield* TestClock.adjust((3 * 365 + 1) * DAY)
          const swept = yield* sweepReleasedAttachments
          return {
            kept,
            file,
            space,
            swept,
            refused: [again, stranger, twice, gone].map((one) =>
              one._tag === 'Failure'
                ? 'reason' in one.failure
                  ? one.failure.reason
                  : one.failure._tag
                : 'done',
            ),
            there: [yield* readable(owner, kept.id), yield* readable(owner, file)],
          }
        }),
        limits,
      ),
    )
    expect(seen.kept).toMatchObject({ filename: 'plan.pdf', size: 600n, status: 'bound' })
    expect(seen.kept.id).not.toBe(seen.file)
    expect(seen.space.used).toBe(600n)
    expect(seen.refused).toEqual([
      'owner-quota-exceeded',
      'STORAGE_ATTACHMENT_NOT_FOUND',
      'STORAGE_ATTACHMENT_NOT_FOUND',
      'STORAGE_ATTACHMENT_NOT_FOUND',
    ])
    // its row went, and the object stayed for the one that reads it
    expect(seen.swept.removed).toBe(1)
    expect(seen.there).toEqual([true, false])
    expect(backend.keys()).toHaveLength(1)
  })

  it('takes in no more than so much within so many days, whatever was taken away again', async () => {
    const owner = somebody()
    const limits = { personalBytesPerOwner: 1000n, personalUploadBytesPerOwner: 1500n }
    const through = Effect.gen(function* () {
      const storage = yield* Storage
      for (let i = 0; i < 2; i++) yield* storage.release(owner, [yield* put(owner, 700)])
      const more = yield* Effect.flip(put(owner, 700))
      yield* TestClock.adjust(31 * DAY)
      yield* put(owner, 700)
      return (more as { reason?: string }).reason
    })
    expect(ok(await run(through, limits))).toBe('personal-uploads-exceeded')
  })

  it('counts what is on its way, so that two at once do not both take the last room', async () => {
    const owner = somebody()
    const exits = ok(
      await run(
        Effect.forEach([1, 2, 3], () => Effect.exit(put(owner, 400)), { concurrency: 'unbounded' }),
        { personalBytesPerOwner: 1000n },
      ),
    )
    expect(exits.filter(({ _tag }) => _tag === 'Success')).toHaveLength(2)
  })

  it('asks whoever knows better than the configuration how much is allowed', async () => {
    const owner = somebody()
    const asked: string[] = []
    // what a plugin that sells room would answer: more for this one alone
    const more: AllowancesShape = {
      of: (meter, holder, configured) =>
        Effect.sync(() => {
          asked.push(meter)
          return meter === 'storage.personal' && holder.userId === owner.ownerUserId
            ? { ...configured, amount: 5000n }
            : configured
        }),
    }
    const seen = ok(
      await run(
        Effect.gen(function* () {
          const storage = yield* Storage
          yield* put(owner, 3000)
          return {
            mine: (yield* storage.personalSpace(owner)).room,
            others: (yield* storage.personalSpace(somebody(owner.tenantId))).room,
          }
        }).pipe(Effect.provideService(Allowances, more)),
        { personalBytesPerOwner: 1000n },
      ),
    )
    expect(seen).toEqual({ mine: 5000n, others: 1000n })
    expect(new Set(asked)).toEqual(
      new Set(['storage.personal', 'storage.personal-uploads', 'storage.tenant']),
    )
  })

  it('pages through what there is, the latest or the largest first', async () => {
    const owner = somebody()
    const seen = ok(
      await run(
        Effect.gen(function* () {
          const storage = yield* Storage
          for (const [name, bytes] of [
            ['a%b.pdf', 100],
            ['b.pdf', 300],
            ['c.pdf', 200],
          ] as const) {
            yield* put(owner, bytes, { name })
            yield* TestClock.adjust(1000)
          }
          const names = (asked: Partial<Parameters<typeof storage.personalFiles>[1]>) =>
            Effect.map(
              storage.personalFiles(owner, { order: 'latest', page: 1, pageSize: 2, ...asked }),
              ({ files, page, total }) => [files.map(({ filename }) => filename), page, total],
            )
          return {
            latest: yield* names({}),
            largest: yield* names({ order: 'largest' }),
            past: yield* names({ page: 9 }),
            found: yield* names({ search: '%' }),
          }
        }),
      ),
    )
    expect(seen).toEqual({
      latest: [['c.pdf', 'b.pdf'], 1, 3],
      largest: [['b.pdf', 'c.pdf'], 1, 3],
      past: [['a%b.pdf'], 2, 3],
      found: [['a%b.pdf'], 1, 1],
    })
  })
})
