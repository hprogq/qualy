import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'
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
import { accountView } from '@qualy/plugin-assessment/api/results'
import { BatchNotFound, MomentRefused, ScoringUnavailable } from '@qualy/plugin-assessment/errors'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  PublicationChanged,
  PublicationNotFound,
  PublicationRefused,
  PublicationUnscored,
} from './errors.ts'

// Two readers, and nothing shared between them but the names of things.
// Whoever publishes reads the whole copy and decides what is shown; whoever is
// in it reads their own result and as much of the others' as was decided.

/** a moment on the wire: an instant with its offset, read to the second */
const instant = Schema.String.check(
  Schema.isMaxLength(40),
  Schema.makeFilter(
    (value) =>
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(value) &&
      !Number.isNaN(Date.parse(value)),
    { identifier: 'Instant', description: 'an instant with its offset' },
  ),
)

const timing = Schema.Union([
  /** open for as long as a stage of the round is */
  Schema.Struct({ kind: Schema.Literal('stage'), stageId: uuidInput }),
  /** null opens on confirmation, and closes when somebody says so */
  Schema.Struct({
    kind: Schema.Literal('times'),
    opensAt: Schema.NullOr(instant),
    closesAt: Schema.NullOr(instant),
  }),
])

export const audienceShape = Schema.Struct({
  others: Schema.Literals(['none', 'total', 'groups', 'items']),
  items: Schema.Array(uuidInput).check(Schema.isMaxLength(500)),
  within: Schema.NullOr(uuidInput),
  ranks: Schema.Boolean,
  rankWithin: Schema.NullOr(uuidInput),
  ties: Schema.Array(uuidInput).check(Schema.isMaxLength(20)),
})

const state = Schema.Literals(['draft', 'scheduled', 'open', 'ended'])
const closedBy = Schema.NullOr(Schema.Literals(['time', 'stage', 'hand', 'next']))

const stageView = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  startsAt: Schema.NullOr(Schema.String),
  endsAt: Schema.NullOr(Schema.String),
})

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

const named = Schema.Struct({ id: Schema.String, name: Schema.String })

const roundView = Schema.Struct({
  name: Schema.String,
  timezone: Schema.String,
  materialRange: Schema.String,
  groups: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      parentId: Schema.NullOr(Schema.String),
      name: Schema.String,
      cap: Schema.NullOr(Schema.String),
      floor: Schema.NullOr(Schema.String),
      order: Schema.Number,
    }),
  ),
  items: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      title: Schema.String,
      type: Schema.String,
      status: Schema.Literals(['active', 'voided']),
      groupId: Schema.String,
      order: Schema.Number,
      revisionId: Schema.String,
      revisionNo: Schema.Number,
      channels: Schema.Array(Schema.Literals(['participant', 'administrative'])),
    }),
  ),
  unitTypes: Schema.Array(named),
})

const figures = Schema.Struct({
  people: Schema.Number,
  highest: Schema.String,
  lowest: Schema.String,
  mean: Schema.String,
  median: Schema.String,
  zero: Schema.Number,
  capped: Schema.Number,
  claims: Schema.Struct({
    counted: Schema.Number,
    uncounted: Schema.Number,
    undecided: Schema.Number,
    unsent: Schema.Number,
  }),
  spread: Schema.Array(
    Schema.Struct({ from: Schema.String, to: Schema.String, people: Schema.Number }),
  ),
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
  round: roundView,
  figures,
  /** whether a conclusion can be contested in the stage it opens in; null while none is known */
  appeals: Schema.NullOr(Schema.Boolean),
  /** the publication that is open now, and would end when this one opens */
  replaces: Schema.NullOr(named),
})

const unitView = Schema.Struct({
  id: Schema.String,
  typeId: Schema.String,
  name: Schema.String,
})
const rankView = Schema.NullOr(Schema.Struct({ place: Schema.Number, of: Schema.Number }))

/** somebody in a publication, as its administrator reads them */
const accountRow = Schema.Struct({
  participantId: Schema.String,
  displayName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  /** their own unit first, up to the topmost */
  units: Schema.Array(unitView),
  total: Schema.String,
  rank: rankView,
  /** what each of the round's main groups came to, in its order */
  groups: Schema.Array(Schema.Struct({ id: Schema.String, value: Schema.String })),
})

/**
 * An account and what its lines are read against: the questions and the
 * claims, each in the version it was worked out from.
 */
const ledger = {
  account: accountView,
  items: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      title: Schema.String,
      itemType: Schema.String,
      status: Schema.Literals(['active', 'voided']),
      scoreGroupId: Schema.String,
      sortOrder: Schema.Number,
      currentRevision: Schema.Struct({
        id: Schema.String,
        entryChannels: Schema.Array(Schema.Literals(['participant', 'administrative'])),
        formConfig: Schema.Unknown,
        displayConfig: Schema.Unknown,
        scoringConfig: Schema.Unknown,
      }),
    }),
  ),
  claims: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      itemId: Schema.String,
      source: Schema.String,
      status: Schema.String,
      createdAt: Schema.String,
      currentRevision: Schema.NullOr(
        Schema.Struct({ id: Schema.String, payload: Schema.Unknown, createdAt: Schema.String }),
      ),
      recognition: Schema.NullOr(Schema.Struct({ id: Schema.String, createdAt: Schema.String })),
      /** what its determination is worth by itself */
      worth: Schema.NullOr(Schema.String),
    }),
  ),
}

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
  /** the moment it was made as of */
  asOf: Schema.NullOr(Schema.String),
  /** why it was ended */
  reason: Schema.NullOr(Schema.String),
  /** what came of a check */
  check: Schema.NullOr(Schema.Struct(checked)),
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
const search = Schema.optional(boundedText(100))

const managed = [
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
  HttpApiEndpoint.post('makePublication', rounds, {
    params: ofRound,
    payload: Schema.Struct({
      name: trimmedName(100),
      /** null is now */
      asOf: Schema.NullOr(instant),
    }),
    success: Schema.Struct({ publication: publicationDetail }),
    error: [
      BatchNotFound,
      AccessDenied,
      MomentRefused,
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
    error: [PublicationNotFound, AccessDenied],
  }).middleware(Authenticated),
  /** takes a draft's copy again, in the place of the one it held */
  HttpApiEndpoint.put('remakePublication', `${one}/content`, {
    params: ofOne,
    payload: Schema.Struct({ asOf: Schema.NullOr(instant), contentHash: Schema.String }),
    success: Schema.Struct({ publication: publicationDetail }),
    error: [
      PublicationNotFound,
      AccessDenied,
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
    error: [PublicationNotFound, AccessDenied, PublicationRefused, PublicationChanged, BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('confirmPublication', `${one}/confirmation`, {
    params: ofOne,
    /** what was looked at: the copy, and what was decided about it */
    payload: Schema.Struct({ contentHash: Schema.String, revision: Schema.Number }),
    success: Schema.Struct({ publication: publicationDetail }),
    error: [
      PublicationNotFound,
      AccessDenied,
      PublicationRefused,
      PublicationChanged,
      ScoringUnavailable,
    ],
  }).middleware(Authenticated),
  /** back to a draft, while nobody has seen it yet */
  HttpApiEndpoint.delete('withdrawPublication', `${one}/confirmation`, {
    params: ofOne,
    success: Schema.Struct({ publication: publicationDetail }),
    error: [PublicationNotFound, AccessDenied, PublicationRefused],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('endPublication', `${one}/end`, {
    params: ofOne,
    payload: Schema.Struct({ reason: trimmedName(500) }),
    success: Schema.Struct({ publication: publicationDetail }),
    error: [PublicationNotFound, AccessDenied, PublicationRefused],
  }).middleware(Authenticated),
  HttpApiEndpoint.delete('deletePublication', one, {
    params: ofOne,
    success: Schema.Struct({ ok: Schema.Literal(true) }),
    error: [PublicationNotFound, AccessDenied, PublicationRefused],
  }).middleware(Authenticated),
  /** works everything out again from the record of the round, and compares */
  HttpApiEndpoint.post('checkPublication', `${one}/check`, {
    params: ofOne,
    success: Schema.Struct({
      ...checked,
      /** the first of them */
      people: Schema.Array(differenceView),
    }),
    error: [PublicationNotFound, AccessDenied, ScoringUnavailable],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listPublicationAccounts', `${one}/accounts`, {
    params: ofOne,
    query: Schema.Struct({
      ...numberedPageQuery,
      q: search,
      unitId: Schema.optional(uuidInput),
      sort: Schema.optional(Schema.Literals(['rank', 'name'])),
    }),
    success: Schema.Struct({
      ...numberedPageOf(accountRow).fields,
      /** the units somebody in it stands in, to narrow the list by */
      units: Schema.Array(Schema.Struct({ ...unitView.fields, people: Schema.Number })),
    }),
    error: [PublicationNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getPublicationAccount', `${one}/accounts/:participantId`, {
    params: Schema.Struct({ publicationId: uuidInput, participantId: uuidInput }),
    success: Schema.Struct({
      ...accountRow.fields,
      ...ledger,
    }),
    error: [PublicationNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listPublicationDifferences', `${one}/differences`, {
    params: ofOne,
    query: Schema.Struct({
      ...numberedPageQuery,
      /** another publication of the round; without one, the round as it is now */
      against: Schema.optional(uuidInput),
    }),
    success: Schema.Struct({
      ...numberedPageOf(differenceView).fields,
      /** when the other side was taken */
      at: Schema.String,
      /** whether both were asked and added up by the same rules */
      frame: Schema.Boolean,
    }),
    error: [PublicationNotFound, AccessDenied, ScoringUnavailable],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listPublicationEvents', `${one}/events`, {
    params: ofOne,
    query: Schema.Struct(pageQuery),
    success: pageOf(eventView),
    error: [PublicationNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
] as const

/** what one person may see of another */
const otherRow = Schema.Struct({
  id: Schema.String,
  displayName: Schema.String,
  /** the end of their number, where two people of one unit share a name */
  tag: Schema.NullOr(Schema.String),
  units: Schema.Array(Schema.String),
  self: Schema.Boolean,
  total: Schema.String,
  rank: rankView,
  /** in the order of `columns`, and empty where only totals are shown */
  values: Schema.Array(Schema.NullOr(Schema.String)),
})

/** set by whoever may publish, to read the page as one of the people in it */
const asSomebody = { as: Schema.optional(uuidInput) }

const read = [
  HttpApiEndpoint.get('listMyPublications', `${rounds}/mine`, {
    params: ofRound,
    success: Schema.Struct({
      timezone: Schema.String,
      publications: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          state: Schema.Literals(['scheduled', 'open', 'ended']),
          opensAt: Schema.NullOr(Schema.String),
          closesAt: Schema.NullOr(Schema.String),
        }),
      ),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getMyPublication', `${one}/mine`, {
    params: ofOne,
    query: Schema.Struct(asSomebody),
    success: Schema.Struct({
      id: Schema.String,
      batchId: Schema.String,
      name: Schema.String,
      notes: Schema.String,
      state,
      timezone: Schema.String,
      asOf: Schema.String,
      opensAt: Schema.NullOr(Schema.String),
      closesAt: Schema.NullOr(Schema.String),
      closedBy,
      endReason: Schema.NullOr(Schema.String),
      people: Schema.Number,
      /** whether a conclusion can be contested right now */
      appeals: Schema.Boolean,
      /** how far others can be read now, and within which kind of unit */
      others: Schema.Struct({
        shown: Schema.Literals(['none', 'total', 'groups', 'items']),
        within: Schema.NullOr(Schema.String),
      }),
      /** the reader's own; null when the round did not have them at that moment */
      mine: Schema.NullOr(
        Schema.Struct({
          displayName: Schema.String,
          businessNo: Schema.NullOr(Schema.String),
          units: Schema.Array(unitView),
          rank: rankView,
          /** the unit of theirs their place is counted within; null across the whole round */
          rankWithin: Schema.NullOr(named),
          /** what they came to in the publication before this one */
          previous: Schema.NullOr(Schema.Struct({ name: Schema.String, total: Schema.String })),
          ...ledger,
          /** their claims that are not what they were at that moment */
          since: Schema.Array(
            Schema.Struct({
              entryId: Schema.String,
              itemTitle: Schema.String,
              was: Schema.NullOr(Schema.String),
              is: Schema.String,
              redetermined: Schema.Boolean,
            }),
          ),
        }),
      ),
    }),
    error: [PublicationNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listPublicationPeople', `${one}/people`, {
    params: ofOne,
    query: Schema.Struct({
      ...numberedPageQuery,
      ...asSomebody,
      q: search,
      /** narrows what may be seen anyway to the people of one unit */
      unitId: Schema.optional(uuidInput),
    }),
    success: Schema.Struct({
      ...numberedPageOf(otherRow).fields,
      columns: Schema.Array(named),
      ranked: Schema.Boolean,
      /** the kind of unit places are counted within; null across the whole round */
      rankedWithin: Schema.NullOr(Schema.String),
      /** the unit this list is of; null for the whole round */
      within: Schema.NullOr(Schema.String),
    }),
    error: [PublicationNotFound, AccessDenied],
  }).middleware(Authenticated),
] as const

export const publicationApiGroup = HttpApiGroup.make('assessmentPublication').add(
  ...managed,
  ...read,
)
