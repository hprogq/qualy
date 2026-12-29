import { randomUUID } from 'node:crypto'
import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  createTestContext,
  postgresAvailable,
  type TestContext,
} from '@qualy/plugin-database/testkit'
import { Storage } from '../src/server/service.ts'
import { memoryBackend, ok, reasonIn, run, tagOf } from './support/harness.ts'

// The upload story, told against a real database.
//
// Every one of these is about a claim the design makes and a way it could
// quietly stop being true: that the browser's word is never evidence, that a
// ticket costs something before any byte is written, that completing twice
// yields one attachment, and that the key an upload is authorized for is the
// key it keeps.

const owner = () => ({ tenantId: randomUUID(), ownerUserId: randomUUID() })

const prepare = (input: {
  tenantId: string
  ownerUserId: string
  size?: bigint
  filename?: string
}) =>
  Effect.flatMap(Storage, (storage) =>
    storage.prepareUpload({
      tenantId: input.tenantId,
      ownerUserId: input.ownerUserId,
      filename: input.filename ?? 'evidence.pdf',
      declaredMime: 'application/pdf',
      size: input.size ?? 1024n,
    }),
  )

describe.skipIf(!postgresAvailable)('storage', () => {
  let context: TestContext
  beforeAll(async () => {
    context = await createTestContext('storage')
  })
  afterAll(async () => {
    await context?.dispose()
  })

  it('reserves a key before a single byte is written', async () => {
    const { tenantId, ownerUserId } = owner()
    const backend = memoryBackend()
    const ticket = ok(await run(context.url, backend, prepare({ tenantId, ownerUserId })))

    expect(ticket.grant.driver).toBe('memory')
    // the key is the attachment's final resting place, decided now
    const row = await context.row<{ storage_key: string; status: string; reserved_bytes: string }>(
      'select storage_key, status, reserved_bytes from storage_upload_reservations where id = $1',
      [ticket.reservationId],
    )
    expect(row.storage_key).toBe(`attachments/${tenantId}/${ticket.attachmentId}`)
    expect(row.status).toBe('issued')
    expect(row.reserved_bytes).toBe('1024')
    // and nothing has been written yet
    expect(backend.keys()).toEqual([])
  })

  it('refuses to complete an upload the backend cannot see', async () => {
    const { tenantId, ownerUserId } = owner()
    const backend = memoryBackend()
    const exit = await run(
      context.url,
      backend,
      Effect.gen(function* () {
        const storage = yield* Storage
        const ticket = yield* prepare({ tenantId, ownerUserId })
        return yield* storage.completeUpload({
          tenantId,
          ownerUserId,
          reservationId: ticket.reservationId,
        })
      }),
    )

    expect(tagOf(exit)).toBe('STORAGE_RESERVATION_INVALID')
    expect(reasonIn(exit)).toBe('not-uploaded')
    // the ticket survives, because uploading again is the answer
    const row = await context.row<{ status: string }>(
      'select status from storage_upload_reservations order by created_at desc limit 1',
    )
    expect(row.status).toBe('issued')
  })

  it('records the size and fingerprint the backend reports, not the declared ones', async () => {
    const { tenantId, ownerUserId } = owner()
    const backend = memoryBackend()
    const meta = ok(
      await run(
        context.url,
        backend,
        Effect.gen(function* () {
          const storage = yield* Storage
          const ticket = yield* prepare({ tenantId, ownerUserId, size: 4096n })
          // the client said 4096 and wrote 11
          backend.put(`attachments/${tenantId}/${ticket.attachmentId}`, Buffer.from('hello world'))
          return yield* storage.completeUpload({
            tenantId,
            ownerUserId,
            reservationId: ticket.reservationId,
          })
        }),
      ),
    )

    expect(meta.size).toBe(11n)
    expect(meta.status).toBe('staged')
    expect(meta.integrityAlgorithm).toBe('sha256')
    expect(meta.integrityValue).toHaveLength(64)
  })

  it('answers a repeated complete with the attachment it already made', async () => {
    const { tenantId, ownerUserId } = owner()
    const backend = memoryBackend()
    const [first, second] = ok(
      await run(
        context.url,
        backend,
        Effect.gen(function* () {
          const storage = yield* Storage
          const ticket = yield* prepare({ tenantId, ownerUserId })
          backend.put(`attachments/${tenantId}/${ticket.attachmentId}`, Buffer.from('once'))
          const complete = () =>
            storage.completeUpload({ tenantId, ownerUserId, reservationId: ticket.reservationId })
          const one = yield* complete()
          const two = yield* complete()
          return [one, two] as const
        }),
      ),
    )

    expect(second.id).toBe(first.id)
    const rows = await context.query('select id from storage_attachments where tenant_id = $1', [
      tenantId,
    ])
    expect(rows.rows).toHaveLength(1)
  })

  it('tells which files are one and the same, whoever sent them and whatever they are called', async () => {
    const { tenantId, ownerUserId } = owner()
    const backend = memoryBackend()
    const groups = ok(
      await run(
        context.url,
        backend,
        Effect.gen(function* () {
          const storage = yield* Storage
          const kept = (bytes: string, who: string, tenant = tenantId) =>
            Effect.gen(function* () {
              const ticket = yield* storage.prepareUpload({
                tenantId: tenant,
                ownerUserId: who,
                filename: `${randomUUID()}.pdf`,
                declaredMime: 'application/pdf',
                size: 1024n,
              })
              backend.put(`attachments/${tenant}/${ticket.attachmentId}`, Buffer.from(bytes))
              return (yield* storage.completeUpload({
                tenantId: tenant,
                ownerUserId: who,
                reservationId: ticket.reservationId,
              })).id
            })
          const elsewhere = randomUUID()
          const once = yield* kept('a certificate', ownerUserId)
          const other = yield* kept('another certificate', ownerUserId)
          const twice = yield* kept('a certificate', randomUUID())
          // another tenant's copy is nothing to this one
          const foreign = yield* kept('a certificate', ownerUserId, elsewhere)
          const alike = (attachmentIds: readonly string[]) =>
            storage.alike({ tenantId, attachmentIds })
          return {
            same: [once, twice].toSorted(),
            all: yield* alike([once, other, twice, foreign]),
            part: yield* alike([once, other]),
            again: yield* alike([twice, once]),
          }
        }),
      ),
    )
    expect(groups.all).toEqual([
      { content: expect.any(String) as string, attachmentIds: groups.same },
    ])
    expect(groups.part).toEqual([])
    // the content goes by one word whichever files are asked about
    expect(groups.again[0]!.content).toBe(groups.all[0]!.content)
  })

  it('refuses an oversized upload without handing back the quota it owes', async () => {
    const { tenantId, ownerUserId } = owner()
    const backend = memoryBackend()
    const exit = await run(
      context.url,
      backend,
      Effect.gen(function* () {
        const storage = yield* Storage
        const ticket = yield* prepare({ tenantId, ownerUserId, size: 8n })
        backend.put(
          `attachments/${tenantId}/${ticket.attachmentId}`,
          Buffer.from('far more than eight bytes'),
        )
        return yield* storage.completeUpload({
          tenantId,
          ownerUserId,
          reservationId: ticket.reservationId,
        })
      }),
    )

    expect(reasonIn(exit)).toBe('oversized')
    // the object is still there, so the reservation still owes for it: marking
    // the ticket failed here would return the quota and leave the sweep - which
    // only looks at issued tickets - with nothing to find
    expect(backend.keys()).toHaveLength(1)
    const row = await context.row<{ status: string }>(
      'select status from storage_upload_reservations where tenant_id = $1',
      [tenantId],
    )
    expect(row.status).toBe('issued')
  })

  it('refuses to complete somebody else’s ticket', async () => {
    const { tenantId, ownerUserId } = owner()
    const backend = memoryBackend()
    const exit = await run(
      context.url,
      backend,
      Effect.gen(function* () {
        const storage = yield* Storage
        const ticket = yield* prepare({ tenantId, ownerUserId })
        backend.put(`attachments/${tenantId}/${ticket.attachmentId}`, Buffer.from('mine'))
        return yield* storage.completeUpload({
          tenantId,
          ownerUserId: randomUUID(),
          reservationId: ticket.reservationId,
        })
      }),
    )

    expect(tagOf(exit)).toBe('STORAGE_RESERVATION_NOT_FOUND')
  })

  it('never serves an object as the type its uploader claimed', async () => {
    const { tenantId, ownerUserId } = owner()
    const backend = memoryBackend()
    const served = ok(
      await run(
        context.url,
        backend,
        Effect.gen(function* () {
          const storage = yield* Storage
          const ticket = yield* storage.prepareUpload({
            tenantId,
            ownerUserId,
            filename: 'proof.html',
            // whatever an uploader says it is
            declaredMime: 'text/html',
            size: 11n,
          })
          backend.put(`attachments/${tenantId}/${ticket.attachmentId}`, Buffer.from('<h1>hi</h1>'))
          yield* storage.completeUpload({
            tenantId,
            ownerUserId,
            reservationId: ticket.reservationId,
          })
          const opened = yield* storage.open(
            { tenantId, attachmentId: ticket.attachmentId },
            () => Effect.void,
          )
          ;(opened.target as { body?: { return?: () => void } }).body?.return?.()
          return { asked: backend.servedAs(), declared: opened.meta.declaredMime }
        }),
      ),
    )

    // A backend that signs its own url puts this straight on the response,
    // and `nosniff` holds the browser to exactly what it says - so repeating
    // the uploader's word for it would let a stored file be a document on an
    // origin somebody trusts.
    expect(served.declared).toBe('text/html')
    expect(served.asked).toBe('application/octet-stream')
  })

  it('does not let one tenant read another tenant’s attachment', async () => {
    const { tenantId, ownerUserId } = owner()
    const backend = memoryBackend()
    const exit = await run(
      context.url,
      backend,
      Effect.gen(function* () {
        const storage = yield* Storage
        const ticket = yield* prepare({ tenantId, ownerUserId })
        backend.put(`attachments/${tenantId}/${ticket.attachmentId}`, Buffer.from('private'))
        yield* storage.completeUpload({
          tenantId,
          ownerUserId,
          reservationId: ticket.reservationId,
        })
        return yield* storage.metadata({
          tenantId: randomUUID(),
          attachmentId: ticket.attachmentId,
        })
      }),
    )

    expect(tagOf(exit)).toBe('STORAGE_ATTACHMENT_NOT_FOUND')
  })
})

describe.skipIf(!postgresAvailable)('server-side attachment reads', () => {
  let context: TestContext
  beforeAll(async () => {
    context = await createTestContext('storage-read')
  })
  afterAll(async () => {
    await context?.dispose()
  })

  it('keeps what the server made of a file as a file like any other', async () => {
    const { tenantId, ownerUserId } = owner()
    const backend = memoryBackend()
    const bytes = Buffer.from('a picture of the third page')
    const { kept, bound } = ok(
      await run(
        context.url,
        backend,
        Effect.gen(function* () {
          const storage = yield* Storage
          const made = yield* storage.keep({
            tenantId,
            ownerUserId,
            filename: 'page-3.jpg',
            mime: 'image/jpeg',
            bytes,
          })
          return {
            kept: made,
            bound: yield* storage.bind({ tenantId, attachmentId: made.id, ownerUserId }),
          }
        }),
      ),
    )
    expect(kept).toMatchObject({
      status: 'staged',
      filename: 'page-3.jpg',
      declaredMime: 'image/jpeg',
      size: BigInt(bytes.byteLength),
    })
    // staged until something refers to it, and swept where nothing ever does
    expect(bound.status).toBe('bound')
    expect(backend.keys()).toEqual([`attachments/${tenantId}/${kept.id}`])
    const row = await context.row<{ made: boolean; ticket: string }>(
      `select a.made, r.status as ticket from storage_attachments a
       join storage_upload_reservations r on r.attachment_id = a.id where a.id = $1`,
      [kept.id],
    )
    expect(row).toEqual({ made: true, ticket: 'completed' })
  })

  it('authorizes before reading and keeps the completed revision', async () => {
    const { tenantId, ownerUserId } = owner()
    const backend = memoryBackend('memory', { versioned: true })
    const ticket = ok(await run(context.url, backend, prepare({ tenantId, ownerUserId })))
    const key = `attachments/${tenantId}/${ticket.attachmentId}`
    backend.put(key, Buffer.from('original'))
    const meta = ok(
      await run(
        context.url,
        backend,
        Effect.flatMap(Storage, (storage) =>
          storage.completeUpload({ tenantId, ownerUserId, reservationId: ticket.reservationId }),
        ),
      ),
    )
    backend.put(key, Buffer.from('replacement'))
    const denied = await run(
      context.url,
      backend,
      Effect.scoped(
        Effect.gen(function* () {
          const storage = yield* Storage
          return yield* storage.read({ tenantId, attachmentId: meta.id }, () =>
            Effect.fail('denied'),
          )
        }),
      ),
    )
    expect(denied._tag).toBe('Failure')
    expect(backend.openedRevision()).toBeUndefined()
    const read = ok(
      await run(
        context.url,
        backend,
        Effect.scoped(
          Effect.gen(function* () {
            const storage = yield* Storage
            const file = yield* storage.read({ tenantId, attachmentId: meta.id }, () => Effect.void)
            return yield* Effect.promise(async () =>
              Buffer.concat(
                await (async () => {
                  const chunks: Uint8Array[] = []
                  for await (const chunk of file.body) chunks.push(chunk)
                  return chunks
                })(),
              ).toString(),
            )
          }),
        ),
      ),
    )
    expect(read).toBe('original')
    const foreign = await run(
      context.url,
      backend,
      Effect.scoped(
        Effect.gen(function* () {
          const storage = yield* Storage
          return yield* storage.read(
            { tenantId: randomUUID(), attachmentId: meta.id },
            () => Effect.void,
          )
        }),
      ),
    )
    expect(tagOf(foreign)).toBe('STORAGE_ATTACHMENT_NOT_FOUND')
  })
})
