import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiSchema } from 'effect/http-api'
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
import {
  CharterChanged,
  CharterNotFound,
  CharterRefused,
  CharterSharingChanged,
  CharterUploadRefused,
} from '../errors.ts'

// The library over the wire: its lists, one charter with its editions, and
// everything its keepers do to one.

const unit = Schema.Struct({ id: Schema.String, name: Schema.String })
const nullable = Schema.NullOr(Schema.String)
/** a page of a file as it stands on it, in thousandths */
const place = Schema.NullOr(
  Schema.Tuple([Schema.Number, Schema.Number, Schema.Number, Schema.Number]),
)
const need = Schema.Literals(['attention', 'reading', 'proofreading', 'ready'])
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
  effectiveOn: nullable,
  unit,
  withdrawn: Schema.Boolean,
  upcoming: Schema.Boolean,
  revising: Schema.Boolean,
  offered: Schema.Boolean,
  uses: Schema.Number,
})

const importLine = Schema.Struct({
  charterId: Schema.String,
  editionId: Schema.String,
  number: Schema.Number,
  /** which state of it this is, for publishing it from the list */
  revision: Schema.Number,
  title: Schema.String,
  code: nullable,
  fileName: Schema.String,
  unit,
  summary: nullable,
  /** which of these a program or a model proposed */
  drafted: Schema.Array(Schema.String),
  state,
  reason: nullable,
  need,
  pagesRead: Schema.Number,
  pagesTotal: Schema.NullOr(Schema.Number),
  ahead: Schema.Number,
  doubts: Schema.Number,
  pagesLeft: Schema.Number,
  unclear: Schema.Array(Schema.Number),
  tidying: nullable,
  likely: Schema.NullOr(
    Schema.Struct({
      id: Schema.String,
      title: Schema.String,
      code: nullable,
      unit: Schema.String,
      how: Schema.Literals(['same', 'later']),
      kept: Schema.Boolean,
    }),
  ),
})

const edition = Schema.Struct({
  id: Schema.String,
  number: Schema.Number,
  state,
  reason: nullable,
  fileName: Schema.String,
  /** the file itself, for whoever may open the whole of it */
  originalId: nullable,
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
})

const charterDetail = Schema.Struct({
  id: Schema.String,
  unit,
  /** whether the reader keeps it, or it only comes to them */
  keeps: Schema.Boolean,
  withdrawn: Schema.Boolean,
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
  /** its number with those it stands under, as far as it takes to say which it is; empty without one */
  path: Schema.String,
  /** which passage of the file, or which point taken in, one without a number is */
  seat: Schema.NullOr(Schema.Number),
  origin: Schema.Literals(['file', 'drafted', 'written']),
  topic: Schema.String,
}

export const clauseView = Schema.Struct({
  id: Schema.String,
  key: Schema.String,
  kind,
  depth: Schema.Number,
  ...calledView,
  topicDrafted: Schema.Boolean,
  /** a paragraph to a line, and tables with strokes between their cells */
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

/** words that stand in a clause, exactly as they stand there */
const quote = Schema.Struct({ clauseId: Schema.String, words: Schema.String })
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
  dropped: Schema.Array(
    Schema.Struct({
      lines: Schema.Array(Schema.String),
      text: Schema.String,
      why: Schema.Literals(['furniture', 'contents', 'title', 'removed']),
    }),
  ),
  pages: Schema.Array(
    Schema.Struct({
      number: Schema.Number,
      width: Schema.NullOr(Schema.Number),
      height: Schema.NullOr(Schema.Number),
      /** read by models, so that somebody has to hold it against its picture */
      read: Schema.Boolean,
      unclear: Schema.Boolean,
      confirmed: Schema.Boolean,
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

const comparedClause = Schema.Struct({ ...calledView, body: Schema.String, kind })

const charterParams = { params: Schema.Struct({ charterId: uuidInput }) }
const editionParams = { params: Schema.Struct({ charterId: uuidInput, editionId: uuidInput }) }
/** a day of the calendar, as `2025-03-08` */
const day = Schema.String.check(
  Schema.makeFilter((value: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))
      ? undefined
      : 'not a day of the calendar',
  ),
)
const pageNumberInput = Schema.String.check(Schema.isPattern(/^[1-9]\d{0,3}$/))

const refusals = [CharterNotFound, AccessDenied, CharterRefused] as const
const after = Schema.Struct({ revision: Schema.Number })
const revision = Schema.Int
const label = boundedText(63)
const topic = boundedText(255)
const body = boundedText(40_000)

const taken = Schema.Array(
  Schema.Struct({ at: Schema.Int, text: boundedText(1_000).check(Schema.isPattern(/\S/)) }),
).check(Schema.isMaxLength(200))

const act = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal('write'),
    clauseId: uuidInput,
    as: kind,
    label,
    topic,
    body,
  }),
  Schema.Struct({ kind: Schema.Literal('restore'), clauseId: uuidInput }),
  Schema.Struct({ kind: Schema.Literal('split'), clauseId: uuidInput, at: Schema.Int }),
  Schema.Struct({ kind: Schema.Literal('merge'), clauseId: uuidInput }),
  Schema.Struct({
    kind: Schema.Literal('move'),
    clauseId: uuidInput,
    by: Schema.Literals([1, -1]),
  }),
  Schema.Struct({ kind: Schema.Literal('remove'), clauseId: uuidInput }),
  Schema.Struct({ kind: Schema.Literal('take'), dropped: Schema.Int }),
  Schema.Struct({
    kind: Schema.Literal('add'),
    after: Schema.NullOr(uuidInput),
    as: kind,
    label,
    topic,
    body,
  }),
])

const arrived = Schema.Struct({ charterId: Schema.String, editionId: Schema.String })
const sharing = Schema.Struct({ units: Schema.Array(unit), token: Schema.String })

export const charterEndpoints = [
  HttpApiEndpoint.get('charterOverview', '/assessment/charters/overview', {
    success: Schema.Struct({
      all: Schema.Number,
      units: Schema.Array(Schema.Struct({ ...unit.fields, many: Schema.Number })),
      /** what only comes to the reader because another unit offers it */
      offered: Schema.Number,
      inHand: Schema.Struct({
        all: Schema.Number,
        attention: Schema.Number,
        reading: Schema.Number,
        proofreading: Schema.Number,
        ready: Schema.Number,
      }),
    }),
    error: [AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listCharters', '/assessment/charters', {
    query: Schema.Struct({
      ...numberedPageQuery,
      unit: Schema.optional(uuidInput),
      offered: Schema.optional(Schema.Literal('true')),
      search: Schema.optional(boundedText(200)),
    }),
    success: numberedPageOf(charterLine),
    error: [AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listCharterImports', '/assessment/charters/imports', {
    query: Schema.Struct({ ...numberedPageQuery, need: Schema.optional(need) }),
    success: numberedPageOf(importLine),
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
  HttpApiEndpoint.get('searchCharterClauses', '/assessment/charters/clauses', {
    query: Schema.Struct({ q: boundedText(200) }),
    success: Schema.Struct({
      clauses: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          charterId: Schema.String,
          charter: Schema.String,
          label: Schema.String,
          topic: Schema.String,
          body: Schema.String,
        }),
      ),
    }),
    error: [AccessDenied],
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
  // the edition in force once more, to be put right without another file
  HttpApiEndpoint.post('reviseCharter', '/assessment/charters/:charterId/revisions', {
    ...charterParams,
    success: Schema.Struct({ editionId: Schema.String }),
    error: refusals,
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
  // one page as it looks. An edition's file never changes, so neither does
  // this: the browser keeps it.
  HttpApiEndpoint.get(
    'getCharterPicture',
    '/assessment/charters/:charterId/editions/:editionId/pages/:number/picture',
    {
      params: Schema.Struct({
        charterId: uuidInput,
        editionId: uuidInput,
        number: pageNumberInput,
      }),
      query: Schema.Struct({
        side: Schema.optional(Schema.Literals(['600', '1200', '1800', '2400'])),
      }),
      success: HttpApiSchema.StreamUint8Array(),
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
  HttpApiEndpoint.put(
    'confirmCharterPage',
    '/assessment/charters/:charterId/pages/:number/confirmed',
    {
      params: Schema.Struct({ charterId: uuidInput, number: pageNumberInput }),
      payload: Schema.Struct({ confirmed: Schema.Boolean }),
      success: after,
      error: [...refusals, CharterChanged],
    },
  ).middleware(Authenticated),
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
  HttpApiEndpoint.post('changeCharterClause', '/assessment/charters/:charterId/changes', {
    ...charterParams,
    payload: Schema.Struct({ revision, act }),
    success: Schema.Struct({ ...after.fields, clauseId: nullable }),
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
  HttpApiEndpoint.post('takeCharterDrafts', '/assessment/charters/:charterId/drafts/taken', {
    ...charterParams,
    /** of each list which are taken, by their places on it, and as what */
    payload: Schema.Struct({ revision, points: taken, disputes: taken, open: taken }),
    success: after,
    error: [...refusals, CharterChanged],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('publishCharter', '/assessment/charters/:charterId/publications', {
    ...charterParams,
    payload: Schema.Struct({ revision, openOriginal: Schema.Boolean }),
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
    query: Schema.Struct({ from: uuidInput, to: uuidInput }),
    success: Schema.Struct({
      changes: Schema.Array(
        Schema.Struct({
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
    success: Schema.Struct({
      uses: Schema.Array(
        Schema.Struct({
          batchId: Schema.String,
          batchName: Schema.String,
          itemId: Schema.String,
          itemTitle: Schema.String,
          /** the newest edition it goes by, and how many clauses of the charter */
          number: Schema.Number,
          clauses: Schema.Number,
        }),
      ),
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
