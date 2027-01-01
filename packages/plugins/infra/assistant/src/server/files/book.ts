import type { Opened, Page, Piece } from '@qualy/plugin-documents/document'

// A file as something to read in: pages where it has them, and otherwise
// parts of about a page each, cut where the file itself has a seam.

/** what of a file is told at once, and where the rest is to be found */
export interface Described {
  /** how its parts are called: a page is a fact, a part is only a stretch of it */
  readonly unit: 'page' | 'part'
  readonly total: number
  /** it is a picture, or begins as one: there is nothing to read in it, only to look at */
  readonly picture: boolean
  /** its headings, where the file says which they are */
  readonly outline: readonly { readonly at: number; readonly title: string }[]
}

/** one page or part, as far as there are words on it */
export interface Leaf {
  readonly at: number
  readonly text: string
  /** there is more on it than its words say: a scan, or a picture */
  readonly toLookAt: boolean
}

/** about what a page holds; parts are cut at it */
const PART_BYTES = 6_000
const HEADINGS = 60
const TITLE = 80

const cells = (row: readonly string[]) =>
  row.map((cell) => cell.replace(/\s+/gu, ' ').trim()).join(' | ')

export const leafOfPage = ({ number, lines, wordless, figures }: Page): Leaf => ({
  at: number,
  // what the file has for words there is none of what stands on the page
  text:
    wordless === null
      ? lines.map(({ text, cells: row }) => (row ? cells(row) : text)).join('\n')
      : '',
  toLookAt: wordless !== null || figures.length > 0,
})

const wordsOf = ({ text, rows, level, notes, picture }: Piece): string =>
  [
    rows
      ? rows.map(cells).join('\n')
      : level !== undefined
        ? `${'#'.repeat(Math.min(level, 6))} ${text}`
        : text,
    ...(picture === undefined ? [] : ['[picture]']),
    ...(notes ?? []).map((note) => `(${note})`),
  ]
    .filter((line) => line.trim() !== '')
    .join('\n')

/** a long stretch in pieces of no more than so many bytes, cut at ends of lines where there are any */
const cutUp = (text: string, bytes: number): readonly string[] => {
  if (Buffer.byteLength(text) <= bytes) return [text]
  const cut: string[] = []
  let now = ''
  const put = (piece: string) => {
    if (now !== '' && Buffer.byteLength(now) + Buffer.byteLength(piece) > bytes) {
      cut.push(now)
      now = ''
    }
    now += piece
  }
  for (const line of text.split(/(?<=\n)/u)) {
    if (Buffer.byteLength(line) <= bytes) put(line)
    // a line longer than a part has no better place to be cut at
    else for (const some of line.match(/[\s\S]{1,1500}/gu) ?? []) put(some)
  }
  if (now !== '') cut.push(now)
  return cut
}

export interface Parts {
  readonly leaves: readonly Leaf[]
  readonly outline: Described['outline']
  /** the pictures that stand in each part, as they came: jpegs in base64 */
  readonly pictures: ReadonlyMap<number, readonly string[]>
}

/** a flow of words in parts: a new one where the file begins one, and where one is full */
export const partsOf = (pieces: readonly Piece[]): Parts => {
  const leaves: Leaf[] = []
  const outline: { at: number; title: string }[] = []
  const pictures = new Map<number, string[]>()
  let now: string[] = []
  let size = 0
  let seen = false
  let part = pieces[0]?.part
  const close = () => {
    if (now.length === 0) return
    leaves.push({ at: leaves.length + 1, text: now.join('\n'), toLookAt: seen })
    now = []
    size = 0
    seen = false
  }
  for (const piece of pieces) {
    if (piece.part !== part) close()
    part = piece.part
    for (const text of cutUp(wordsOf(piece), PART_BYTES)) {
      const weighs = Buffer.byteLength(text)
      if (size > 0 && size + weighs > PART_BYTES) close()
      now.push(text)
      size += weighs
    }
    const at = leaves.length + 1
    if (piece.level !== undefined && piece.text.trim() && outline.length < HEADINGS)
      outline.push({ at, title: piece.text.trim().slice(0, TITLE) })
    if (piece.picture !== undefined) {
      seen = true
      pictures.set(at, [...(pictures.get(at) ?? []), piece.picture])
    }
  }
  close()
  return { leaves, outline, pictures }
}

export const partsOfText = (text: string): Parts => ({
  leaves: cutUp(text, PART_BYTES).map((one, at) => ({ at: at + 1, text: one, toLookAt: false })),
  outline: [],
  pictures: new Map(),
})

/** why there is nothing to read in a file */
export type Unread = 'locked' | 'unopened' | 'too-long' | 'broken' | 'empty' | 'busy' | 'gone'

export const unreadOf = (opened: Opened): Unread | undefined => {
  switch (opened._tag) {
    case 'locked':
      return 'locked'
    case 'unopened':
      return 'unopened'
    case 'tooLong':
      return 'too-long'
    case 'broken':
      return 'broken'
    case 'pages':
      return opened.total === 0 ? 'empty' : undefined
    case 'flow':
      return opened.pieces.length === 0 ? 'empty' : undefined
  }
}

// ---- finding something in it

const plain = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/gu, '')
/** so many letters on either side of what was found are told with it */
const AROUND = 90

/** what is around that word, in the text as it is written, blanks and all */
const aroundOf = (text: string, flat: string, word: string): string => {
  let seen = 0
  const from = flat.indexOf(word)
  let start = 0
  for (const sign of text) {
    if (seen >= from && plain(sign) !== '') break
    seen += plain(sign).length
    start += sign.length
  }
  return text
    .slice(Math.max(0, start - AROUND), start + word.length + AROUND)
    .replace(/\s+/gu, ' ')
    .trim()
}

/**
 * The leaves that have all the words of one of these wordings, with what is
 * around the first of them, and the wordings that stand on no leaf. Of more
 * than `most` leaves the first are told, and how many there are besides.
 */
export const foundIn = (
  leaves: readonly Leaf[],
  wordings: readonly string[],
  most: number,
): {
  readonly found: readonly { readonly at: number; readonly around: string }[]
  readonly more: number
  readonly nowhere: readonly string[]
} => {
  const ways = wordings.map((said) => ({
    said,
    wanted: said.split(/\s+/u).map(plain).filter(Boolean),
  }))
  const met = new Set<string>()
  const found: { at: number; around: string }[] = []
  for (const { at, text } of leaves) {
    const flat = plain(text)
    const here = ways.filter(
      ({ wanted }) => wanted.length > 0 && wanted.every((one) => flat.includes(one)),
    )
    if (here.length === 0) continue
    for (const { said } of here) met.add(said)
    found.push({ at, around: found.length < most ? aroundOf(text, flat, here[0]!.wanted[0]!) : '' })
  }
  return {
    found: found.slice(0, most),
    more: Math.max(0, found.length - most),
    nowhere: wordings.filter((said) => !met.has(said)),
  }
}
