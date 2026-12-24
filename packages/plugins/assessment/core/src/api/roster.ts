import { Schema } from 'effect'
import { HttpApiEndpoint } from 'effect/http-api'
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
  BatchReferenceInvalid,
  ParticipantInvalid,
  ParticipantNotFound,
  ParticipantPlacementChanged,
  ScoringAccountTooLarge,
  ScoringUnavailable,
} from '../errors.ts'
import { participantEntryView } from './entries.ts'
import { MAX_SCORED_PARTICIPANTS } from './limits.ts'
import { myResultView } from './results.ts'
import { idList, idListUpTo, idsUpTo, importSelection, lineageStep } from './shared.ts'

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
  /**
   * Whether the organization still has them where this round does:
   * `changed` is a difference nobody has decided about yet, `unavailable`
   * an organization that has them nowhere. Never moves the round by itself.
   */
  placement: Schema.Literals(['current', 'changed', 'unavailable']),
})

/**
 * What one person's claims are waiting on, one count per kind. A claim is
 * counted under every kind it matches: a round nobody can take is also under
 * review, and `blocked` says so beside it.
 */
const rosterFilingsView = Schema.Struct({
  inReview: Schema.Number,
  toSupplement: Schema.Number,
  reconsidering: Schema.Number,
  toRevise: Schema.Number,
  blocked: Schema.Number,
})

/** one person on the roster, with what their claims are waiting on */
const participantAccountView = Schema.Struct({
  ...participantView.fields,
  filings: rosterFilingsView,
})

/**
 * One person's current total, or why this request did not give it.
 *
 * `deferred` is not a failure: the page ran out of the time or the arithmetic
 * one request may spend before reaching this person, and asking about them
 * alone will answer. `unavailable` is: the scoring service is down, or the
 * account is past what one reading may evaluate, or one person's arithmetic
 * alone ran out of time.
 */
const participantScoreView = Schema.Struct({
  participantId: Schema.String,
  state: Schema.Literals(['scored', 'unavailable', 'deferred']),
  total: Schema.NullOr(Schema.String),
  reason: Schema.NullOr(Schema.Literals(['scoring-unavailable', 'account-too-large', 'timed-out'])),
})

/**
 * What people put on the roster leave it with, said beside the count and
 * stopping nothing (§32.93): how many of them some question's ordinary
 * route finds nowhere, so they could not file it, and how many are system
 * accounts, whom the round is not for.
 */
const admissionWarnings = Schema.Struct({
  cannotSubmit: Schema.Number,
  systemAccounts: Schema.Number,
})

/**
 * The same, as a write that has already admitted them reports it: null in
 * both where they could not be read once the write was done. The people
 * are on the roster either way.
 */
const admittedWarnings = Schema.Struct({
  cannotSubmit: Schema.NullOr(Schema.Number),
  systemAccounts: Schema.NullOr(Schema.Number),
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

/** one member whose placement in the round and in the organization differ */
const placementDifferenceView = Schema.Struct({
  participantId: Schema.String,
  displayName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  /** a difference to decide about, or an organization that has them nowhere */
  standing: Schema.Literals(['changed', 'unavailable']),
  /** why there is nothing to sync to, for an unavailable one */
  unavailable: Schema.NullOr(Schema.Literals(['gone', 'disabled', 'unplaced'])),
  /** what differs, all of it: somebody can move and change kind at once */
  changes: Schema.Array(Schema.Literals(['placement', 'ancestry', 'user-type'])),
  /** where this round has them */
  frozen: placementView,
  /** where the organization has them; null when there is nowhere, or it is beyond the reader */
  current: Schema.NullOr(placementView),
  /** the organization has them somewhere this reader does not manage */
  currentBeyondReach: Schema.Boolean,
  /** whether this reader may take the organization's placement into the round */
  canSync: Schema.Boolean,
  /**
   * How many questions taking in the organization's placement would close
   * to them: the ones whose ordinary route finds them where the round has
   * them and nowhere there. A question closed to them from either place is
   * not counted. Null where there is no placement shown to take.
   */
  closedBySync: Schema.NullOr(Schema.Number),
  /** what a decision about this row carries back; null where there is nothing to decide */
  observedFingerprint: Schema.NullOr(Schema.String),
})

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
   * The roster as the results page walks it: by page number, with what each
   * person's claims are waiting on.
   *
   * The same doors as opening one of them (roster administration, or
   * re-determination or recording over the people it covers), so
   * everybody listed here opens; a recorder opens the whole account and
   * the administrative claims in it (assessment-design §30 #12).
   */
  HttpApiEndpoint.get(
    'listParticipantAccounts',
    '/assessment/batches/:batchId/participant-accounts',
    {
      params: Schema.Struct({ batchId: uuidInput }),
      query: Schema.Struct({
        ...numberedPageQuery,
        status: Schema.optional(Schema.Literals(['active', 'excluded'])),
        /** a name or a business number */
        q: Schema.optional(boundedText(100)),
        /** admitted from these units, as the round froze them */
        orgNodeIds: Schema.optional(idList),
        /** that unit only, or everything under it; under it when absent */
        orgScope: Schema.optional(Schema.Literals(['self', 'subtree'])),
        /** only the people with a claim waiting on this, or on anything at all */
        attention: Schema.optional(
          Schema.Literals([
            'any',
            'inReview',
            'toSupplement',
            'reconsidering',
            'toRevise',
            'blocked',
          ]),
        ),
        /** the placement path when absent */
        sort: Schema.optional(Schema.Literals(['unit', 'name', 'business-no'])),
        /**
         * The page this participant stands on, in this order and under this
         * filter, instead of `page`. Somebody the question does not hold -
         * filtered out, out of the reader's reach, or nobody at all - leaves
         * the answer exactly what `page` alone would have given.
         */
        around: Schema.optional(uuidInput),
      }),
      success: numberedPageOf(participantAccountView),
      error: [BatchNotFound, AccessDenied],
    },
  ).middleware(Authenticated),
  /**
   * The current totals of a page of people, computed now.
   *
   * One request spends a bounded amount of time and arithmetic: the people
   * it did not reach come back `deferred`, and asking about one of them on
   * their own answers for them. Every id has to be somebody the reader may
   * open, or the whole question is refused the way opening them would be.
   */
  HttpApiEndpoint.get('listParticipantScores', '/assessment/batches/:batchId/participant-scores', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({ participantIds: idListUpTo(MAX_SCORED_PARTICIPANTS) }),
    success: Schema.Struct({ scores: Schema.Array(participantScoreView) }),
    error: [BatchNotFound, ParticipantNotFound, AccessDenied],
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
  // Adding people, by name of the people themselves. Importing from the
  // organization resolves its units to people first, so there is one way in
  // and it takes user ids.
  HttpApiEndpoint.post('addParticipants', '/assessment/batches/:batchId/participants', {
    params: Schema.Struct({ batchId: uuidInput }),
    // people named one at a time by somebody reading a list; the bulk way
    // in is importing from the organization, which names units instead
    payload: Schema.Struct({ userIds: idsUpTo(500) }),
    success: Schema.Struct({
      added: Schema.Number,
      skipped: Schema.Number,
      ...admittedWarnings.fields,
    }),
    error: [BatchNotFound, BatchReadOnly, ParticipantInvalid, AccessDenied],
  }).middleware(Authenticated),
  // how many people a selection would add, so the number can be confirmed
  // before anybody is added, and what they would leave the roster with
  HttpApiEndpoint.get('previewImport', '/assessment/batches/:batchId/import-candidates', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({
      orgNodeIds: idList,
      userTypeIds: idList,
    }),
    success: Schema.Struct({ candidates: Schema.Number, ...admissionWarnings.fields }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  // An import is an act, and the record of it is history: it says what was
  // asked for and how many people it added, and nothing reads it to decide
  // anything afterwards.
  HttpApiEndpoint.post('importParticipants', '/assessment/batches/:batchId/participant-imports', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: importSelection,
    success: Schema.Struct({ added: Schema.Number, ...admittedWarnings.fields }),
    error: [BatchNotFound, BatchReadOnly, BatchReferenceInvalid, ParticipantInvalid, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listImports', '/assessment/batches/:batchId/participant-imports', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({ ...pageQuery }),
    success: Schema.Struct({
      nextCursor: Schema.NullOr(Schema.String),
      imports: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          // named, not identified: what was asked for is readable history,
          // and a unit the reader may not reach is not named at all
          units: Schema.Array(Schema.String),
          userTypes: Schema.Array(Schema.String),
          importedCount: Schema.Number,
          actorId: Schema.NullOr(Schema.String),
          occurredAt: Schema.String,
        }),
      ),
    }),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // taking somebody out keeps the row and everything hanging off it;
  // bringing them back is the same door in the other direction
  HttpApiEndpoint.put(
    'setParticipantStatus',
    '/assessment/batches/:batchId/participants/:participantId/status',
    {
      params: Schema.Struct({ batchId: uuidInput, participantId: uuidInput }),
      payload: Schema.Struct({
        status: Schema.Literals(['active', 'excluded']),
        reason: Schema.optional(boundedText(500)),
      }),
      success: Schema.Struct({ participant: participantView }),
      error: [BatchNotFound, BatchReadOnly, ParticipantNotFound, ParticipantInvalid, AccessDenied],
    },
  ).middleware(Authenticated),
  // Where the organization now has members somewhere other than the round
  // does. Derived on read and never applied by itself: the round moves
  // only when somebody decides to (§32.86).
  HttpApiEndpoint.get(
    'listParticipantPlacements',
    '/assessment/batches/:batchId/participant-placements',
    {
      params: Schema.Struct({ batchId: uuidInput }),
      query: Schema.Struct(pageQuery),
      success: Schema.Struct({
        items: Schema.Array(placementDifferenceView),
        nextCursor: Schema.NullOr(Schema.String),
        // both totals in the first answer, so the roster can say whether
        // anything needs deciding without walking every page
        changedTotal: Schema.Number,
        unavailableTotal: Schema.Number,
      }),
      error: [BatchNotFound, AccessDenied, BadRequest],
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
        ).check(Schema.isMinLength(1), Schema.isMaxLength(100)),
        reason: Schema.optional(boundedText(500)),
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
   * One person on this roster, by name of the membership row.
   *
   * The staff account is addressable - the participant is in the url, so
   * a reload or a shared link lands on the same person - and an address
   * has to be readable without walking the roster to the page they happen
   * to be on. Administering the roster is the door; the same door the
   * list itself is behind.
   */
  HttpApiEndpoint.get(
    'getParticipant',
    '/assessment/batches/:batchId/participants/:participantId',
    {
      params: Schema.Struct({ batchId: uuidInput, participantId: uuidInput }),
      success: Schema.Struct({
        participant: participantView,
        /**
         * Whether this reader opens the person's claims (administering the
         * roster, viewing all claims or re-determining over them), or reads
         * their account alone (recording over them): a page about them
         * offers the claims only where they open.
         */
        claims: Schema.Boolean,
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
