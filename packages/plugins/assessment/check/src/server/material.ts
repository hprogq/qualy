import { Effect, Semaphore, Stream } from 'effect'
import type { Orm } from '@qualy/plugin-database/server'
import type { Documents } from '@qualy/plugin-documents/server'
import type { Storage } from '@qualy/plugin-storage/server'
import { TaskFailed } from '@qualy/plugin-tasks/server'
import type { UnreadFound } from '../finding.ts'
import type { AskError, Asking } from './asking.ts'
import { readingsOf } from './db.ts'
import { readPage } from './pages.ts'
import { READ } from './prompts.ts'
import type { Sheet } from './sheets.ts'

// Files that were filed, as sheets with words on them.
//
// A file that brings its words is taken at its word. Whatever is only a
// picture is copied by a model that is told nothing of the claim, once for
// good. What cannot be opened or is too long is named, with how much of it
// was looked at all the same: nobody is to think that nothing was there.

/** how large a picture goes to a model: as large as it can make anything of */
const SIDE = 1_600
/** as many pages of a file are looked at, and as many of a claim */
const PAGES_OF_FILE = 10
const PAGES_OF_CLAIM = 20
/** pages of one claim read side by side */
const AT_ONCE = 3

/** a sheet and what it was opened from, for whoever has to look again */
export interface Held {
  readonly sheet: Sheet
  /** the file a part of it is cut from, and which page of that */
  readonly from: { readonly file: Uint8Array; readonly page: number } | null
  /** whether a model read it, and not the program */
  readonly readByModel: boolean
}

interface ToRead {
  readonly page: number
  readonly pages: number
  readonly width: number
  readonly height: number
  readonly picture: string
  readonly from: Held['from']
}

const bytesOf = Effect.fnUntraced(
  function* (storage: Storage['Service'], tenantId: string, attachmentId: string) {
    const { body } = yield* storage.read({ tenantId, attachmentId }, () => Effect.void)
    const chunks = yield* Stream.runCollect(
      Stream.fromAsyncIterable(body, () => new TaskFailed({ reason: 'file-broken-off' })),
    )
    return new Uint8Array(Buffer.concat(chunks))
  },
  Effect.scoped,
  Effect.catchTags({
    // taken away since it was filed: there is nothing to look at
    STORAGE_ATTACHMENT_NOT_FOUND: () => Effect.succeed(null),
    STORAGE_BACKEND_UNAVAILABLE: () => Effect.fail(new TaskFailed({ reason: 'storage' })),
  }),
)

const rowOf = (cells: readonly string[]) => cells.join(' | ')

/** how much of an opened file only a model can read */
const picturesIn = (file: Effect.Success<ReturnType<Documents['Service']['open']>>): number => {
  switch (file._tag) {
    case 'flow':
      return file.pieces.filter(({ picture }) => picture).length
    case 'pages':
      return file.pages.filter(({ wordless, picture }) => wordless !== null && picture !== null)
        .length
    default:
      return 0
  }
}

export const materialOf = Effect.fn('Check.material')(function* (input: {
  readonly tenantId: string
  readonly files: readonly { readonly attachmentId: string }[]
  /** as many pages as are to be looked at, where that is less than a claim may have */
  readonly most?: number
  readonly storage: Storage['Service']
  readonly documents: Documents['Service']
  readonly ask: Asking
  /** told how many pages a model has read of all it has to, whenever that changes */
  readonly onRead?: (read: number, of: number) => Effect.Effect<void, AskError, Orm>
}) {
  const { tenantId, files, storage, documents, ask } = input
  const known = yield* readingsOf(
    tenantId,
    files.map(({ attachmentId }) => attachmentId),
    READ.id,
  )
  // opened first, all of them: how much there is to read is known before any
  // of it is read
  const opened = yield* Effect.forEach(files, ({ attachmentId }) =>
    Effect.gen(function* () {
      const bytes = yield* bytesOf(storage, tenantId, attachmentId)
      const contents =
        bytes === null
          ? null
          : yield* documents
              .open(bytes, { side: SIDE, count: PAGES_OF_FILE })
              .pipe(Effect.mapError(() => new TaskFailed({ reason: 'documents' })))
      return { attachmentId, bytes, contents }
    }),
  )
  const held: Held[] = []
  const unread: UnreadFound[] = []
  let left = input.most ?? PAGES_OF_CLAIM

  const all = Math.min(
    left,
    opened.reduce((sum, { contents }) => sum + (contents === null ? 0 : picturesIn(contents)), 0),
  )
  let done = 0
  let told = ''
  const inTurn = yield* Semaphore.make(1)
  // one after another, and each says what is so when it is its turn
  const tell = inTurn.withPermit(
    Effect.suspend(() => {
      const now = `${done}/${all}`
      if (now === told || input.onRead === undefined) return Effect.void
      told = now
      return input.onRead(done, all)
    }),
  )

  /** the pictures of one file read, those that were not before, and laid down in order */
  const take = Effect.fnUntraced(function* (
    attachmentId: string,
    file: number,
    pages: readonly ToRead[],
  ) {
    const now = pages.slice(0, left)
    left -= now.length
    const read = yield* Effect.forEach(
      now,
      (page) =>
        Effect.gen(function* () {
          const before = known.get(`${attachmentId} ${page.page}`)
          if (before === undefined) yield* tell
          const reading =
            before ??
            (yield* readPage(ask, { tenantId, attachmentId }, { ...page, number: page.page }).pipe(
              Effect.catchTag('Unanswerable', () => Effect.succeed(null)),
            ))
          done += 1
          if (before === undefined) yield* tell
          return { page, reading }
        }),
      { concurrency: AT_ONCE },
    )
    for (const { page, reading } of read) {
      held.push({
        from: page.from,
        readByModel: true,
        sheet: {
          attachmentId,
          file,
          page: page.page,
          pages: page.pages,
          clear: reading?.clear ?? 'none',
          lines: reading?.lines ?? [],
          marks: reading?.marks ?? [],
          picture: page.picture,
        },
      })
    }
    return {
      taken: now.length,
      seen: read.filter(({ reading }) => reading !== null && reading.clear !== 'none').length,
    }
  })

  for (const [n, { attachmentId, bytes, contents }] of opened.entries()) {
    const file = n + 1
    const missed = (why: UnreadFound['why'], pages = 0) => unread.push({ attachmentId, why, pages })
    if (bytes === null || contents === null) {
      missed('broken')
      continue
    }
    switch (contents._tag) {
      case 'locked':
        missed('locked')
        break
      case 'unopened':
        missed('kind')
        break
      case 'tooLong':
        missed('too-long')
        break
      case 'broken':
        missed('broken')
        break
      case 'flow': {
        const lines = contents.pieces.flatMap(({ text, rows, notes }) => [
          ...(rows ? rows.map(rowOf) : text.split('\n')),
          ...(notes ?? []),
        ])
        const pictures = contents.pieces.flatMap(({ picture }) => (picture ? [picture] : []))
        const words = lines.map((text) => text.trim()).filter(Boolean)
        const pages = pictures.length + (words.length > 0 ? 1 : 0)
        if (words.length > 0) {
          held.push({
            from: null,
            readByModel: false,
            sheet: {
              attachmentId,
              file,
              page: 1,
              pages,
              clear: 'all',
              lines: words.map((text) => ({ text, place: null })),
              marks: [],
              picture: null,
            },
          })
        }
        // what stands in it as a picture is counted on after its words
        const { taken } = yield* take(
          attachmentId,
          file,
          pictures.map((picture, at) => ({
            page: at + 1 + (words.length > 0 ? 1 : 0),
            pages,
            width: 1,
            height: 1,
            picture,
            from: { file: new Uint8Array(Buffer.from(picture, 'base64')), page: 1 },
          })),
        )
        if (taken < pictures.length) missed('too-long', pages - pictures.length + taken)
        else if (pages === 0) missed('unreadable')
        break
      }
      case 'pages': {
        const { total, pages } = contents
        const wordless: ToRead[] = []
        for (const page of pages) {
          const from = { file: bytes, page: page.number }
          if (page.wordless === null) {
            held.push({
              from,
              readByModel: false,
              sheet: {
                attachmentId,
                file,
                page: page.number,
                pages: total,
                clear: 'all',
                lines: page.lines.map(({ text, place, cells }) => ({
                  text: cells ? rowOf(cells) : text,
                  place,
                })),
                marks: [],
                picture: page.picture,
              },
            })
          } else if (page.picture !== null) {
            wordless.push({
              page: page.number,
              pages: total,
              width: page.width,
              height: page.height,
              picture: page.picture,
              from,
            })
          }
        }
        const { taken, seen } = yield* take(attachmentId, file, wordless)
        const looked = pages.length - wordless.length + taken
        if (looked < total) missed('too-long', looked)
        else if (pages.length === wordless.length && seen === 0) missed('unreadable')
        break
      }
    }
  }
  yield* tell
  // words first and pictures after would put a file out of its order
  held.sort((a, b) => a.sheet.file - b.sheet.file || a.sheet.page - b.sheet.page)
  return { held, unread }
})
