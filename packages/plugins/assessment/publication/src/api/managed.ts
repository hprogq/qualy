import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiSchema } from 'effect/http-api'
import {
  BadRequest,
  boundedText,
  changed,
  numberedPageOf,
  numberedPageQuery,
  pageOf,
  pageQuery,
  trimmedName,
  uuidInput,
} from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import {
  BatchNotFound,
  ExportTooLarge,
  MomentRefused,
  ScoringUnavailable,
} from '@qualy/plugin-assessment/errors'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  PublicationChanged,
  PublicationNotFound,
  PublicationRefused,
  PublicationUnscored,
} from '../errors.ts'
import {
  audienceShape,
  closedBy,
  instant,
  levelInput,
  named,
  stageView,
  state,
  timing,
} from './shapes.ts'

// What whoever publishes a round reads and decides.

const summary = {
  id: Schema.String,
  name: Schema.String,
  state,
  asOf: Schema.String,
  people: Schema.Number,
  opensAt: Schema.NullOr(Schema.String),
  closesAt: Schema.NullOr(Schema.String),
  closedBy,
  timing,
  /** the stage it follows; null when it follows none, or the one it did is gone */
  stage: Schema.NullOr(stageView),
  audience: audienceShape,
  confirmedAt: Schema.NullOr(Schema.String),
}
const publicationSummary = Schema.Struct(summary)

/** a kind of unit places can be counted within */
const levelView = Schema.Struct({
  id: Schema.String,
  /** null for everybody, where no one unit has them all */
  name: Schema.NullOr(Schema.String),
  units: Schema.Number,
  least: Schema.Number,
  most: Schema.Number,
  /** the kinds above it with the very same people in them */
  same: Schema.Array(Schema.String),
})

const publicationDetail = Schema.Struct({
  ...summary,
  notes: Schema.String,
  revision: Schema.Number,
  contentHash: Schema.String,
  madeAt: Schema.String,
  madeBy: Schema.NullOr(Schema.String),
  confirmedBy: Schema.NullOr(Schema.String),
  endReason: Schema.NullOr(Schema.String),
  timezone: Schema.String,
  /** the groups its results are divided into, each before those inside it and with the names of those it is inside */
  groups: Schema.Array(Schema.Struct({ ...named.fields, inside: Schema.Array(Schema.String) })),
  items: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      title: Schema.String,
      groupId: Schema.String,
      group: Schema.NullOr(Schema.String),
      channels: Schema.Array(Schema.Literals(['participant', 'administrative'])),
    }),
  ),
  /** the narrowest first; the last has everybody in one */
  levels: Schema.Array(levelView),
  /** whether a conclusion can be contested in the stage it opens in; null while none is known */
  appeals: Schema.NullOr(Schema.Boolean),
  /** the publication that is open now, and would end when this one opens */
  replaces: Schema.NullOr(named),
  /** the last one people could see before it */
  previous: Schema.NullOr(named),
  /** how many have seen theirs; null while it is not there to be seen */
  seen: Schema.NullOr(Schema.Number),
})

/** a publication held against itself and against the record of the round */
const checked = {
  /** what is kept is what was taken */
  intact: Schema.Boolean,
  /** the questions and groups it was scored by are the ones on record */
  frame: Schema.Boolean,
  /** how many people come to something else when it is worked out again */
  differences: Schema.Number,
}

/** one decision, as it was and as it became */
const changeOf = <T, E>(value: Schema.Codec<T, E, never, never>) =>
  Schema.optional(Schema.Struct({ from: value, to: value }))

const eventView = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals([
    'made',
    'remade',
    'changed',
    'checked',
    'confirmed',
    'withdrawn',
    'ended',
  ]),
  actorName: Schema.NullOr(Schema.String),
  occurredAt: Schema.String,
  /** what a change was about */
  changes: Schema.Struct({
    name: changeOf(Schema.String),
    notes: changeOf(Schema.String),
    audience: changeOf(audienceShape),
    timing: changeOf(timing),
  }),
  /** the moment it was made as of, and how many people it was made of */
  asOf: Schema.NullOr(Schema.String),
  people: Schema.NullOr(Schema.Number),
  /** when it was to be seen, as it was confirmed */
  timing: Schema.NullOr(timing),
  /** why it was ended */
  reason: Schema.NullOr(Schema.String),
  /** what came of a check */
  check: Schema.NullOr(Schema.Struct(checked)),
})

const unitRow = Schema.Struct({
  id: Schema.String,
  parentId: Schema.NullOr(Schema.String),
  level: Schema.String,
  name: Schema.String,
  people: Schema.Number,
  mean: Schema.String,
  /** how many have not seen theirs; null while there is nothing to see */
  unseen: Schema.NullOr(Schema.Number),
})

/** how the total or a group lies in a unit, drawn over the range of everybody */
const lieView = Schema.Struct({
  id: Schema.NullOr(Schema.String),
  name: Schema.String,
  mean: Schema.String,
  median: Schema.String,
  deviation: Schema.String,
  lowest: Schema.String,
  highest: Schema.String,
  bins: Schema.Array(Schema.Number),
  /** the pieces its middle half begins and ends in, and its middle */
  at: Schema.Struct({ lower: Schema.Number, median: Schema.Number, upper: Schema.Number }),
  /** which pieces anybody else is in; null where they are everybody */
  beside: Schema.NullOr(Schema.Array(Schema.Boolean)),
})

/** somebody in a publication, as its administrator reads them */
const accountRow = Schema.Struct({
  participantId: Schema.String,
  displayName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  unit: Schema.NullOr(Schema.String),
  /** in the order of the levels of the answer */
  places: Schema.Array(Schema.NullOr(Schema.Number)),
  total: Schema.String,
  /** what each of the main groups came to, in their order */
  groups: Schema.Array(Schema.String),
  /** how far from what they came to in the one before; null where they were not in it */
  change: Schema.NullOr(Schema.String),
  seenAt: Schema.NullOr(Schema.String),
})

const accountsAsked = {
  unitId: Schema.optional(uuidInput),
  q: Schema.optional(boundedText(100)),
  only: Schema.optional(Schema.Literals(['moved', 'unseen'])),
  sort: Schema.optional(Schema.Literals(['rank', 'number', 'name', 'change', 'seen'])),
}

const sums = {
  /** whose results are not the same, and how many stand higher and lower for it */
  people: Schema.Number,
  up: Schema.Number,
  down: Schema.Number,
}
const ruleChange = Schema.Struct({
  kind: Schema.Literals([
    'item-added',
    'item-removed',
    'item-moved',
    'item-rescored',
    'group-added',
    'group-removed',
    'group-limited',
    'group-moved',
  ]),
  name: Schema.String,
  from: Schema.NullOr(Schema.String),
  to: Schema.NullOr(Schema.String),
})

const comparedRow = Schema.Struct({
  participantId: Schema.String,
  displayName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  unit: Schema.NullOr(Schema.String),
  kind: Schema.Literals(['joined', 'left', 'unscored', 'changed']),
  from: Schema.NullOr(Schema.String),
  to: Schema.NullOr(Schema.String),
  placeFrom: Schema.NullOr(Schema.Number),
  placeTo: Schema.NullOr(Schema.Number),
  items: Schema.Array(
    Schema.Struct({ title: Schema.String, from: Schema.String, to: Schema.String }),
  ),
})

const differenceView = Schema.Struct({
  participantId: Schema.String,
  displayName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  kind: Schema.Literals(['joined', 'left', 'unscored', 'changed']),
  from: Schema.NullOr(Schema.String),
  to: Schema.NullOr(Schema.String),
  /** what they came to is not the same, in all or in part */
  amounts: Schema.Boolean,
  /** the record it is worked out from is not the same */
  facts: Schema.Boolean,
})

const rounds = '/assessment/batches/:batchId/publications'
const one = '/assessment/publications/:publicationId'
const ofRound = Schema.Struct({ batchId: uuidInput })
const ofOne = Schema.Struct({ publicationId: uuidInput })
const known = [PublicationNotFound, AccessDenied] as const

export const managedEndpoints = [
  HttpApiEndpoint.get('listPublications', rounds, {
    params: ofRound,
    query: Schema.Struct(numberedPageQuery),
    success: Schema.Struct({
      ...numberedPageOf(publicationSummary).fields,
      /** the earliest moment the round can be shown as of; null while it is a draft */
      from: Schema.NullOr(Schema.String),
      timezone: Schema.String,
      stages: Schema.Array(stageView),
      /** an archived round has said all it will */
      canMake: Schema.Boolean,
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  // the ones that are on show for as long as a stage lasts, beside the stages
  HttpApiEndpoint.get('listFollowing', `${rounds}/following`, {
    params: ofRound,
    success: Schema.Struct({
      items: Schema.Array(
        Schema.Struct({ id: Schema.String, name: Schema.String, state, stageId: Schema.String }),
      ),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  /** the round from its beginning until now, to choose the moment a publication is taken of */
  HttpApiEndpoint.get('getMoments', `${rounds}/moments`, {
    params: ofRound,
    success: Schema.Struct({
      /** null while the round has not begun */
      span: Schema.NullOr(
        Schema.Struct({
          from: Schema.String,
          to: Schema.String,
          timezone: Schema.String,
          stages: Schema.Array(stageView),
          /** how many claims were being reviewed at each of these, in even steps */
          steps: Schema.Array(Schema.Struct({ at: Schema.String, reviewing: Schema.Number })),
        }),
      ),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  /** what a publication as of a moment would count and leave out; without one, as of now */
  HttpApiEndpoint.get('getMomentCounts', `${rounds}/moments/counts`, {
    params: ofRound,
    query: Schema.Struct({ at: Schema.optional(instant) }),
    success: Schema.Struct({
      people: Schema.Number,
      counted: Schema.Number,
      reviewing: Schema.Number,
      unsent: Schema.Number,
    }),
    error: [BatchNotFound, AccessDenied, MomentRefused],
  }).middleware(Authenticated),
  /** how many come to something else by now, which takes adding everybody up twice */
  HttpApiEndpoint.get('getMomentMoves', `${rounds}/moments/moves`, {
    params: ofRound,
    query: Schema.Struct({ at: instant }),
    success: Schema.Struct({ people: Schema.Number }),
    error: [BatchNotFound, AccessDenied, MomentRefused, ScoringUnavailable],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('makePublication', rounds, {
    params: ofRound,
    payload: Schema.Struct({
      name: trimmedName(100),
      /** null is now */
      asOf: Schema.NullOr(instant),
      /** another publication of the round, whose settings it begins with */
      like: Schema.NullOr(uuidInput),
    }),
    success: Schema.Struct({ publication: publicationDetail }),
    error: [
      BatchNotFound,
      AccessDenied,
      MomentRefused,
      PublicationNotFound,
      PublicationRefused,
      PublicationUnscored,
      ScoringUnavailable,
    ],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getPublication', one, {
    params: ofOne,
    success: Schema.Struct({
      publication: publicationDetail,
      /** the stages it could follow */
      stages: Schema.Array(stageView),
    }),
    error: known,
  }).middleware(Authenticated),
  /** takes a draft's copy again, in the place of the one it held */
  HttpApiEndpoint.put('remakePublication', `${one}/content`, {
    params: ofOne,
    payload: Schema.Struct({ asOf: Schema.NullOr(instant), contentHash: Schema.String }),
    success: Schema.Struct({ publication: publicationDetail }),
    error: [
      ...known,
      MomentRefused,
      PublicationRefused,
      PublicationChanged,
      PublicationUnscored,
      ScoringUnavailable,
    ],
  }).middleware(Authenticated),
  HttpApiEndpoint.patch('changePublication', one, {
    params: ofOne,
    payload: changed(
      {
        revision: Schema.Number,
        name: Schema.optional(trimmedName(100)),
        notes: Schema.optional(boundedText(5000)),
        audience: Schema.optional(audienceShape),
        timing: Schema.optional(timing),
      },
      ['name', 'notes', 'audience', 'timing'],
    ),
    success: Schema.Struct({ publication: publicationDetail }),
    error: [...known, PublicationRefused, PublicationChanged, BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('confirmPublication', `${one}/confirmation`, {
    params: ofOne,
    /** what was looked at: the copy, and what was decided about it */
    payload: Schema.Struct({ contentHash: Schema.String, revision: Schema.Number }),
    success: Schema.Struct({ publication: publicationDetail }),
    error: [...known, PublicationRefused, PublicationChanged, ScoringUnavailable],
  }).middleware(Authenticated),
  /** back to a draft, while nobody has seen it yet */
  HttpApiEndpoint.delete('withdrawPublication', `${one}/confirmation`, {
    params: ofOne,
    success: Schema.Struct({ publication: publicationDetail }),
    error: [...known, PublicationRefused],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('endPublication', `${one}/end`, {
    params: ofOne,
    payload: Schema.Struct({ reason: trimmedName(500) }),
    success: Schema.Struct({ publication: publicationDetail }),
    error: [...known, PublicationRefused],
  }).middleware(Authenticated),
  HttpApiEndpoint.delete('deletePublication', one, {
    params: ofOne,
    success: Schema.Struct({ ok: Schema.Literal(true) }),
    error: [...known, PublicationRefused],
  }).middleware(Authenticated),

  // ---- how it came out ----
  /** the units it can be read by, a unit before those in it; without words, as many as a menu holds */
  HttpApiEndpoint.get('listPublicationUnits', `${one}/units`, {
    params: ofOne,
    query: Schema.Struct({ q: Schema.optional(boundedText(100)) }),
    success: Schema.Struct({
      units: Schema.Array(unitRow),
      /** whether these are all there are */
      all: Schema.Boolean,
      /** the kind of unit its ring is divided into; null where there is nothing to divide */
      ring: Schema.NullOr(Schema.String),
    }),
    error: known,
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getPublicationResults', `${one}/results`, {
    params: ofOne,
    query: Schema.Struct({ unitId: Schema.optional(uuidInput) }),
    success: Schema.Struct({
      unit: Schema.NullOr(Schema.Struct({ ...named.fields, kind: Schema.NullOr(Schema.String) })),
      people: Schema.Number,
      /** the units in it, the widest kind first */
      holds: Schema.Array(Schema.Struct({ kind: Schema.String, units: Schema.Number })),
      rows: Schema.Array(lieView),
      seen: Schema.NullOr(Schema.Number),
    }),
    error: known,
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listPublicationAccounts', `${one}/accounts`, {
    params: ofOne,
    query: Schema.Struct({ ...numberedPageQuery, ...accountsAsked }),
    success: Schema.Struct({
      ...numberedPageOf(accountRow).fields,
      /** the kinds of unit everybody's places are told in, the widest first */
      levels: Schema.Array(
        Schema.Struct({ id: Schema.String, name: Schema.NullOr(Schema.String) }),
      ),
      /** how many of the unit come to something else than before, and have not seen theirs */
      moved: Schema.NullOr(Schema.Number),
      unseen: Schema.NullOr(Schema.Number),
    }),
    error: known,
  }).middleware(Authenticated),
  /** how many conclusions somebody contested while it was open; null where nobody could */
  HttpApiEndpoint.get('getPublicationAppeals', `${one}/accounts/:participantId/appeals`, {
    params: Schema.Struct({ publicationId: uuidInput, participantId: uuidInput }),
    success: Schema.Struct({ appeals: Schema.NullOr(Schema.Number) }),
    error: known,
  }).middleware(Authenticated),

  // ---- what to look over ----
  HttpApiEndpoint.get('getPublicationChecks', `${one}/checks`, {
    params: ofOne,
    success: Schema.Struct({
      uncounted: Schema.Struct({ reviewing: Schema.Number, unsent: Schema.Number }),
      ties: Schema.Struct({ people: Schema.Number, groups: Schema.Number }),
      previous: Schema.NullOr(
        Schema.Struct({ ...named.fields, ...sums, rules: Schema.Array(ruleChange) }),
      ),
      checked: Schema.NullOr(Schema.Struct({ at: Schema.String, fine: Schema.Boolean })),
    }),
    error: known,
  }).middleware(Authenticated),
  /** the same beside the round as it is now, which takes reading all of it */
  HttpApiEndpoint.get('getPublicationSince', `${one}/since`, {
    params: ofOne,
    success: Schema.Struct({
      ...sums,
      at: Schema.String,
      rules: Schema.Array(ruleChange),
    }),
    error: [...known, ScoringUnavailable],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listPublicationUncounted', `${one}/uncounted`, {
    params: ofOne,
    query: Schema.Struct(numberedPageQuery),
    success: numberedPageOf(
      Schema.Struct({
        entryId: Schema.String,
        displayName: Schema.String,
        unit: Schema.NullOr(Schema.String),
        itemTitle: Schema.String,
        status: Schema.Literals(['in_review', 'needs_revision', 'draft']),
        savedAt: Schema.NullOr(Schema.String),
      }),
    ),
    error: known,
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listPublicationTies', `${one}/ties`, {
    params: ofOne,
    query: Schema.Struct(numberedPageQuery),
    success: numberedPageOf(
      Schema.Struct({
        place: Schema.Number,
        total: Schema.String,
        people: Schema.Array(
          Schema.Struct({ name: Schema.String, unit: Schema.NullOr(Schema.String) }),
        ),
      }),
    ),
    error: known,
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listPublicationDifferences', `${one}/differences`, {
    params: ofOne,
    query: Schema.Struct({ ...numberedPageQuery, against: Schema.Literals(['previous', 'now']) }),
    success: numberedPageOf(comparedRow),
    error: [...known, ScoringUnavailable],
  }).middleware(Authenticated),
  /** works everything out again from the record of the round, and compares */
  HttpApiEndpoint.post('checkPublication', `${one}/check`, {
    params: ofOne,
    success: Schema.Struct({
      ...checked,
      /** the first of them */
      people: Schema.Array(differenceView),
    }),
    error: [...known, ScoringUnavailable],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listPublicationEvents', `${one}/events`, {
    params: ofOne,
    query: Schema.Struct(pageQuery),
    success: pageOf(eventView),
    error: [...known, BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('exportPublication', `${one}/exports`, {
    params: ofOne,
    payload: Schema.Struct({
      unitId: Schema.NullOr(uuidInput),
      unseen: Schema.Boolean,
      ranks: Schema.Boolean,
      numbers: Schema.Boolean,
      units: Schema.Boolean,
      groups: Schema.Boolean,
      items: Schema.Boolean,
      claims: Schema.Boolean,
      seen: Schema.Boolean,
      /** a sheet for each unit of this kind */
      split: Schema.NullOr(levelInput),
    }),
    success: HttpApiSchema.StreamUint8Array(),
    error: [...known, ExportTooLarge],
  }).middleware(Authenticated),
] as const
