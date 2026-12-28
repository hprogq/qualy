import { Schema } from 'effect'

// What a file comes to once it was opened: pages to look at, or a flow of
// words that has none.
//
// The two are kept apart because a page is a fact and a break in a flow is
// not. A PDF says where each letter stands; a text document is laid out anew
// by whatever program shows it, so of its words only their order can be
// relied on.
//
// Everything here comes back from the sandbox about a file somebody else
// made. It is decoded like anything else that crosses a border.

const Thousandths = Schema.Number.check(Schema.isBetween({ minimum: -1000, maximum: 2000 }))

/** left, top, right and bottom, in thousandths of the page's width and height */
export const Place = Schema.Tuple([Thousandths, Thousandths, Thousandths, Thousandths])
export type Place = typeof Place.Type

/**
 * How words are set, as far as the file says: how large, in points, in which
 * letters, and whether heavy or in the middle. It is what a reader tells a
 * heading by.
 */
export const Look = Schema.Struct({
  size: Schema.optionalKey(Schema.Number),
  /** the letters by their name, with what is done to them: only good for telling some from others */
  face: Schema.optionalKey(Schema.String),
  bold: Schema.optionalKey(Schema.Boolean),
  centred: Schema.optionalKey(Schema.Boolean),
})
export type Look = typeof Look.Type

/** one line as the file has it, with the cells of a row where it is one */
export const Line = Schema.Struct({
  text: Schema.String,
  place: Place,
  cells: Schema.optionalKey(Schema.Array(Schema.String)),
  look: Schema.optionalKey(Look),
  /** which of the columns or boxes of its page it stands in, from 1, where there are several */
  column: Schema.optionalKey(Schema.Number),
})
export type Line = typeof Line.Type

/**
 * Why the words a page brings are not its words: it has none, they are drawn
 * letter by letter as shapes, what stands behind the letters is no language,
 * or they lie unseen under a scan, put there by some other reader.
 */
export const Wordless = Schema.Literals(['none', 'odd', 'hidden'])
export type Wordless = typeof Wordless.Type

export const Page = Schema.Struct({
  /** from 1 */
  number: Schema.Int,
  /** only their proportion means anything */
  width: Schema.Number,
  height: Schema.Number,
  lines: Schema.Array(Line),
  /** null where its lines are what a person reads on it */
  wordless: Schema.NullOr(Wordless),
  /** what is a picture on it; whatever is written in one is in none of the lines */
  figures: Schema.Array(Place),
  /** the page to look at: a jpeg, in base64, where one was asked for */
  picture: Schema.NullOr(Schema.String),
})
export type Page = typeof Page.Type

/** a stretch of a flow, in its order */
export const Piece = Schema.Struct({
  /** where it stands: which part of the file, and which stretch of that part, each from 1 */
  part: Schema.Int,
  at: Schema.Int,
  /** with the number the program that wrote it counts and does not write down */
  text: Schema.String,
  /** a table, every row as wide as the widest */
  rows: Schema.optionalKey(Schema.Array(Schema.Array(Schema.String))),
  /** a picture that stands there: a jpeg, in base64 */
  picture: Schema.optionalKey(Schema.String),
  /** how far down in the outline, from 1, where the file says it is a heading */
  level: Schema.optionalKey(Schema.Int),
  look: Schema.optionalKey(Look),
  /** what is said at the foot of the page about it */
  notes: Schema.optionalKey(Schema.Array(Schema.String)),
})
export type Piece = typeof Piece.Type

/** what whoever works on with it should know was done, or left undone */
export const Remark = Schema.Literals([
  // somebody's changes were never accepted: the words are as if they had been
  'changes-taken-as-accepted',
  'hidden-words-left-out',
  'hidden-parts-left-out',
  'some-pictures-left-out',
])
export type Remark = typeof Remark.Type

export const Opened = Schema.TaggedUnion({
  pages: { total: Schema.Int, pages: Schema.Array(Page) },
  flow: { pieces: Schema.Array(Piece), remarks: Schema.Array(Remark) },
  /** it asks for a password, or for another one */
  locked: {},
  /** nothing here opens such files; what kind it is, as far as that can be told */
  unopened: { kind: Schema.String },
  /** longer than any file that is opened here */
  tooLong: {},
  /** it is one of the kinds opened here, and could not be */
  broken: {},
})
export type Opened = typeof Opened.Type

export interface Wanted {
  readonly password?: string
  /** of a file with pages: from which, counted from 1, and how many */
  readonly from?: number
  readonly count?: number
  /** how long the longer side of a page's picture is to be, in pixels; no pictures where it is not said */
  readonly side?: number
  /** the pictures show this part of each page and nothing else, drawn from the original */
  readonly within?: Place
}

/** as many pages as one answer holds */
export const PAGES_AT_ONCE = 10
/** a file longer than this is not opened */
export const FILE_BYTES = 20 * 1024 * 1024
