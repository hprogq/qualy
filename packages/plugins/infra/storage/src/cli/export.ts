import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { pipeline } from 'node:stream/promises'
import path from 'node:path'
import { Data, Effect } from 'effect'
import { institutionAsked } from '@qualy/auth-contract/place'
import { CliRefused, type RuntimeCliContext } from '@qualy/plugin-kit/cli'
import { withDatabase } from '@qualy/plugin-database/server'
import { StorageBackends } from '../server/registry.ts'
import { attachmentsToExport, type ExportRow } from '../server/db.ts'
import { Crc64 } from './crc64.ts'

// `qualy storage export --to <dir> [--except <backend>]... [--tenant <slug>]`
//
// Every attachment, of all institutions or of one, read directly from the
// backend that wrote it, at the version it completed with - and written under
// <dir>/<backend>/<storage key>, with attachments.tsv beside them naming
// each file's attachment, tenant, version, size and fingerprint. What a
// store that keeps versions holds of an attachment is the version it
// completed with, not the newest write to its key, so a copy of the bucket
// would not be a backup of the attachments; this is. deploy/backup.sh runs it
// with `--except local`, whose files it archives from the volume whole.
//
// Each file is checked on the way: its size always, and its fingerprint
// where the fingerprint is one this process can compute. An
// attachment that cannot be fetched, or does not match, fails the command:
// a backup missing an attachment is not one to find out about later.

const PAGE = 500

/** one attachment that could not be fetched or written, and why */
class FetchFailed extends Data.TaggedError('FetchFailed')<{ readonly reason: string }> {}

const failedWith = (cause: unknown) =>
  new FetchFailed({ reason: cause instanceof Error ? cause.message : String(cause) })

const options = (args: readonly string[], name: string): string[] =>
  args.flatMap((arg, at) => (arg === `--${name}` && args[at + 1] ? [args[at + 1]!] : []))

/** writes unchanged bytes, computing the fingerprints while they pass */
const written = (body: AsyncIterable<Uint8Array>, file: string, ceiling: bigint, crc64: boolean) =>
  Effect.tryPromise({
    try: async (signal) => {
      await fs.promises.mkdir(path.dirname(file), { recursive: true })
      const hash = createHash('sha256')
      const crc = crc64 ? new Crc64() : undefined
      let size = 0n
      const checked = async function* () {
        for await (const chunk of body) {
          size += BigInt(chunk.byteLength)
          if (size > ceiling) throw new Error('the object exceeds its recorded size')
          hash.update(chunk)
          crc?.update(chunk)
          yield chunk
        }
      }
      await pipeline(checked(), fs.createWriteStream(file, { flags: 'wx' }), { signal })
      return { size, sha256: hash.digest('hex'), crc64: crc?.decimal() }
    },
    catch: failedWith,
  })

const line = (row: ExportRow) =>
  [
    row.id,
    row.tenantId,
    row.backend,
    row.storageKey,
    row.storageVersion ?? '',
    row.size.toString(),
    row.integrityAlgorithm,
    row.integrityValue,
  ].join('\t')

export const run = (context: RuntimeCliContext) =>
  Effect.gen(function* () {
    const [to] = options(context.args, 'to')
    if (to === undefined) {
      return yield* Effect.fail(
        new CliRefused(
          'usage: qualy storage export --to <dir> [--except <backend>]... [--tenant <slug>]',
          2,
        ),
      )
    }
    const except = options(context.args, 'except')
    const [slug] = options(context.args, 'tenant')
    const tenant = slug === undefined ? undefined : yield* institutionAsked(slug)
    const backends = yield* StorageBackends
    const withDb = yield* withDatabase
    const manifest = path.join(to, 'attachments.tsv')
    yield* Effect.promise(() => fs.promises.mkdir(to, { recursive: true }))
    yield* Effect.promise(() =>
      fs.promises.writeFile(
        manifest,
        'id\ttenant\tbackend\tkey\tversion\tsize\talgorithm\tintegrity\n',
        { flag: 'wx' },
      ),
    )
    let after: string | undefined
    let count = 0
    let bytes = 0n
    for (;;) {
      const page = yield* withDb(
        attachmentsToExport({ tenantId: tenant?.id, except, after, limit: PAGE }),
      ).pipe(Effect.orDie)
      for (const row of page) {
        const refused = (reason: string) =>
          new CliRefused(
            `storage: attachment ${row.id} (${row.backend} ${row.storageKey}): ${reason}`,
          )
        const backend = yield* backends
          .resolve(row.backend)
          .pipe(Effect.mapError((error) => refused(error.message)))
        const file = path.join(to, row.backend, row.storageKey)
        const got = yield* Effect.gen(function* () {
          const body = yield* backend
            .read({ key: row.storageKey, revision: row.storageVersion })
            .pipe(Effect.mapError((error) => refused(error.message)))
          return yield* written(body, file, row.size, row.integrityAlgorithm === 'crc64-ecma').pipe(
            Effect.mapError((error) => refused(error.reason)),
          )
        }).pipe(Effect.scoped)
        if (got.size !== row.size) {
          return yield* Effect.fail(
            refused(`${got.size.toString()} bytes arrived, ${row.size.toString()} were checked`),
          )
        }
        if (row.integrityAlgorithm === 'sha256' && got.sha256 !== row.integrityValue) {
          return yield* Effect.fail(refused('its sha256 is not the one it completed with'))
        }
        if (row.integrityAlgorithm === 'crc64-ecma' && got.crc64 !== row.integrityValue) {
          return yield* Effect.fail(refused('its crc64 is not the one it completed with'))
        }
        yield* Effect.promise(() => fs.promises.appendFile(manifest, `${line(row)}\n`))
        count += 1
        bytes += got.size
      }
      if (page.length < PAGE) break
      after = page[page.length - 1]!.id
    }
    yield* Effect.sync(() =>
      console.log(
        `storage: exported ${String(count)} attachment(s)${tenant === undefined ? '' : ` of ${tenant.slug}`}, ${bytes.toString()} bytes, to ${to}${
          except.length === 0 ? '' : ` (not ${except.join(', ')})`
        }`,
      ),
    )
  })
