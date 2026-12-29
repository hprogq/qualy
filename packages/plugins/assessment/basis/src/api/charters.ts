import { Schema } from 'effect'
import { HttpApiEndpoint } from 'effect/http-api'
import {
  BadRequest,
  boundedText,
  numberedPageOf,
  numberedPageQuery,
  trimmedName,
  uuidInput,
} from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { WHYS } from '../charters/shapes.ts'
import { isDay } from '../day.ts'
import {
  CharterChanged,
  CharterNotFound,
  CharterRefused,
  CharterSharingChanged,
  CharterUploadRefused,
} from '../errors.ts'
import { usesOf } from './uses.ts'

// The library over the wire: its lists, one charter with its editions, and
// everything its keepers do to one.

const unit = Schema.Struct({ id: Schema.String, name: Schema.String })
const nullable = Schema.NullOr(Schema.String)
/** a page of a file as it stands on it, in thousandths */
const place = Schema.NullOr(
  Schema.Tuple([Schema.Number, Schema.Number, Schema.Number, Schema.Number]),
)
/** the newest first, unless they are asked for the other way round */
const order = Schema.optional(Schema.Literals(['newest', 'oldest']))
const state = Schema.Literals([
  'waiting',
  'reading',
  'locked',
  'unreadable',
  'proofreading',
  'published',
  'replaced',
  'dropped',
])
const kind = Schema.Literals(['section', 'clause'])

const charterLine = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  code: nullable,
  unit,
  withdrawn: Schema.Boolean,
  /** its day is still to come */
  upcoming: Schema.Boolean,
  /** something of it is changed and not published */
  revising: Schema.Boolean,
  /** how many clauses an institution counts in it */
  clauses: Schema.Number,
  uses: Schema.Number,
  publishedAt: Schema.String,
})

/** a file on its way to be a charter: how far it has got, and what it waits for */
const pendingLine = Schema.Struct({
  charterId: Schema.String,
  title: Schema.String,
  code: nullable,
  fileName: Schema.String,
  unit,
  state,
  reason: nullable,
  pagesRead: Schema.Number,
  pagesTotal: Schema.NullOr(Schema.Number),
  doubts: Schema.Number,
  broughtAt: Schema.String,
  likely: Schema.NullOr(
    Schema.Struct({
      id: Schema.String,
      title: Schema.String,
      how: Schema.Literals(['same', 'later']),
      kept: Schema.Boolean,
    }),
  ),
})

const edition = Schema.Struct({
  id: Schema.String,
  number: Schema.Number,
  /** what it was called when it was published; null where nobody gave it a name */
  label: nullable,
  state,
  reason: nullable,
  fileName: Schema.String,
  /** the file itself, for whoever may open the whole of it */
  original: Schema.NullOr(Schema.Struct({ id: Schema.String, size: Schema.Number })),
  /** whether its pages can be looked at, or it is a flow of words */
  paged: Schema.NullOr(Schema.Boolean),
  pagesRead: Schema.Number,
  pagesTotal: Schema.NullOr(Schema.Number),
  title: Schema.String,
  code: nullable,
  issuer: nullable,
  effectiveOn: nullable,
  summary: nullable,
  drafted: Schema.Array(Schema.String),
  remarks: Schema.Array(Schema.String),
  /** what became of putting its long passages in order */
  tidying: Schema.NullOr(
    Schema.Literals(['proposed', 'working', 'drafted', 'failed', 'declined', 'done']),
  ),
  revision: Schema.Number,
  createdAt: Schema.String,
  publishedAt: nullable,
  /** who published it, as they are called now */
  publishedBy: nullable,
})

const charterDetail = Schema.Struct({
  id: Schema.String,
  unit,
  /** whether the reader keeps it, or it only comes to them */
  keeps: Schema.Boolean,
  withdrawn: Schema.Boolean,
  /** what is in force is not before a day that is still to come */
  upcoming: Schema.Boolean,
  openOriginal: Schema.Boolean,
  current: Schema.NullOr(edition),
  draft: Schema.NullOr(edition),
  /** every edition the reader may open, the newest first */
  editions: Schema.Array(edition),
  uses: Schema.Number,
  shares: Schema.Number,
  /** whether a model may be asked for any of it */
  assisted: Schema.Boolean,
})

/** what a clause is called, and what it is about */
export const calledView = {
  label: Schema.String,
  /**
   * Its number with those it stands under, as far as it takes to say which it
   * is; for a paragraph without one, what it is a paragraph of
   */
  path: Schema.String,
  /** which paragraph one without a number is, or which point taken in */
  seat: Schema.NullOr(Schema.Number),
  origin: Schema.Literals(['file', 'drafted', 'written']),
  topic: Schema.String,
}

/** a charter that has what somebody looks for, with the first of the clauses it stands in */
const foundLine = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  code: nullable,
  unit,
  withdrawn: Schema.Boolean,
  clauses: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      ...calledView,
      /** what it says, from a little before the first of the words */
      words: Schema.String,
    }),
  ),
  /** how many clauses it stands in altogether */
  many: Schema.Number,
})

export const clauseView = Schema.Struct({
  id: Schema.String,
  key: Schema.String,
  kind,
  depth: Schema.Number,
  ...calledView,
  topicDrafted: Schema.Boolean,
  /**
   * Its own words, without those of the clauses that stand under it: a
   * paragraph to a line, and tables with strokes between their cells
   */
  body: Schema.String,
  /** what was read there, where somebody has changed it since */
  readBody: nullable,
  readLabel: nullable,
  lines: Schema.Array(Schema.String),
  gap: Schema.Boolean,
})

const doubtView = Schema.Struct({
  id: Schema.String,
  page: Schema.Number,
  line: Schema.String,
  before: Schema.String,
  after: Schema.String,
  readings: Schema.Array(Schema.String),
  settled: nullable,
})

/** what is in none of the clauses, and what it would be among them where that is known */
const droppedView = Schema.Struct({
  lines: Schema.Array(Schema.String).check(Schema.isMaxLength(5_000)),
  text: boundedText(60_000),
  why: Schema.Literals(WHYS),
  clauses: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        kind,
        depth: Schema.Number,
        label: Schema.String,
        topic: Schema.String,
        body: Schema.String,
        lines: Schema.Array(Schema.String),
      }),
    ).check(Schema.isMaxLength(1_000)),
  ),
})

/** words that stand in a paragraph of the file, exactly as they stand there */
const quote = Schema.Struct({ passage: Schema.String, words: Schema.String })
/** a paragraph of the file without a number, by the line it begins with and by which of them it is */
const paragraph = Schema.Struct({
  id: Schema.String,
  path: Schema.String,
  seat: Schema.NullOr(Schema.Number),
  lines: Schema.Array(Schema.String),
  text: Schema.String,
})
const draftsView = Schema.Struct({
  points: Schema.Array(
    Schema.Struct({
      text: Schema.String,
      from: Schema.Array(quote),
      /** it gives a number that is not in what it was drafted from */
      odd: Schema.Boolean,
    }),
  ),
  disputes: Schema.Array(Schema.Struct({ about: Schema.String, sides: Schema.Array(quote) })),
  open: Schema.Array(Schema.Struct({ about: Schema.String, from: quote })),
})

const contentView = Schema.Struct({
  edition,
  drafts: Schema.NullOr(draftsView),
  clauses: Schema.Array(Schema.Struct({ ...clauseView.fields, uses: Schema.Number })),
  doubts: Schema.Array(doubtView),
  dropped: Schema.Array(droppedView),
  /** the paragraphs of a file most of which has no numbers; none for any other */
  paragraphs: Schema.Array(paragraph),
  pages: Schema.Array(
    Schema.Struct({
      number: Schema.Number,
      width: Schema.NullOr(Schema.Number),
      height: Schema.NullOr(Schema.Number),
      /** it brought no words of its own, and models read it */
      read: Schema.Boolean,
      /** too much of it was read in two ways for anybody but a better scan to put right */
      unclear: Schema.Boolean,
      /** what it looks like, as a file; null until it was drawn */
      pictureId: nullable,
    }),
  ),
})

const pageView = Schema.Struct({
  number: Schema.Number,
  lines: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      text: Schema.String,
      place,
      cells: Schema.optional(Schema.Array(Schema.String)),
      level: Schema.optional(Schema.Number),
    }),
  ),
})

const comparedClause = Schema.Struct({
  ...calledView,
  topicDrafted: Schema.Boolean,
  body: Schema.String,
  kind,
})

const charterParams = { params: Schema.Struct({ charterId: uuidInput }) }
const editionParams = { params: Schema.Struct({ charterId: uuidInput, editionId: uuidInput }) }
/** a day of the calendar, as `2025-03-08` */
const day = Schema.String.check(
  Schema.makeFilter((value: string) => (isDay(value) ? undefined : 'not a day of the calendar')),
)
const pageNumberInput = Schema.String.check(Schema.isPattern(/^[1-9]\d{0,3}$/))

const refusals = [CharterNotFound, AccessDenied, CharterRefused] as const
const after = Schema.Struct({ revision: Schema.Number })
const revision = Schema.Int
const label = boundedText(63)
const topic = boundedText(255)
const body = boundedText(40_000)

/** a text as somebody has it on the page, from its first clause to its last */
const text = Schema.Struct({
  clauses: Schema.Array(
    Schema.Union([
      Schema.Struct({
        /** the clause it is; null for one that was made on the page */
        id: Schema.NullOr(uuidInput),
        kind,
        depth: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 20 })),
        label,
        topic,
        topicDrafted: Schema.Boolean,
        body,
        lines: Schema.Array(Schema.String).check(Schema.isMaxLength(5_000)),
        gap: Schema.Boolean,
        /** a model drafted it out of its lines, and somebody took it */
        drafted: Schema.optional(Schema.Boolean),
      }),
      /** one that nobody touched */
      Schema.Struct({ id: uuidInput }),
    ]),
  ).check(Schema.isMaxLength(5_000)),
  dropped: Schema.Array(droppedView).check(Schema.isMaxLength(5_000)),
  /** points a model made of the file are in it: what it proposed is done with */
  arranged: Schema.optional(Schema.Boolean),
})

const arrived = Schema.Struct({ charterId: Schema.String, editionId: Schema.String })
const sharing = Schema.Struct({ units: Schema.Array(unit), token: Schema.String })

/** which of what comes to the reader: one unit's, or only what other units offer */
const within = {
  unit: Schema.optional(uuidInput),
  offered: Schema.optional(Schema.Literal('true')),
}

export const charterEndpoints = [
  HttpApiEndpoint.get('charterOverview', '/assessment/charters/overview', {
    success: Schema.Struct({
      all: Schema.Number,
      /** as they stand under each other */
      units: Schema.Array(
        Schema.Struct({ ...unit.fields, depth: Schema.Number, many: Schema.Number }),
      ),
      /** what only comes to the reader because another unit offers it */
      offered: Schema.Number,
      /** what was brought in and not published, and how much of it waits for somebody */
      pending: Schema.Struct({ all: Schema.Number, due: Schema.Number }),
    }),
    error: [AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listCharters', '/assessment/charters', {
    query: Schema.Struct({ ...numberedPageQuery, ...within, order }),
    success: numberedPageOf(charterLine),
    error: [AccessDenied],
  }).middleware(Authenticated),
  // words that are looked for in all that is in force
  HttpApiEndpoint.get('searchCharters', '/assessment/charters/clauses', {
    query: Schema.Struct({ ...numberedPageQuery, ...within, q: boundedText(200) }),
    success: Schema.Struct({
      ...numberedPageOf(foundLine).fields,
      /** how many clauses they stand in, across every page */
      clauses: Schema.Number,
    }),
    error: [AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listPendingCharters', '/assessment/charters/pending', {
    query: Schema.Struct({
      ...numberedPageQuery,
      search: Schema.optional(boundedText(200)),
      order,
    }),
    success: numberedPageOf(pendingLine),
    error: [AccessDenied],
  }).middleware(Authenticated),
  // the units somebody may bring charters in for, and offer them to
  HttpApiEndpoint.get('listCharterUnits', '/assessment/charters/units', {
    success: Schema.Struct({
      units: Schema.Array(
        Schema.Struct({
          ...unit.fields,
          parentId: nullable,
          depth: Schema.Number,
        }),
      ),
    }),
  }).middleware(Authenticated),
  // permission to put one file in; the grant is the store's own
  HttpApiEndpoint.post('prepareCharterUpload', '/assessment/charters/uploads', {
    payload: Schema.Struct({
      orgNodeId: uuidInput,
      fileName: trimmedName(255),
      declaredMime: boundedText(127),
      size: Schema.String.check(Schema.isPattern(/^[1-9]\d{0,11}$/)),
    }),
    success: Schema.Struct({
      reservationId: Schema.String,
      attachmentId: Schema.String,
      grant: Schema.Struct({ driver: Schema.String, payload: Schema.Json }),
      expiresAt: Schema.String,
    }),
    error: [AccessDenied, CharterUploadRefused],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('importCharter', '/assessment/charters', {
    payload: Schema.Struct({ reservationId: uuidInput, orgNodeId: uuidInput }),
    success: arrived,
    error: [AccessDenied, CharterUploadRefused],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getCharter', '/assessment/charters/:charterId', {
    ...charterParams,
    success: charterDetail,
    error: [CharterNotFound],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('importCharterEdition', '/assessment/charters/:charterId/editions', {
    ...charterParams,
    payload: Schema.Struct({ reservationId: uuidInput }),
    success: arrived,
    error: [...refusals, CharterUploadRefused],
  }).middleware(Authenticated),
  HttpApiEndpoint.put('unlockCharter', '/assessment/charters/:charterId/password', {
    ...charterParams,
    payload: Schema.Struct({ password: boundedText(255).check(Schema.isMinLength(1)) }),
    error: refusals,
  }).middleware(Authenticated),
  HttpApiEndpoint.post('readCharterAgain', '/assessment/charters/:charterId/readings', {
    ...charterParams,
    error: refusals,
  }).middleware(Authenticated),
  HttpApiEndpoint.put('decideCharterLikeness', '/assessment/charters/:charterId/likeness', {
    ...charterParams,
    /** the next edition of what it was taken for, or something of its own */
    payload: Schema.Struct({ as: Schema.Literals(['edition', 'own']) }),
    success: arrived,
    error: refusals,
  }).middleware(Authenticated),
  HttpApiEndpoint.delete('dropCharterDraft', '/assessment/charters/:charterId/draft', {
    ...charterParams,
    error: refusals,
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getCharterContent', '/assessment/charters/:charterId/editions/:editionId', {
    ...editionParams,
    success: contentView,
    error: [CharterNotFound],
  }).middleware(Authenticated),
  HttpApiEndpoint.get(
    'getCharterPages',
    '/assessment/charters/:charterId/editions/:editionId/pages',
    {
      ...editionParams,
      query: Schema.Struct({ number: Schema.optional(Schema.ArrayEnsure(pageNumberInput)) }),
      success: Schema.Struct({ pages: Schema.Array(pageView) }),
      error: [CharterNotFound],
    },
  ).middleware(Authenticated),
  HttpApiEndpoint.put('settleCharterDoubts', '/assessment/charters/:charterId/doubts', {
    ...charterParams,
    payload: Schema.Struct({
      doubtIds: Schema.Array(uuidInput).check(Schema.isMinLength(1), Schema.isMaxLength(200)),
      /** nothing where there is nothing */
      settled: boundedText(2_000),
    }),
    /** whether every place was found again in its clause */
    success: Schema.Struct({ ...after.fields, placed: Schema.Boolean }),
    error: [...refusals, CharterChanged],
  }).middleware(Authenticated),
  // another model reads the page, and what it reads differently is asked about
  HttpApiEndpoint.post(
    'readCharterPage',
    '/assessment/charters/:charterId/pages/:number/readings',
    {
      params: Schema.Struct({ charterId: uuidInput, number: pageNumberInput }),
      success: Schema.Struct({ ...after.fields, doubts: Schema.Number }),
      error: [...refusals, CharterChanged],
    },
  ).middleware(Authenticated),
  HttpApiEndpoint.put('describeCharter', '/assessment/charters/:charterId/details', {
    ...charterParams,
    payload: Schema.Struct({
      revision,
      title: trimmedName(255),
      code: Schema.NullOr(boundedText(127)),
      issuer: Schema.NullOr(boundedText(255)),
      effectiveOn: Schema.NullOr(day),
      summary: Schema.NullOr(boundedText(500)),
    }),
    success: after,
    error: [...refusals, CharterChanged],
  }).middleware(Authenticated),
  HttpApiEndpoint.put('saveCharterText', '/assessment/charters/:charterId/text', {
    ...charterParams,
    /** the edition the page was read from: on the one in force this begins the next */
    payload: Schema.Struct({ editionId: uuidInput, revision, ...text.fields }),
    /** where it stands from now on, and the ids its clauses have, in their order */
    success: Schema.Struct({
      editionId: Schema.String,
      ...after.fields,
      ids: Schema.Array(Schema.String),
    }),
    error: [...refusals, CharterChanged],
  }).middleware(Authenticated),
  // a charter of its own out of an edition, with what is on the page where that is something else
  HttpApiEndpoint.post('copyCharter', '/assessment/charters/:charterId/copies', {
    ...charterParams,
    payload: Schema.Struct({
      editionId: uuidInput,
      title: trimmedName(255),
      orgNodeId: uuidInput,
      text: Schema.NullOr(text),
    }),
    success: arrived,
    error: [...refusals, CharterChanged],
  }).middleware(Authenticated),
  // the long passages nobody numbered, put in order by a model
  HttpApiEndpoint.post('tidyCharter', '/assessment/charters/:charterId/drafts', {
    ...charterParams,
    error: refusals,
  }).middleware(Authenticated),
  HttpApiEndpoint.delete('leaveCharterDrafts', '/assessment/charters/:charterId/drafts', {
    ...charterParams,
    error: refusals,
  }).middleware(Authenticated),
  HttpApiEndpoint.post('publishCharter', '/assessment/charters/:charterId/publications', {
    ...charterParams,
    /** what this edition is called among all of them */
    payload: Schema.Struct({ editionId: uuidInput, revision, label: trimmedName(100) }),
    success: Schema.Struct({ number: Schema.Number }),
    error: [...refusals, CharterChanged],
  }).middleware(Authenticated),
  HttpApiEndpoint.put('withdrawCharter', '/assessment/charters/:charterId/withdrawn', {
    ...charterParams,
    payload: Schema.Struct({ withdrawn: Schema.Boolean }),
    error: refusals,
  }).middleware(Authenticated),
  HttpApiEndpoint.put('openCharterOriginal', '/assessment/charters/:charterId/original', {
    ...charterParams,
    payload: Schema.Struct({ open: Schema.Boolean }),
    error: refusals,
  }).middleware(Authenticated),
  HttpApiEndpoint.get('compareCharterEditions', '/assessment/charters/:charterId/comparison', {
    ...charterParams,
    query: Schema.Struct({
      from: uuidInput,
      to: uuidInput,
      /** with those that stayed as they were */
      all: Schema.optional(Schema.Literal('true')),
    }),
    success: Schema.Struct({
      changes: Schema.Array(
        Schema.Struct({
          how: Schema.Literals(['added', 'changed', 'removed', 'same']),
          key: Schema.String,
          was: Schema.NullOr(comparedClause),
          now: Schema.NullOr(comparedClause),
          uses: Schema.Number,
        }),
      ),
    }),
    error: [CharterNotFound],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listCharterUses', '/assessment/charters/:charterId/uses', {
    ...charterParams,
    success: usesOf({
      /** which of its clauses, in their order */
      clauses: Schema.Array(Schema.Struct(calledView)),
    }),
    error: [CharterNotFound],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getCharterSharing', '/assessment/charters/:charterId/sharing', {
    ...charterParams,
    success: sharing,
    error: [CharterNotFound],
  }).middleware(Authenticated),
  HttpApiEndpoint.put('putCharterSharing', '/assessment/charters/:charterId/sharing', {
    ...charterParams,
    payload: Schema.Struct({
      token: Schema.String,
      unitIds: Schema.Array(uuidInput).check(Schema.isMaxLength(200)),
    }),
    success: sharing,
    error: [CharterNotFound, AccessDenied, CharterSharingChanged, BadRequest],
  }).middleware(Authenticated),
] as const
