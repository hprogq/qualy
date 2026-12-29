import { Effect } from 'effect'
import type { Place } from '@qualy/plugin-documents/document'
import { CharterNotFound } from '../errors.ts'
import { clausesIn, editionOf, type PageRow, pagesOf } from '../charters/db.ts'
import { picturesOf } from '../charters/drawing.ts'
import { endOf } from '../charters/tree.ts'

// Where a clause stands in the file it was read from, for whoever may look at
// more of it than the clause.

/** the file of a clause, with the clause marked in it */
export interface Original {
  readonly charter: string
  readonly fileName: string
  /** the pages it has, to be looked at one by one; none for a file that is a flow of words */
  readonly pages: readonly {
    readonly number: number
    readonly width: number | null
    readonly height: number | null
    /** what it looks like, as a file; null until it was drawn */
    readonly pictureId: string | null
    /** where the clause stands on it, in thousandths of the page */
    readonly at: Place | null
  }[]
  /** and such a file as its words, a line to each paragraph */
  readonly lines: readonly {
    readonly text: string
    readonly level?: number
    readonly cells?: readonly string[]
    /** it is of the clause */
    readonly own: boolean
  }[]
}

/** how far round its lines a clause is marked, in thousandths of the page */
const AROUND = 8

const around = (page: PageRow, own: ReadonlySet<string>): Place | null => {
  const places = page.lines.flatMap(({ id, place }) =>
    own.has(id) && place !== null ? [place] : [],
  )
  return places.length === 0
    ? null
    : [
        Math.max(0, Math.min(...places.map(([left]) => left)) - AROUND),
        Math.max(0, Math.min(...places.map(([, top]) => top)) - AROUND),
        Math.min(1000, Math.max(...places.map(([, , right]) => right)) + AROUND),
        Math.min(1000, Math.max(...places.map(([, , , bottom]) => bottom)) + AROUND),
      ]
}

export const originalOf = Effect.fnUntraced(function* (
  tenantId: string,
  editionId: string,
  clauseId: string,
) {
  const edition = yield* editionOf(tenantId, editionId)
  if (edition === null) return yield* new CharterNotFound()
  const clauses = yield* clausesIn(tenantId, editionId)
  const at = clauses.findIndex(({ id }) => id === clauseId)
  // with everything that stands under it, as it is read
  const whole = at === -1 ? [] : clauses.slice(at, endOf(clauses, at))
  // a point somebody took in stands where the passages stand it was drafted from
  const from = new Set(clauses[at]?.sources?.map(({ key }) => key))
  const own = new Set(
    [...whole, ...clauses.filter(({ key }) => from.has(key))].flatMap(({ lines }) => lines),
  )
  const pages = yield* pagesOf(tenantId, editionId)
  const pictures = yield* picturesOf(tenantId, edition.attachmentId)
  const looked = edition.paged !== false
  return {
    charter: edition.title,
    fileName: edition.fileName,
    pages: looked
      ? pages.map((page) => ({
          number: page.number,
          width: page.width,
          height: page.height,
          pictureId: pictures.get(page.number) ?? null,
          at: around(page, own),
        }))
      : [],
    lines: looked
      ? []
      : pages.flatMap((page) =>
          page.lines.map(({ id, text, level, cells }) => ({
            text,
            ...(level === undefined ? {} : { level }),
            ...(cells === undefined ? {} : { cells }),
            own: own.has(id),
          })),
        ),
  } satisfies Original
})
