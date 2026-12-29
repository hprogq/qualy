import type { Look, Place } from '@qualy/plugin-documents/document'

// What the tables of charters keep as they are, and what goes between the
// parts that make it.

export const STATES = [
  'waiting',
  'reading',
  /** it asks for its password */
  'locked',
  'unreadable',
  'proofreading',
  'published',
  /** a later edition took its place */
  'replaced',
  /** taken away before it was ever published */
  'dropped',
] as const
export type EditionState = (typeof STATES)[number]

/** one line of a page, as clauses are made of it */
export interface PageLine {
  /** which page and which line of it: `3-12` */
  readonly id: string
  readonly text: string
  readonly place: Place | null
  readonly cells?: readonly string[]
  readonly look?: Look
  readonly level?: number
  /** which of the columns or boxes of its page it stands in, where there are several */
  readonly column?: number
}

/** a page read by models: what each of them answered, and where they read it apart */
export interface Seen {
  readonly by: readonly { readonly model: string; readonly prompt: string; readonly said: string }[]
  readonly doubts: readonly {
    readonly line: string
    readonly before: string
    readonly after: string
    readonly readings: readonly string[]
  }[]
}

/** a clause as it was before it was left out, for it to be put back as it stood */
export interface LeftClause {
  readonly kind: 'section' | 'clause'
  readonly depth: number
  readonly label: string
  readonly topic: string
  readonly body: string
  readonly lines: readonly string[]
}

/** why something of a file is in no clause */
export const WHYS = [
  /** what is printed on every page, and its number */
  'furniture',
  /** the table of what stands in it */
  'contents',
  /** it is what the file is called */
  'title',
  /** the letter it was sent out with stands in front of it */
  'letter',
  /** who sent it out and when stands under it */
  'closing',
  /** points that were made of it have taken its place */
  'arranged',
  /** somebody took it out */
  'removed',
] as const

/** what is in no clause: what it says, and why it is not */
export interface Dropped {
  readonly lines: readonly string[]
  readonly text: string
  readonly why: (typeof WHYS)[number]
  /** what it is among the clauses, where that is known */
  readonly clauses?: readonly LeftClause[]
}

export type Remark =
  | 'changes-taken-as-accepted'
  | 'hidden-words-left-out'
  | 'hidden-parts-left-out'
  | 'some-pictures-left-out'
  /** there are pages nobody could read: they are pictures, and there is no model to ask */
  | 'pages-not-read'

/** words that stand in a paragraph of the file, exactly as they stand there */
export interface Quote {
  /** the paragraph, by the line it begins with */
  readonly passage: string
  readonly words: string
}

/** passages put in order by a model, until somebody has said which of it is so */
export interface Drafts {
  readonly points: readonly {
    readonly text: string
    readonly from: readonly Quote[]
    /** it gives a number that is not in what it was drafted from */
    readonly odd: boolean
  }[]
  /** what was said in more than one way */
  readonly disputes: readonly { readonly about: string; readonly sides: readonly Quote[] }[]
  /** what was left for later, or only proposed */
  readonly open: readonly { readonly about: string; readonly from: Quote }[]
}
