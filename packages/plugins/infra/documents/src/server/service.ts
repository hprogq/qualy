import { Context, Effect, Layer, Schema, Semaphore } from 'effect'
import { Sandbox, type SandboxError } from '@qualy/plugin-sandbox/service'
import type { Json } from '@qualy/sandbox/module'
import { FILE_BYTES, Opened, PAGES_AT_ONCE, type Wanted } from '../document.ts'

// Files as pages and words, for whoever has to work with what is in them.
//
// Nothing here knows what a file is for or whose it is, and none of it is
// opened in this process: a file is somebody else's program for the library
// that reads it. What comes back is an answer about this file, whichever way
// it went. What is left as a failure is the sandbox not being there, which
// says nothing about the file and may be over in a minute.

export const PLUGIN = '@qualy/plugin-documents'

export class Documents extends Context.Service<
  Documents,
  {
    readonly open: (
      file: Uint8Array,
      wanted?: Wanted,
    ) => Effect.Effect<Opened, Exclude<SandboxError, { _tag: 'SandboxOverrun' | 'SandboxBroke' }>>
  }
>()('@qualy/plugin-documents/Documents') {}

const MEGABYTE = 1024 * 1024
/**
 * Megabytes of files on their way at once. Each is held here some four times
 * over while it is written for the socket, and this process has other things
 * to do with its memory than that.
 */
const AT_ONCE = Math.ceil((1.5 * FILE_BYTES) / MEGABYTE)

const decode = Schema.decodeUnknownEffect(Opened)
const BROKEN: Opened = { _tag: 'broken' }

export const documentsLayer: Layer.Layer<Documents, never, Sandbox> = Layer.effect(
  Documents,
  Effect.gen(function* () {
    const sandbox = yield* Sandbox
    const room = yield* Semaphore.make(AT_ONCE)
    return Documents.of({
      open: Effect.fn('Documents.open')(function* (file, wanted = {}) {
        if (file.byteLength > FILE_BYTES) return { _tag: 'tooLong' as const }
        const megabytes = Math.max(1, Math.ceil(file.byteLength / MEGABYTE))
        const asked = Effect.suspend(() =>
          sandbox.use(PLUGIN, {
            file: Buffer.from(file.buffer, file.byteOffset, file.byteLength).toString('base64'),
            ...wanted,
            // an answer has to fit a message, pictures and all
            count: Math.min(wanted.count ?? PAGES_AT_ONCE, PAGES_AT_ONCE),
          } as Json),
        )
        return yield* Semaphore.withPermits(
          room,
          megabytes,
        )(asked).pipe(
          Effect.flatMap((answer) => Effect.orDie(decode(answer))),
          // it took the process that opened it with it, or would not end
          Effect.catchTags({
            SandboxOverrun: () => Effect.succeed(BROKEN),
            SandboxBroke: () => Effect.succeed(BROKEN),
          }),
        )
      }),
    })
  }),
)
