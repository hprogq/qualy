import { Effect, Option, Redacted, Stream } from 'effect'
import type { Place } from '@qualy/plugin-documents/document'
import type { Documents } from '@qualy/plugin-documents/server'
import type { Secrets } from '@qualy/plugin-secrets/plugin'
import type { Storage } from '@qualy/plugin-storage/server'
import { passwordOf } from './context.ts'
import type { EditionRow } from './db.ts'

/** the bytes of an edition's file, or null where they are not to be had */
export const fileOf = Effect.fnUntraced(
  function* (storage: Storage['Service'], tenantId: string, attachmentId: string) {
    const { body } = yield* storage.read({ tenantId, attachmentId }, () => Effect.void)
    const chunks = yield* Stream.runCollect(Stream.fromAsyncIterable(body, (cause) => cause))
    return new Uint8Array(Buffer.concat(chunks))
  },
  Effect.scoped,
  Effect.catch(() => Effect.succeed(null)),
)

/** the password somebody gave for a file, for as long as it has to be opened */
export const secretOf = Effect.fnUntraced(function* (
  secrets: Secrets['Service'],
  tenantId: string,
  editionId: string,
) {
  const found = yield* secrets
    .get(passwordOf(tenantId, editionId))
    .pipe(Effect.catch(() => Effect.succeed(Option.none<Redacted.Redacted<string>>())))
  return Option.isSome(found) ? Redacted.value(found.value) : undefined
})

/**
 * One page of an edition as it looks, or a part of it: a jpeg in base64,
 * drawn anew from the file every time. Null where there is nothing to look
 * at.
 */
export const pictureOf = Effect.fn('Library.picture')(function* (
  from: {
    readonly storage: Storage['Service']
    readonly documents: Documents['Service']
    readonly secrets: Secrets['Service']
  },
  of: {
    readonly tenantId: string
    readonly edition: Pick<EditionRow, 'id' | 'attachmentId'>
    readonly page: number
    readonly side: number
    readonly within?: Place
  },
) {
  const bytes = yield* fileOf(from.storage, of.tenantId, of.edition.attachmentId)
  if (bytes === null) return null
  const password = yield* secretOf(from.secrets, of.tenantId, of.edition.id)
  const opened = yield* from.documents
    .open(bytes, {
      from: of.page,
      count: 1,
      side: of.side,
      ...(of.within ? { within: of.within } : {}),
      ...(password === undefined ? {} : { password }),
    })
    .pipe(Effect.catch(() => Effect.succeed(null)))
  return opened?._tag === 'pages' ? (opened.pages[0]?.picture ?? null) : null
})
