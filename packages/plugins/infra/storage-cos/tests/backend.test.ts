import COS from 'cos-nodejs-sdk-v5'
import { PassThrough } from 'node:stream'
import { Effect, Exit, Redacted } from 'effect'
import { createLocalJWKSet, exportJWK, generateKeyPair } from 'jose'
import { afterEach, describe, expect, it } from 'vitest'
import { cosBackend, type CosSettings } from '../src/server/backend.ts'
import { verifyGrant } from '../src/edgeone/protocol.ts'

// The adapter between this repository and the store's sdk, with the sdk
// answering instead of a bucket.
//
// The three integration suites next door need real credentials and are
// skipped everywhere without them, which left everything this file does -
// reading a head response, deciding what a missing object is, spelling a
// download so a browser saves it rather than runs it - with no exercised
// coverage at all. None of it needs a bucket: what it needs is an answer,
// and the sdk's prototype is where the answers come from.
//
// Deliberately not a second opinion on the signature: that is policy.test's
// job and it checks the document itself, unmockable. What is here is the
// reading and the refusing.

const settings: CosSettings = {
  region: 'ap-beijing',
  bucket: 'qualy-test-1301296774',
  secretId: Redacted.make('secret-id'),
  secretKey: Redacted.make('secret-key'),
}

type Prototype = Record<string, unknown>
const prototype = COS.prototype as unknown as Prototype
const original = new Map<string, unknown>()

/** the sdk's answer for one call, put back after every case */
const answers = (name: string, answer: (...args: never[]) => unknown) => {
  if (!original.has(name)) original.set(name, prototype[name])
  prototype[name] = answer
}

afterEach(() => {
  for (const [name, value] of original) prototype[name] = value
  original.clear()
})

/** what the sdk raises for a status, in the shape the adapter reads */
const refusal = (statusCode: number) => Object.assign(new Error('cos said no'), { statusCode })

describe('what the store is asked, and what comes back', () => {
  // A crc64 is a 64-bit integer and the fingerprint of somebody's file. Read
  // through a javascript number it rounds, silently, and two different files
  // would then agree about what they are - so it stays a string the whole
  // way. This value is past Number.MAX_SAFE_INTEGER on purpose.
  it('keeps the checksum as the digits the store wrote', async () => {
    answers('headObject', async () => ({
      headers: { 'content-length': '1048577', 'x-cos-hash-crc64ecma': '18446744073709551615' },
      ETag: '"deadbeef"',
    }))
    const stat = await Effect.runPromise(cosBackend(settings).stat('attachments/t/a'))
    expect(stat).toEqual({
      size: 1_048_577n,
      integrityAlgorithm: 'crc64-ecma',
      integrityValue: '18446744073709551615',
      etag: '"deadbeef"',
    })
    // and the digits survived: through a number this would come back as
    // 18446744073709552000
    expect(stat!.integrityValue).toBe('18446744073709551615')
  })

  // What the server writes itself is as private as what a browser uploads, and
  // as final: the same header that a browser's credential insists on.
  it('writes what the server made under its key, and never over anything', async () => {
    let asked: Record<string, unknown> = {}
    answers('putObject', async (options: never) => {
      asked = options
      return {}
    })
    await Effect.runPromise(
      cosBackend(settings).write({
        reservationId: 'r',
        key: 'attachments/t/a',
        mime: 'image/jpeg',
        bytes: new Uint8Array([1, 2, 3]),
      }),
    )
    expect(asked).toMatchObject({
      Bucket: settings.bucket,
      Region: settings.region,
      Key: 'attachments/t/a',
      ContentLength: 3,
      ContentType: 'image/jpeg',
      // both, or the account the server writes with is refused
      Headers: { 'x-cos-forbid-overwrite': 'true', 'x-cos-acl': 'private' },
    })
    expect(Buffer.from(asked['Body'] as Uint8Array)).toEqual(Buffer.from([1, 2, 3]))

    answers('putObject', async () => {
      throw refusal(409)
    })
    const refused = await Effect.runPromiseExit(
      cosBackend(settings).write({
        reservationId: 'r',
        key: 'attachments/t/a',
        mime: 'image/jpeg',
        bytes: new Uint8Array([1]),
      }),
    )
    expect(Exit.isFailure(refused)).toBe(true)
  })

  // An object that is not there is an answer, not a fault: a sweeper that
  // may run twice and a claim whose upload never landed both ask this.
  it('reads a missing object as nothing, and every other refusal as a fault', async () => {
    answers('headObject', async () => {
      throw refusal(404)
    })
    expect(await Effect.runPromise(cosBackend(settings).stat('attachments/t/gone'))).toBeNull()

    answers('headObject', async () => {
      throw refusal(403)
    })
    const denied = await Effect.runPromiseExit(cosBackend(settings).stat('attachments/t/a'))
    expect(Exit.isFailure(denied)).toBe(true)
  })

  // The size and the fingerprint are the whole reason this call exists - the
  // uploader's word is not trusted for either - so a head that carries
  // neither must not come back as a fact about the file.
  it('refuses a head response that says nothing about the bytes', async () => {
    answers('headObject', async () => ({ headers: { 'content-length': '12' } }))
    const missing = await Effect.runPromiseExit(cosBackend(settings).stat('attachments/t/a'))
    expect(Exit.isFailure(missing)).toBe(true)
  })

  // §18: an html or svg attachment rendered inline would be somebody else's
  // script running on a url this deployment vouched for, so the browser is
  // told to save it. A filename carrying a quote or a newline would end the
  // header field and start one of its own.
  it('spells a download so the browser saves it, whatever the file is called', async () => {
    let asked: Record<string, unknown> = {}
    answers('getObjectUrl', (options: never, done: never) => {
      asked = options
      ;(done as unknown as (error: null, data: { Url: string }) => void)(null, {
        Url: 'https://bucket.example/signed',
      })
    })
    const opened = await Effect.runPromise(
      cosBackend(settings).open(
        { key: 'attachments/t/a' },
        {
          filename: 'a "report"\r\nX-Evil: 1.svg',
          mime: 'image/svg+xml',
        },
      ),
    )
    // a redirect rather than bytes through this process, and one that expires
    expect(opened.kind).toBe('redirect')
    if (opened.kind !== 'redirect') throw new Error('not a redirect')
    expect(opened.url).toBe('https://bucket.example/signed')
    expect(opened.expiresInSeconds).toBeGreaterThan(0)
    expect(opened.expiresInSeconds).toBeLessThanOrEqual(300)

    const query = asked['Query'] as Record<string, string>
    expect(asked['Sign']).toBe(true)
    // saved, not rendered
    expect(query['response-content-disposition']).toMatch(/^attachment; filename="/)
    // and the name cannot end the field: no quote, no carriage return, no
    // newline survives into the header
    expect(query['response-content-disposition']).not.toMatch(/[\r\n]/)
    expect(query['response-content-disposition']).toBe(
      'attachment; filename="a reportX-Evil: 1.svg"',
    )
    expect(query['response-content-type']).toBe('image/svg+xml')
  })

  // A sweeper may run twice over the same key, and the store answers the
  // second run with success rather than a fault. Whatever this adapter adds,
  // it must not turn that into one.
  it('lets a delete of what is already gone succeed', async () => {
    let deleted: string | undefined
    answers('deleteObject', async (options: never) => {
      deleted = (options as unknown as { Key: string }).Key
      return {}
    })
    await Effect.runPromise(cosBackend(settings).delete('attachments/t/gone'))
    expect(deleted).toBe('attachments/t/gone')
  })

  // The key is the caller's; the bucket and the region are this deployment's
  // and are never read off anything that arrived in a request.
  it('names the bucket and the region from its own settings', async () => {
    let asked: Record<string, unknown> = {}
    answers('headObject', async (options: never) => {
      asked = options
      return { headers: { 'content-length': '1', 'x-cos-hash-crc64ecma': '2' } }
    })
    await Effect.runPromise(cosBackend(settings).stat('attachments/t/a'))
    expect(asked).toEqual({
      Bucket: 'qualy-test-1301296774',
      Region: 'ap-beijing',
      Key: 'attachments/t/a',
    })
  })
})

// In a bucket that keeps versions a second write to a key, made while the
// upload credential is still good, becomes the newest version - the header
// that forbids it is ignored there. What protects an attachment is that the
// version its checks were made against is the one every read names.
describe('a bucket that keeps a version of every write', () => {
  it('reports the version a head answered about, and none for what came before versions', async () => {
    answers('headObject', async () => ({
      headers: {
        'content-length': '3',
        'x-cos-hash-crc64ecma': '42',
        'x-cos-version-id': 'MTg0NDUxNTc2NjcxNDQ3NzE5MjY',
      },
    }))
    const stat = await Effect.runPromise(cosBackend(settings, 'versioned').stat('attachments/t/a'))
    expect(stat?.revision).toBe('MTg0NDUxNTc2NjcxNDQ3NzE5MjY')

    // an object from before the bucket kept versions is called "null"
    answers('headObject', async () => ({
      headers: {
        'content-length': '3',
        'x-cos-hash-crc64ecma': '42',
        'x-cos-version-id': 'null',
      },
    }))
    const older = await Effect.runPromise(cosBackend(settings, 'versioned').stat('attachments/t/a'))
    expect(older?.revision).toBeUndefined()
  })

  // An attachment that recorded no version completed before the bucket kept
  // them; in a bucket that keeps them now, that object is the version cos
  // calls "null". Read without a version it would be whatever was written to
  // the key since - so it is read by that name, and only a bucket that never
  // kept versions reads without one.
  it('signs the version into a read, and the one from before versioning by its name', async () => {
    let asked: Record<string, unknown> = {}
    answers('getObjectUrl', (options: never, done: never) => {
      asked = options
      ;(done as unknown as (error: null, data: { Url: string }) => void)(null, {
        Url: 'https://bucket.example/signed',
      })
    })
    await Effect.runPromise(
      cosBackend(settings, 'versioned').open(
        { key: 'attachments/t/a', revision: 'v1' },
        { filename: 'a.pdf', mime: 'application/pdf' },
      ),
    )
    // in the query the signature covers, so the link cannot be pointed at
    // another version by editing it
    expect((asked['Query'] as Record<string, string>)['versionId']).toBe('v1')

    await Effect.runPromise(
      cosBackend(settings, 'versioned').open(
        { key: 'attachments/t/a', revision: null },
        { filename: 'a.pdf', mime: 'application/pdf' },
      ),
    )
    expect((asked['Query'] as Record<string, string>)['versionId']).toBe('null')

    await Effect.runPromise(
      cosBackend(settings, 'single').open(
        { key: 'attachments/t/a', revision: null },
        { filename: 'a.pdf', mime: 'application/pdf' },
      ),
    )
    expect((asked['Query'] as Record<string, string>)['versionId']).toBeUndefined()
  })

  it('deletes every version and marker under exactly the key, page after page', async () => {
    const pages = [
      {
        Versions: [
          { Key: 'attachments/t/a', VersionId: 'v2', LastModified: '2026-09-28T00:00:00Z' },
          { Key: 'attachments/t/a', VersionId: 'v1', LastModified: '2026-09-27T00:00:00Z' },
          // a longer key the prefix also matches: not this object
          { Key: 'attachments/t/ab', VersionId: 'x1', LastModified: '2026-09-27T00:00:00Z' },
        ],
        DeleteMarkers: [],
        IsTruncated: 'true',
        NextKeyMarker: 'attachments/t/ab',
        NextVersionIdMarker: 'x1',
      },
      {
        Versions: [
          { Key: 'attachments/t/a', VersionId: 'null', LastModified: '2026-09-01T00:00:00Z' },
        ],
        DeleteMarkers: [
          { Key: 'attachments/t/a', VersionId: 'm1', LastModified: '2026-09-28T01:00:00Z' },
        ],
        IsTruncated: 'false',
      },
    ]
    const listed: Record<string, unknown>[] = []
    answers('listObjectVersions', async (options: never) => {
      listed.push(options)
      return pages[listed.length - 1]
    })
    const deleted: { Key: string; VersionId?: string }[] = []
    answers('deleteObject', async (options: never) => {
      deleted.push(options)
      return {}
    })
    await Effect.runPromise(cosBackend(settings, 'versioned').delete('attachments/t/a'))
    // the second page was asked for from where the first ended
    expect(listed[1]).toMatchObject({ KeyMarker: 'attachments/t/ab', VersionIdMarker: 'x1' })
    expect(deleted.map((one) => `${one.Key}@${one.VersionId}`)).toEqual([
      'attachments/t/a@v2',
      'attachments/t/a@v1',
      'attachments/t/a@null',
      'attachments/t/a@m1',
    ])
  })

  it('deletes plainly in a bucket that never kept versions', async () => {
    let asked: Record<string, unknown> = {}
    let listed = false
    answers('listObjectVersions', async () => {
      listed = true
      return { Versions: [], DeleteMarkers: [], IsTruncated: 'false' }
    })
    answers('deleteObject', async (options: never) => {
      asked = options
      return {}
    })
    const backend = cosBackend(settings, 'single')
    expect(backend.revisions).toBeUndefined()
    await Effect.runPromise(backend.delete('attachments/t/a'))
    expect(listed).toBe(false)
    expect(asked['VersionId']).toBeUndefined()
  })
})

// A deployment that delivers through EdgeOne: every read is a credential for
// the file host, never a url to the bucket, and it grants exactly the object,
// version, name and type the attachment has.
describe('a deployment that delivers through EdgeOne', () => {
  it('offers a separately signed thumbnail only when enabled for a supported raster type', async () => {
    const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true })
    const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'preview' }] })
    answers('getObjectUrl', () => {
      throw new Error('must not issue a direct URL')
    })
    const delivery = {
      kind: 'edgeone' as const,
      origin: 'https://files.qualy.example.cn',
      issuer: 'https://qualy.example.cn',
      signing: { key: privateKey, kid: 'preview' },
    }
    const key =
      'attachments/0190a7a0-0000-7000-8000-000000000001/0190a7a0-0000-7000-8000-000000000002'
    for (const [thumbnails, mime, hasThumbnail] of [
      [true, 'image/png', true],
      [true, 'image/jpeg', true],
      [true, 'image/webp', true],
      [false, 'image/png', false],
      [true, 'application/pdf', false],
      [true, 'image/gif', false],
    ] as const) {
      const target = await Effect.runPromise(
        cosBackend({ ...settings, delivery: { ...delivery, thumbnails } }, 'versioned').open(
          { key, revision: 'null' },
          { filename: 'image.png', mime, size: 1000n },
        ),
      )
      if (target.kind !== 'redirect') throw new Error('not a redirect')
      const verify = (url: string) =>
        verifyGrant(url.slice(`${delivery.origin}/v1/`.length), {
          keys,
          issuer: delivery.issuer,
          audience: delivery.origin,
          now: Math.floor(Date.now() / 1000),
        })
      const original = await verify(target.url)
      expect(original).toEqual({
        ok: true,
        grant: { key, revision: 'null', filename: 'image.png', mime },
      })
      expect(target.thumbnail !== undefined).toBe(hasThumbnail)
      if (target.thumbnail !== undefined) {
        expect(target.thumbnail.expiresInSeconds).toBe(60)
        expect(await verify(target.thumbnail.url)).toEqual({
          ok: true,
          grant: {
            key,
            revision: 'null',
            filename: 'image.png',
            mime,
            preset: 'thumbnail-v1',
            bytes: 1000,
          },
        })
      }
    }
  })

  it('signs a credential for the file host and never a url to the bucket', async () => {
    const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true })
    const published = { ...(await exportJWK(publicKey)), kid: 'download-test', alg: 'ES256' }
    let bucketAsked = false
    answers('getObjectUrl', () => {
      bucketAsked = true
    })
    const edgeone: CosSettings = {
      ...settings,
      delivery: {
        kind: 'edgeone',
        origin: 'https://files.qualy.example.cn',
        issuer: 'https://qualy.example.cn',
        signing: { key: privateKey, kid: 'download-test' },
      },
    }
    const key =
      'attachments/0190a7a0-0000-7000-8000-000000000001/0190a7a0-0000-7000-8000-000000000002'
    const opened = await Effect.runPromise(
      cosBackend(edgeone, 'versioned').open(
        { key, revision: null },
        { filename: 'a\r\nb.pdf', mime: 'application/pdf' },
      ),
    )
    if (opened.kind !== 'redirect') throw new Error('not a redirect')
    expect(bucketAsked).toBe(false)
    expect(opened.url).not.toContain('myqcloud.com')
    expect(opened.url.startsWith('https://files.qualy.example.cn/v1/')).toBe(true)
    expect(opened.expiresInSeconds).toBe(60)

    const token = opened.url.slice('https://files.qualy.example.cn/v1/'.length)
    const verified = await verifyGrant(token, {
      keys: createLocalJWKSet({ keys: [published] }),
      issuer: 'https://qualy.example.cn',
      audience: 'https://files.qualy.example.cn',
      now: Math.floor(Date.now() / 1000),
    })
    expect(verified).toEqual({
      ok: true,
      grant: { key, revision: 'null', filename: 'a__b.pdf', mime: 'application/pdf' },
    })
  })
})

describe('server reads independently of public delivery', () => {
  it('uses the recorded revision and never asks for a public URL', async () => {
    const requested: COS.GetObjectParams[] = []
    answers('getObjectUrl', () => {
      throw new Error('server read must not sign a URL')
    })
    answers(
      'getObjectStream',
      (params: COS.GetObjectParams, done: (error: unknown, data: unknown) => void) => {
        requested.push(params)
        const body = new PassThrough()
        queueMicrotask(() => {
          body.end('bytes')
          done(null, { statusCode: 200, headers: {} })
        })
        return body
      },
    )
    const { privateKey } = await generateKeyPair('ES256')
    const configured = {
      ...settings,
      delivery: {
        kind: 'edgeone' as const,
        origin: 'https://files.example',
        issuer: 'https://app.example',
        signing: { key: privateKey, kid: 'test' },
      },
    }
    for (const [mode, revision, expected] of [
      ['versioned', undefined, 'null'],
      ['versioned', null, 'null'],
      ['versioned', 'v1', 'v1'],
      ['single', null, undefined],
    ] as const) {
      const got = await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const body = yield* cosBackend(configured, mode).read({
              key: 'attachments/t/a',
              revision,
            })
            return yield* Effect.promise(() =>
              (async () => {
                const chunks: Uint8Array[] = []
                for await (const chunk of body) chunks.push(chunk)
                return chunks
              })(),
            )
          }),
        ),
      )
      expect(Buffer.concat(got).toString()).toBe('bytes')
      expect(requested.at(-1)?.VersionId).toBe(expected)
      expect(requested.at(-1)?.Headers).toEqual({ 'Accept-Encoding': 'identity' })
    }
  })
})
