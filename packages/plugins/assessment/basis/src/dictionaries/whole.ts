import { Effect } from 'effect'
import type { Opened } from '@qualy/plugin-documents/document'
import { type Documents, PAGES_AT_ONCE } from '@qualy/plugin-documents/server'
import { DictionaryImportRefused } from '../errors.ts'

/** a list longer than this is a book, and nobody's table */
const PAGES_MOST = 200

const TOO_LONG: Opened = { _tag: 'tooLong' }

/** a file from its first page to its last, however many of them come with one answer */
export const openedWhole = Effect.fn('Dictionaries.openWhole')(function* (
  documents: Documents['Service'],
  bytes: Uint8Array,
) {
  const open = (from: number) =>
    documents
      .open(bytes, { from, count: PAGES_AT_ONCE })
      .pipe(Effect.mapError(() => new DictionaryImportRefused({ reason: 'busy' })))
  const first = yield* open(1)
  if (first._tag !== 'pages' || first.total <= first.pages.length) return first
  if (first.total > PAGES_MOST) return TOO_LONG
  const pages = [...first.pages]
  for (let from = PAGES_AT_ONCE + 1; from <= first.total; from += PAGES_AT_ONCE) {
    const more = yield* open(from)
    if (more._tag !== 'pages') return more
    pages.push(...more.pages)
  }
  return { ...first, pages }
})
