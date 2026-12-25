import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiSchema } from 'effect/http-api'
import {
  BadRequest,
  boundedText,
  numberedPageOf,
  numberedPageQuery,
  pageOf,
  pageQuery,
  uuidInput,
} from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  BatchNotFound,
  BatchReadOnly,
  ExportTooLarge,
  ParticipantInvalid,
  ParticipantNotFound,
  ParticipantPlacementChanged,
  RosterChangeNotFound,
  RosterSelectionChanged,
  ScoringAccountTooLarge,
  ScoringUnavailable,
} from '../errors.ts'
import { MOVED_AS, NOWHERE, PARTICIPANT_EVENT_KINDS } from '../roster/kinds.ts'
import { columnFacts, placeInList } from './claims-table.ts'
import { participantEntryView } from './entries.ts'
import {
  MAX_DECIDED,
  MAX_NUMBERS_LISTED,
  MAX_NUMBERS_PASTED,
  MAX_NUMBERS_TEXT,
  MAX_READMITTED,
} from './limits.ts'
import { myResultView } from './results.ts'
import { idList, idListUpTo, idsUpTo, lineageStep } from './shared.ts'

// The people a round is about.

/** one unit of the organization as this round froze it, live wording */
const rosterUnitView = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  sortOrder: Schema.optional(Schema.Number),
  parentId: Schema.NullOr(Schema.String),
  /** the unit's kind, named in the response's `orgTypes` */
  orgTypeId: Schema.String,
})

const participantView = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  displayName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  userTypeId: Schema.String,
  anchorNodeId: Schema.String,
  anchorPath: Schema.String,
  anchorLineage: Schema.Array(lineageStep),
  status: Schema.Literals(['active', 'excluded']),
  includedAt: Schema.String,
  excludedAt: Schema.NullOr(Schema.String),
})

/** somebody the reader could put on the roster, and whether they are on it */
const participantCandidateView = Schema.Struct({
  userId: Schema.String,
  displayName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  userTypeName: Schema.NullOr(Schema.String),
  /** the unit they stand at, one the reader manages; the scope options name it */
  orgNodeId: Schema.String,
  /** on the roster now, taken off it, or never on it */
  roster: Schema.NullOr(Schema.Literals(['active', 'excluded'])),
})

/**
 * A placement as a reader may be told it: the units from the root down, each
 * named only where the reader's own management reaches, and the kind of
 * person. A unit beyond that reach is there by id with no name.
 */
const placementView = Schema.Struct({
  units: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.NullOr(Schema.String) })),
  userType: Schema.Struct({ id: Schema.String, name: Schema.NullOr(Schema.String) }),
})

/** what became of somebody, as the list of them is narrowed by it */
const movedAs = Schema.Literals(MOVED_AS)

/** one member the organization has elsewhere than the round does */
const placementDifferenceView = Schema.Struct({
  participantId: Schema.String,
  displayName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  kind: movedAs,
  /** why there is nothing to sync to, for somebody the organization has nowhere */
  unavailable: Schema.NullOr(Schema.Literals(NOWHERE)),
  /** what differs, all of it: somebody can move and change kind at once */
  changes: Schema.Array(Schema.Literals(['placement', 'ancestry', 'user-type'])),
  /** where this round has them */
  frozen: placementView,
  /** where the organization has them; null when there is nowhere, or it is beyond the reader */
  current: Schema.NullOr(placementView),
  /** whether this reader may take the organization's placement into the round */
  canSync: Schema.Boolean,
  /**
   * How many questions taking in the organization's placement would close
   * to them: the ones whose ordinary route finds them where the round has
   * them and nowhere there. A question closed to them from either place is
   * not counted. Null where there is no placement shown to take.
   */
  closedBySync: Schema.NullOr(Schema.Number),
  /** what a decision about them carries back */
  observedFingerprint: Schema.String,
})

/** what a sync took into the round, by the one thing that differed the most */
const placementMove = Schema.Struct({
  what: Schema.Literals(['unit', 'above', 'type']),
  from: Schema.NullOr(Schema.String),
  to: Schema.NullOr(Schema.String),
})

/** the acts a roster comes about by */
const rosterActs = Schema.Literals(PARTICIPANT_EVENT_KINDS)

/** how many claims somebody handed in, and how those stand */
const claimsFiled = Schema.Struct({
  all: Schema.Number,
  /** nobody can judge it at the moment */
  stuck: Schema.Number,
  /** its owner has to do something first */
  owner: Schema.Number,
  review: Schema.Number,
  refused: Schema.Number,
  settled: Schema.Number,
})

/** what every line about somebody says, whichever list it stands in */
const personLine = {
  participantId: Schema.String,
  userId: Schema.String,
  name: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  joinedAt: Schema.String,
  claims: claimsFiled,
  lastAt: Schema.NullOr(Schema.String),
  /** when the first of what waits for them runs out */
  dueAt: Schema.NullOr(Schema.String),
  /** since when the first of what waits for a reviewer has */
  waitingSince: Schema.NullOr(Schema.String),
}

/** a business number, as the list somebody pasted has it */
const pastedNumber = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64))
const numbersUpTo = (most: number) => Schema.Array(pastedNumber).check(Schema.isMaxLength(most))
/** the same as an address holds them: one after another, a comma between two */
const numbersQuery = Schema.String.check(
  Schema.isMaxLength(MAX_NUMBERS_TEXT),
  Schema.isPattern(new RegExp(`^[^,]{1,64}(,[^,]{1,64}){0,${String(MAX_NUMBERS_LISTED - 1)}}$`)),
)

/** the people somebody looks for, as an address says it */
const soughtQuery = {
  /** the people of a unit, and of every unit the round has below it */
  unitId: Schema.optional(uuidInput),
  /** a name, a number, or what a unit is called */
  search: Schema.optional(boundedText(200)),
}

/** some people by name, or everybody a list finds but a few of them */
const whom = Schema.Union([
  Schema.Struct({ participantIds: idsUpTo(2000) }),
  Schema.Struct({
    matching: Schema.Struct({
      ...soughtQuery,
      numbers: Schema.optional(numbersUpTo(MAX_NUMBERS_LISTED)),
      filter: Schema.optional(boundedText(4000)),
    }),
    except: Schema.optional(idsUpTo(2000)),
  }),
])

/** a unit as it is read down a page, with the people who stand at it, and everybody below it too */
const stoodUnit = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  parentId: Schema.NullOr(Schema.String),
  many: Schema.Number,
  within: Schema.Number,
})

const candidate = Schema.Struct({
  userId: Schema.String,
  name: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  unitId: Schema.String,
  unitName: Schema.String,
  userTypeId: Schema.String,
  stands: Schema.Literals(['free', 'gone', 'inside']),
  removedAt: Schema.NullOr(Schema.String),
  reason: Schema.NullOr(Schema.String),
})
const candidates = Schema.Struct({ people: Schema.Array(candidate), many: Schema.Number })

const actPerson = Schema.Struct({
  participantId: Schema.String,
  name: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  unitName: Schema.NullOr(Schema.String),
  onRoster: Schema.Boolean,
})

const reasonGiven = Schema.optional(boundedText(500))

export const rosterEndpoints = [
  HttpApiEndpoint.get('listParticipants', '/assessment/batches/:batchId/participants', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({
      ...pageQuery,
      status: Schema.optional(Schema.Literals(['active', 'excluded'])),
      /** a name or a business number; matched in sql, so the walk holds */
      q: Schema.optional(boundedText(100)),
      /** narrowed to the people this round admitted from these units */
      orgNodeIds: Schema.optional(idList),
      /** that unit only, or everything under it; under it when absent */
      orgScope: Schema.optional(Schema.Literals(['self', 'subtree'])),
      /** the kind of person this round froze them as, not what they are now */
      userTypeId: Schema.optional(uuidInput),
    }),
    success: pageOf(participantView),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  /**
   * People the reader could put on this roster, from their own authority to
   * run rounds rather than from the directory: who may be added is who this
   * reader manages, so that is the list, whether or not they may also read
   * the directory. Bringing somebody onto the round's staff looks for them
   * among the same people; what they may be made there is `staffOptions`'s
   * answer, pair by pair.
   */
  HttpApiEndpoint.get(
    'listParticipantCandidates',
    '/assessment/batches/:batchId/participant-candidates',
    {
      params: Schema.Struct({ batchId: uuidInput }),
      query: Schema.Struct({
        ...numberedPageQuery,
        q: Schema.optional(boundedText(100)),
        /** standing at this unit, or anywhere under it */
        orgNodeId: Schema.optional(uuidInput),
        orgScope: Schema.optional(Schema.Literals(['self', 'subtree'])),
        userTypeId: Schema.optional(uuidInput),
      }),
      success: numberedPageOf(participantCandidateView),
      error: [BatchNotFound, AccessDenied],
    },
  ).middleware(Authenticated),
  /**
   * The units this round's people were admitted from, as it froze them.
   *
   * A tree to find people in, not the organization itself: it holds only
   * what appears in some participant's frozen lineage, so it answers "where
   * are this round's people" rather than "what does the university look
   * like today". Names come from the live nodes, because a renamed
   * department should read as its new name. The kinds of people come
   * with them, off the same members, as the round froze them.
   */
  HttpApiEndpoint.get('listRosterUnits', '/assessment/batches/:batchId/roster-units', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({
      userTypeId: Schema.optional(uuidInput),
      /**
       * Whose members: the record page's (the people this reader may
       * record on or re-determine over) when absent, the results page's
       * (the people whose accounts this reader may open - the same people,
       * since recording opens the accounts it covers), or the people an
       * administrative finding by this reader would reach (`recordable`:
       * recording authority alone), so a tree never holds a unit its own
       * list, or its own act, passes over.
       */
      reading: Schema.optional(Schema.Literals(['record', 'accounts', 'recordable'])),
      /** members on the roster now when absent; taken off it; or both */
      status: Schema.optional(Schema.Literals(['active', 'excluded', 'all'])),
    }),
    success: Schema.Struct({
      units: Schema.Array(rosterUnitView),
      /** the kinds of those units, named, so a picker can narrow by kind */
      orgTypes: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
      userTypes: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
    }),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  /** what stands beside the roster before anybody is looked for: how many there are, and where */
  HttpApiEndpoint.get('getRoster', '/assessment/batches/:batchId/roster', {
    params: Schema.Struct({ batchId: uuidInput }),
    success: Schema.Struct({
      /** there are claims and points to speak of */
      begun: Schema.Boolean,
      people: Schema.Number,
      units: Schema.Array(stoodUnit),
      types: Schema.Array(
        Schema.Struct({ id: Schema.String, name: Schema.String, many: Schema.Number }),
      ),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  /**
   * The people on the roster, a numbered page at a time: who they are, how
   * far what they handed in has got, and what they come to.
   *
   * The same doors as opening one of them (roster administration, or
   * viewing all claims, re-determining or recording over the people it
   * covers), so everybody listed here opens.
   */
  HttpApiEndpoint.get('listRoster', '/assessment/batches/:batchId/roster/people', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({
      ...numberedPageQuery,
      ...soughtQuery,
      numbers: Schema.optional(numbersQuery),
      /** the columns narrowed, as a json object by their keys (claims-table/columns.ts) */
      filter: Schema.optional(boundedText(4000)),
      /** the column they are put in order by, the largest first where it begins with a minus */
      sort: Schema.optional(boundedText(128)),
      /** the page this person is on, and who stands before and after them */
      focus: Schema.optional(uuidInput),
    }),
    success: Schema.Struct({
      items: Schema.Array(
        Schema.Struct({
          ...personLine,
          unitId: Schema.String,
          unitName: Schema.NullOr(Schema.String),
          userTypeId: Schema.String,
          /** the organization has them elsewhere by now; told only to whoever runs the round */
          moved: Schema.Boolean,
          /** null while nobody can say */
          total: Schema.NullOr(Schema.String),
          /** what each of `groups` came to, in their order */
          points: Schema.NullOr(Schema.Array(Schema.String)),
        }),
      ),
      total: Schema.Number,
      page: Schema.Number,
      pageSize: Schema.Number,
      facts: Schema.Array(columnFacts),
      /** where the people looked for stand, whichever unit is chosen */
      units: Schema.Array(stoodUnit),
      firstId: Schema.NullOr(Schema.String),
      at: placeInList,
      /** the groups the round's points are told by */
      groups: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          cap: Schema.NullOr(Schema.String),
        }),
      ),
      /** as of when everybody was scored; null while nobody has been yet */
      scoredAt: Schema.NullOr(Schema.String),
      /** newer scores are being worked out */
      scoring: Schema.Boolean,
      /** the numbers looked for that are nobody's on the roster, with as much of why as may be told */
      missing: Schema.Array(
        Schema.Struct({
          number: Schema.String,
          name: Schema.NullOr(Schema.String),
          removedAt: Schema.NullOr(Schema.String),
          unitName: Schema.NullOr(Schema.String),
        }),
      ),
    }),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  /**
   * How many of the people looked for the organization has elsewhere by now,
   * told only to whoever runs the round, and how many were taken off.
   */
  HttpApiEndpoint.get('countBesideRoster', '/assessment/batches/:batchId/roster/counts', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct(soughtQuery),
    success: Schema.Struct({ moved: Schema.NullOr(Schema.Number), removed: Schema.Number }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listRemovedParticipants', '/assessment/batches/:batchId/roster/removed', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({ ...numberedPageQuery, ...soughtQuery }),
    success: numberedPageOf(
      Schema.Struct({
        participantId: Schema.String,
        name: Schema.String,
        businessNo: Schema.NullOr(Schema.String),
        unitName: Schema.NullOr(Schema.String),
        removedAt: Schema.String,
        byName: Schema.NullOr(Schema.String),
        reason: Schema.NullOr(Schema.String),
        /** how many claims they handed in */
        claims: Schema.Number,
      }),
    ),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  // What was done to the roster, one line for each act.
  HttpApiEndpoint.get('listRosterChanges', '/assessment/batches/:batchId/roster/changes', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({ ...pageQuery, ...soughtQuery }),
    success: pageOf(
      Schema.Struct({
        id: Schema.String,
        kind: rosterActs,
        at: Schema.String,
        byName: Schema.NullOr(Schema.String),
        reason: Schema.NullOr(Schema.String),
        many: Schema.Number,
        /** the units somebody named, where people were added by unit */
        units: Schema.NullOr(Schema.Array(Schema.String)),
        /** what a sync of one person took into the round */
        move: Schema.NullOr(placementMove),
        /** the first few of them */
        people: Schema.Array(actPerson),
      }),
    ),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getRosterChange', '/assessment/batches/:batchId/roster/changes/:changeId', {
    params: Schema.Struct({ batchId: uuidInput, changeId: uuidInput }),
    query: Schema.Struct(soughtQuery),
    success: Schema.Struct({
      many: Schema.Number,
      /** the first of them, by number */
      people: Schema.Array(actPerson),
    }),
    error: [BatchNotFound, RosterChangeNotFound, AccessDenied],
  }).middleware(Authenticated),
  // Where the people who could still be put on the roster are, from the
  // reader's own authority to run rounds rather than from the directory.
  HttpApiEndpoint.get('getRosterSources', '/assessment/batches/:batchId/roster/sources', {
    params: Schema.Struct({ batchId: uuidInput }),
    success: Schema.Struct({
      units: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          parentId: Schema.NullOr(Schema.String),
          /** whoever stands at it itself, kind by kind: never on the roster, taken off it, on it */
          people: Schema.Array(
            Schema.Struct({
              userTypeId: Schema.String,
              free: Schema.Number,
              gone: Schema.Number,
              inside: Schema.Number,
            }),
          ),
          /** how much of what the round asks could not be handed in from here */
          shut: Schema.Literals(['none', 'some', 'all']),
        }),
      ),
      types: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          /** an account of the system's own, whom no round is for */
          system: Schema.Boolean,
        }),
      ),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('findCandidates', '/assessment/batches/:batchId/roster/candidates', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({ ...soughtQuery, userTypeIds: Schema.optional(idListUpTo(50)) }),
    success: Schema.Struct({ free: candidates, gone: candidates, inside: candidates }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  // a pasted list may be longer than an address: asked for, and changes nothing
  HttpApiEndpoint.post('findCandidatesByNumber', '/assessment/batches/:batchId/roster/candidates', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: Schema.Struct({ numbers: numbersUpTo(MAX_NUMBERS_PASTED) }),
    success: Schema.Struct({
      people: Schema.Array(candidate),
      /** the numbers nobody they manage has */
      missing: Schema.Array(Schema.String),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  // One way in, whether people are named by their unit or themselves, and
  // whether or not they were on the roster before.
  HttpApiEndpoint.post('addParticipants', '/assessment/batches/:batchId/participants', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: Schema.Struct({
      /** everybody of these kinds at these units the roster has never had */
      units: Schema.optional(
        Schema.Array(Schema.Struct({ unitId: uuidInput, whole: Schema.Boolean })).check(
          Schema.isMaxLength(5000),
        ),
      ),
      userTypeIds: Schema.optional(idsUpTo(50)),
      except: Schema.optional(idsUpTo(5000)),
      userIds: Schema.optional(idsUpTo(5000)),
    }),
    success: Schema.Struct({ added: Schema.Number, readmitted: Schema.Number }),
    error: [BatchNotFound, BatchReadOnly, ParticipantInvalid, AccessDenied],
  }).middleware(Authenticated),
  // whom a removal is about and what it ends, before anybody is taken off
  HttpApiEndpoint.post('previewRemoval', '/assessment/batches/:batchId/roster/removal-previews', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: Schema.Struct({ whom }),
    success: Schema.Struct({
      people: Schema.Number,
      /** which people that is, for the removal to say it is still about them */
      stamp: Schema.String,
      /** first reviews that end, each claim becoming a draft again */
      drafts: Schema.Number,
      /** appeals and second looks that end, each claim keeping its conclusion */
      held: Schema.Number,
      /** decided claims, which stay and count no more */
      decided: Schema.Number,
    }),
    error: [BatchNotFound, ParticipantNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // taking somebody out keeps the row and everything hanging off it
  HttpApiEndpoint.post('removeParticipants', '/assessment/batches/:batchId/roster/removals', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: Schema.Struct({
      whom,
      /** the people it was confirmed about; to be said wherever a list is what finds them */
      stamp: Schema.optional(boundedText(64)),
      reason: reasonGiven,
    }),
    success: Schema.Struct({ removed: Schema.Number }),
    error: [
      BatchNotFound,
      BatchReadOnly,
      ParticipantNotFound,
      RosterSelectionChanged,
      AccessDenied,
      BadRequest,
    ],
  }).middleware(Authenticated),
  // each of them comes back as they stand in the organization now, or is said to be unable to
  HttpApiEndpoint.post('readmitParticipants', '/assessment/batches/:batchId/roster/readmissions', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: Schema.Struct({ participantIds: idsUpTo(MAX_READMITTED), reason: reasonGiven }),
    success: Schema.Struct({
      readmitted: Schema.Number,
      refused: Schema.Array(Schema.Struct({ participantId: Schema.String, why: Schema.String })),
    }),
    error: [BatchNotFound, BatchReadOnly, AccessDenied],
  }).middleware(Authenticated),
  // A copy of the roster as a workbook, or as one for each unit in an
  // archive. That one was taken is written down (§18).
  HttpApiEndpoint.post('exportRoster', '/assessment/batches/:batchId/roster/exports', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: Schema.Struct({
      whom: Schema.Union([whom, Schema.Struct({ unitIds: idsUpTo(5000) })]),
      /** besides who and where they are */
      points: Schema.Boolean,
      items: Schema.Boolean,
      claims: Schema.Boolean,
      split: Schema.Literals(['one', 'above', 'unit', 'files']),
      order: Schema.Literals(['unit', 'total']),
    }),
    success: HttpApiSchema.StreamUint8Array(),
    error: [BatchNotFound, AccessDenied, BadRequest, ExportTooLarge],
  }).middleware(Authenticated),
  // Where the organization now has members somewhere other than the round
  // does. Derived on read and never applied by itself: the round moves
  // only when somebody decides to (§32.86).
  HttpApiEndpoint.get(
    'listParticipantPlacements',
    '/assessment/batches/:batchId/participant-placements',
    {
      params: Schema.Struct({ batchId: uuidInput }),
      query: Schema.Struct({
        ...numberedPageQuery,
        ...soughtQuery,
        kind: Schema.optional(movedAs),
      }),
      success: Schema.Struct({
        ...numberedPageOf(placementDifferenceView).fields,
        /** how many of each kind there are, whichever kind is asked for */
        kinds: Schema.Array(Schema.Struct({ kind: movedAs, many: Schema.Number })),
      }),
      error: [BatchNotFound, AccessDenied],
    },
  ).middleware(Authenticated),
  // A decision per member, all of them or none: sync takes the placement
  // that was shown, keep leaves the round's and records that it was shown.
  // The placement itself is never sent - the server reads it again - and
  // the fingerprint makes sure it is still the one that was looked at.
  HttpApiEndpoint.patch(
    'reconcileParticipantPlacements',
    '/assessment/batches/:batchId/participant-placements',
    {
      params: Schema.Struct({ batchId: uuidInput }),
      payload: Schema.Struct({
        decisions: Schema.Array(
          Schema.Struct({
            participantId: uuidInput,
            observedFingerprint: Schema.String.check(Schema.isMaxLength(64)),
            decision: Schema.Literals(['sync', 'keep']),
          }),
        ).check(Schema.isMinLength(1), Schema.isMaxLength(MAX_DECIDED)),
        reason: reasonGiven,
      }),
      success: Schema.Struct({ synced: Schema.Number, kept: Schema.Number }),
      error: [
        BatchNotFound,
        BatchReadOnly,
        ParticipantNotFound,
        ParticipantInvalid,
        ParticipantPlacementChanged,
        AccessDenied,
      ],
    },
  ).middleware(Authenticated),
  /**
   * Everything the roster says of one person, also after they were taken off
   * it: an account is addressable, and an address has to be readable without
   * walking the roster to the page they happen to be on. The door is the one
   * the list itself is behind.
   */
  HttpApiEndpoint.get(
    'getParticipant',
    '/assessment/batches/:batchId/participants/:participantId',
    {
      params: Schema.Struct({ batchId: uuidInput, participantId: uuidInput }),
      success: Schema.Struct({
        ...personLine,
        /** the units they stand under, from the root down to their own */
        units: Schema.Array(
          Schema.Struct({ id: Schema.String, name: Schema.NullOr(Schema.String) }),
        ),
        userType: Schema.Struct({ id: Schema.String, name: Schema.NullOr(Schema.String) }),
        /** null while they are on the roster */
        removed: Schema.NullOr(
          Schema.Struct({
            at: Schema.String,
            byName: Schema.NullOr(Schema.String),
            reason: Schema.NullOr(Schema.String),
          }),
        ),
        /**
         * Whether this reader opens the person's claims (administering the
         * roster, viewing all claims or re-determining over them), or reads
         * their account alone (recording over them).
         */
        opensClaims: Schema.Boolean,
        /** where the organization has them by now, for whoever runs the round to decide about */
        moved: Schema.NullOr(placementDifferenceView),
        /** who may judge each claim of theirs that waits for a reviewer */
        reviewers: Schema.Array(
          Schema.Struct({ entryId: Schema.String, names: Schema.Array(Schema.String) }),
        ),
        /** how they came onto the roster, and everything done about it since; the latest first */
        record: Schema.Array(
          Schema.Struct({
            id: Schema.String,
            kind: rosterActs,
            at: Schema.String,
            byName: Schema.NullOr(Schema.String),
            reason: Schema.NullOr(Schema.String),
            /** they were added with everybody of their unit */
            byUnit: Schema.Boolean,
            move: Schema.NullOr(placementMove),
          }),
        ),
      }),
      error: [BatchNotFound, ParticipantNotFound, AccessDenied],
    },
  ).middleware(Authenticated),
  /**
   * One person's claims, and what each currently stands recognised as.
   *
   * Not the participant's own page with a different subject: the filing
   * gates and the unread marks that page carries are the owner's working
   * state, and an account being checked has neither. The determination is
   * here instead, which is what a reader checking one needs and the owner
   * never asked for.
   */
  HttpApiEndpoint.get(
    'listParticipantEntries',
    '/assessment/batches/:batchId/participants/:participantId/entries',
    {
      params: Schema.Struct({ batchId: uuidInput, participantId: uuidInput }),
      query: Schema.Struct(pageQuery),
      success: Schema.Struct({
        participantId: Schema.String,
        entries: Schema.Array(participantEntryView),
        nextCursor: Schema.NullOr(Schema.String),
      }),
      error: [BatchNotFound, ParticipantNotFound, AccessDenied, BadRequest],
    },
  ).middleware(Authenticated),
  /**
   * One person's standing, computed the way their own page computes it.
   *
   * The same view shape as `getMyResult` on purpose: an administrator
   * checking a total and the participant reading it must not be given two
   * explanations of one number.
   */
  HttpApiEndpoint.get(
    'getParticipantResult',
    '/assessment/batches/:batchId/participants/:participantId/result',
    {
      params: Schema.Struct({ batchId: uuidInput, participantId: uuidInput }),
      success: myResultView,
      error: [
        BatchNotFound,
        ParticipantNotFound,
        ScoringUnavailable,
        ScoringAccountTooLarge,
        AccessDenied,
      ],
    },
  ).middleware(Authenticated),
] as const
