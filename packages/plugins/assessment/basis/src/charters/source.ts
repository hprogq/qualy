import type { Opened, Page, Piece } from '@qualy/plugin-documents/document'
import type { SourceLine } from '../server/structure/lines.ts'
import type { PageLine } from './shapes.ts'

// What a file came to, as pages of lines whichever kind of file it was.
//
// A file without pages has parts: the slides of a show, the sheets of a book,
// or all of a text as one. Its lines have an order and no place.

export interface SourcePage {
  readonly number: number
  readonly width: number | null
  readonly height: number | null
  readonly lines: readonly PageLine[]
}

const idOf = (page: number, line: number) => `${String(page)}-${String(line)}`

/** the lines a page of a file brought itself */
export const linesOfPage = ({ number, lines }: Page): readonly PageLine[] =>
  lines.map(({ text, place, cells, look, column }, at) => ({
    id: idOf(number, at + 1),
    text,
    place,
    ...(cells ? { cells } : {}),
    ...(look ? { look } : {}),
    ...(column === undefined ? {} : { column }),
  }))

/** a picture in a flow, and the line it stands after */
export interface Inlaid {
  readonly part: number
  readonly after: string | null
  readonly picture: string
}

/** the parts of a flow, and the pictures in it that may have words on them */
export const partsOf = (
  pieces: readonly Piece[],
): { readonly pages: readonly SourcePage[]; readonly pictures: readonly Inlaid[] } => {
  const parts = new Map<number, PageLine[]>()
  const pictures: Inlaid[] = []
  for (const { part, text, rows, picture, level, look, notes = [] } of pieces) {
    const lines = parts.get(part) ?? []
    parts.set(part, lines)
    const add = (line: Omit<PageLine, 'id' | 'place'>) =>
      lines.push({ id: idOf(part, lines.length + 1), place: null, ...line })
    if (picture !== undefined) {
      pictures.push({ part, after: lines.at(-1)?.id ?? null, picture })
    } else if (rows !== undefined) {
      for (const cells of rows) {
        // what several cells share is said once
        const said = cells.filter((cell, n) => cell !== '' && cell !== cells[n - 1])
        add({ text: said.join(' '), cells })
      }
    } else {
      for (const [at, words] of text.split('\n').entries()) {
        if (words.trim() === '') continue
        add({
          text: words.trim(),
          ...(at === 0 && level !== undefined ? { level } : {}),
          ...(look ? { look } : {}),
        })
      }
    }
    for (const note of notes) add({ text: note })
  }
  return {
    pages: [...parts].map(([number, lines]) => ({ number, width: null, height: null, lines })),
    pictures,
  }
}

/** all lines of an edition in their order, as its clauses are made of them */
export const sourceOf = (
  pages: readonly Pick<SourcePage, 'number' | 'lines'>[],
): readonly SourceLine[] =>
  pages.flatMap(({ number, lines }) => lines.map((line) => ({ ...line, page: number })))

/** why a file is no regulation anybody can read, as a code */
export const refusalOf = (
  opened: Opened,
): { state: 'locked' | 'unreadable'; reason: string | null } | null => {
  switch (opened._tag) {
    case 'locked':
      return { state: 'locked', reason: null }
    case 'unopened':
      return { state: 'unreadable', reason: `kind:${opened.kind}`.slice(0, 63) }
    case 'tooLong':
      return { state: 'unreadable', reason: 'too-long' }
    case 'broken':
      return { state: 'unreadable', reason: 'broken' }
    default:
      return null
  }
}
