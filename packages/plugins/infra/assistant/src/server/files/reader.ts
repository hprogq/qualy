import { Effect, Stream } from 'effect'
import { FILE_BYTES, PAGES_AT_ONCE, type Opened } from '@qualy/plugin-documents/document'
import { Documents } from '@qualy/plugin-documents/server'
import { Storage } from '@qualy/plugin-storage/server'
import type { Principal } from '@qualy/rbac-contract'
import {
  foundIn,
  leafOfPage,
  partsOf,
  partsOfText,
  unreadOf,
  type Described,
  type Leaf,
  type Parts,
  type Unread,
} from './book.ts'

// The files of a conversation, opened as far as somebody wants to read.
//
// Nothing of what is in them is written down: the file itself is kept, and
// what it says is read out of it each time. A long one is opened a few pages
// at a time, and what was opened last stays here for the question after.
//
// Whose it is is asked every time, also of one that is still open here: a
// file its owner took away is gone with the next question.

/** the files that are words and nothing else, by their names */
const TEXT = /\.(txt|md|markdown|csv|tsv|json|log)$/iu
/** what is kept open here altogether, with what was read in it */
const OPEN_BYTES = 64 * 1024 * 1024
/** a longer one is read where somebody points, and not searched from end to end */
const SEARCHED = 400
/** the longer side of a page to look at, in pixels: small print can be read at it */
export const SIDE = 1_600

interface Book {
  readonly bytes: Uint8Array
  /** of a flow or a text: all of it */
  readonly parts: Parts | undefined
  /** of a file with pages: how many, and the ones that were opened */
  readonly total: number
  readonly pages: Map<number, Leaf>
  weight: number
}
/** what is there of a page to look at */
export interface Picture {
  readonly mediaType: 'image/jpeg'
  readonly data: Uint8Array
}

const decoded = (bytes: Uint8Array): string | undefined => {
  for (const code of ['utf-8', 'gb18030']) {
    try {
      const text = new TextDecoder(code, { fatal: true }).decode(bytes)
      if (!text.includes('\0')) return text
    } catch {
      // written in another one
    }
  }
  return undefined
}
const jpeg = (base64: string): Picture => ({
  mediaType: 'image/jpeg',
  data: new Uint8Array(Buffer.from(base64, 'base64')),
})

export const makeReader = Effect.fn('Assistant.makeReader')(function* () {
  const storage = yield* Storage
  const documents = yield* Documents
  /** the one used last stands last */
  const open = new Map<string, Book>()
  const keep = (id: string, book: Book) => {
    open.delete(id)
    open.set(id, book)
    let all = [...open.values()].reduce((sum, { weight }) => sum + weight, 0)
    for (const [old, { weight }] of open) {
      if (all <= OPEN_BYTES || old === id) break
      open.delete(old)
      all -= weight
    }
  }
  const fail = (why: Unread) => Effect.fail(why)
  /** the sandbox is not there, or has too much to do: nothing about the file */
  const opened = (bytes: Uint8Array, wanted: Parameters<typeof documents.open>[1]) =>
    documents.open(bytes, wanted).pipe(Effect.mapError((): Unread => 'busy'))

  /** their own file, and only as long as it is there */
  const own = Effect.fnUntraced(function* (as: Principal, attachmentId: string) {
    const meta = yield* storage
      .metadata({ tenantId: as.tenantId, attachmentId })
      .pipe(Effect.mapError((): Unread => 'gone'))
    if (meta.ownerUserId !== as.userId) return yield* fail('gone')
    return meta
  })

  const bookOf = Effect.fn('Assistant.openFile')(function* (as: Principal, attachmentId: string) {
    const meta = yield* own(as, attachmentId)
    const had = open.get(attachmentId)
    if (had) {
      keep(attachmentId, had)
      return had
    }
    if (meta.size > BigInt(FILE_BYTES)) return yield* fail('too-long')
    const bytes = yield* Effect.scoped(
      Effect.gen(function* () {
        const { body } = yield* storage.read(
          { tenantId: as.tenantId, attachmentId },
          () => Effect.void,
        )
        return Buffer.concat(
          yield* Stream.runCollect(Stream.fromAsyncIterable(body, (): Unread => 'busy')),
        )
      }),
    ).pipe(
      Effect.mapError((error): Unread =>
        typeof error === 'string'
          ? error
          : error._tag === 'STORAGE_ATTACHMENT_NOT_FOUND'
            ? 'gone'
            : 'busy',
      ),
    )
    const weigh = (parts: Parts | undefined) =>
      bytes.byteLength +
      (parts
        ? parts.leaves.reduce((sum, { text }) => sum + text.length * 2, 0) +
          [...parts.pictures.values()].flat().reduce((sum, one) => sum + one.length, 0)
        : 0)
    const whole = (parts: Parts): Book => ({
      bytes,
      parts,
      total: parts.leaves.length,
      pages: new Map(),
      weight: weigh(parts),
    })
    let book: Book
    if (TEXT.test(meta.filename)) {
      const text = decoded(bytes)
      if (text === undefined) return yield* fail('broken')
      if (!text.trim()) return yield* fail('empty')
      book = whole(partsOfText(text))
    } else {
      const first: Opened = yield* opened(bytes, { from: 1, count: PAGES_AT_ONCE })
      const unread = unreadOf(first)
      if (unread) return yield* fail(unread)
      if (first._tag === 'flow') {
        const parts = partsOf(first.pieces)
        if (parts.leaves.length === 0) return yield* fail('empty')
        book = whole(parts)
      } else if (first._tag === 'pages') {
        const pages = new Map(first.pages.map((page) => [page.number, leafOfPage(page)]))
        book = { bytes, parts: undefined, total: first.total, pages, weight: weigh(undefined) }
      } else return yield* fail('broken')
    }
    keep(attachmentId, book)
    return book
  })

  /** some of its leaves, in their order; those past the end are not there */
  const leavesOf = Effect.fnUntraced(function* (book: Book, from: number, count: number) {
    if (book.parts) return book.parts.leaves.slice(from - 1, from - 1 + count)
    const last = Math.min(book.total, from + count - 1)
    for (let at = from; at <= last; at++) {
      if (book.pages.has(at)) continue
      const more: Opened = yield* opened(book.bytes, {
        from: at,
        count: Math.min(PAGES_AT_ONCE, last - at + 1),
      })
      if (more._tag !== 'pages') return yield* fail('broken')
      for (const page of more.pages) {
        const leaf = leafOfPage(page)
        book.pages.set(page.number, leaf)
        book.weight += leaf.text.length * 2
      }
      // one it does not bring is not asked for again
      if (!book.pages.has(at)) book.pages.set(at, { at, text: '', toLookAt: true })
    }
    return Array.from({ length: Math.max(0, last - from + 1) }, (_, index) =>
      book.pages.get(from + index)!,
    )
  })

  return {
    /** what it is and how long, and what it begins with */
    describe: Effect.fn('Assistant.describeFile')(function* (as: Principal, attachmentId: string) {
      const book = yield* bookOf(as, attachmentId)
      const leaves = yield* leavesOf(book, 1, Math.min(book.total, PAGES_AT_ONCE))
      return {
        unit: book.parts ? 'part' : 'page',
        total: book.total,
        picture: leaves.every(({ text, toLookAt }) => toLookAt && !text.trim()),
        outline: book.parts?.outline ?? [],
        leaves,
      } satisfies Described & { readonly leaves: readonly Leaf[] }
    }),
    read: Effect.fn('Assistant.readFile')(function* (
      as: Principal,
      attachmentId: string,
      { from, count }: { readonly from: number; readonly count: number },
    ) {
      const book = yield* bookOf(as, attachmentId)
      return {
        unit: book.parts ? ('part' as const) : ('page' as const),
        total: book.total,
        leaves: yield* leavesOf(book, from, count),
      }
    }),
    search: Effect.fn('Assistant.searchFile')(function* (
      as: Principal,
      attachmentId: string,
      wordings: readonly string[],
      most: number,
    ) {
      const book = yield* bookOf(as, attachmentId)
      const searched = Math.min(book.total, SEARCHED)
      const leaves = yield* leavesOf(book, 1, searched)
      return {
        unit: book.parts ? ('part' as const) : ('page' as const),
        total: book.total,
        searched,
        ...foundIn(leaves, wordings, most),
        /** the ones whose words are in no search: they have to be looked at */
        unread: leaves.filter(({ text, toLookAt }) => toLookAt && !text.trim()).map(({ at }) => at),
      }
    }),
    /** a page to look at, or the pictures that stand in a part */
    look: Effect.fn('Assistant.lookAtFile')(function* (
      as: Principal,
      attachmentId: string,
      at: number,
    ) {
      const book = yield* bookOf(as, attachmentId)
      if (at < 1 || at > book.total) return []
      if (book.parts) return (book.parts.pictures.get(at) ?? []).map(jpeg)
      const drawn: Opened = yield* opened(book.bytes, { from: at, count: 1, side: SIDE })
      const picture = drawn._tag === 'pages' ? drawn.pages[0]?.picture : undefined
      return picture ? [jpeg(picture)] : []
    }),
    /** let go of here as well, when it is taken away */
    forget: (ids: readonly string[]) =>
      Effect.sync(() => {
        for (const id of ids) open.delete(id)
      }),
  }
})
export type Reader = Effect.Success<ReturnType<typeof makeReader>>
