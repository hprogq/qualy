import { Schema } from 'effect'
import { HttpApiEndpoint } from 'effect/http-api'
import {
  BadRequest,
  boundedText,
  changed,
  expectedVersion,
  pageOf,
  pageQuery,
  trimmedName,
  uuidInput,
} from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  BatchNotFound,
  BatchReadOnly,
  ItemActionRefused,
  ItemChangeDecisionRequired,
  ItemConfigInvalid,
  ItemNotFound,
  ItemRevisionConflict,
  ItemScoringIncompatible,
  ScoreGroupInvalid,
  ScoreGroupVersionConflict,
  ScoringUnavailable,
} from '../errors.ts'
import { MAX_ENTRIES_PER_ITEM } from './limits.ts'
import { configJson, decimalAmount, responseWithin } from './shared.ts'

// The questions of a round, the groups they count in, and trying them out.

/** a driver id: lowercase words joined by dots or dashes */
export const itemTypeCode = Schema.String.check(
  Schema.isPattern(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/),
  Schema.isMaxLength(63),
)

/** as many records as show how several add up, and no more than a glance takes in */
export const TRIAL_RECORDS_MOST = 10

/** one door a question's records come in through */
const entryChannel = Schema.Literals(['participant', 'administrative'])

const itemRevisionView = Schema.Struct({
  id: Schema.String,
  revisionNo: Schema.Number,
  /** the doors open on this configuration; none for a derived question */
  entryChannels: Schema.Array(entryChannel),
  formConfig: configJson,
  scoringConfig: configJson,
  reviewPolicy: configJson,
  displayConfig: configJson,
  reason: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
})

/** what other plugins keep of a question, each under its own name and in its own words */
const questionParts = Schema.Record(Schema.String, configJson)

const claimsAffected = Schema.NullOr(Schema.Number)
const formHandling = Schema.Struct({
  /** how many claims it was about; null where that was not noted */
  claims: claimsAffected,
  choice: Schema.Literals(['keep', 'return']),
})

/** one step of a question's history: what it was, and who made it so */
const itemRevisionRecordView = Schema.Struct({
  ...itemRevisionView.fields,
  authorName: Schema.NullOr(Schema.String),
  parts: questionParts,
  /** what whoever saved it chose for the claims there were; null where there was nothing to choose */
  handled: Schema.NullOr(
    Schema.Struct({
      /** those its form could not be read by any more */
      form: Schema.NullOr(
        Schema.Struct({
          inReview: formHandling,
          approved: formHandling,
          /** how long their owners were given */
          within: Schema.NullOr(responseWithin),
        }),
      ),
      /** those that were being reviewed as the steps changed */
      review: Schema.NullOr(
        Schema.Struct({
          claims: claimsAffected,
          choice: Schema.Literals(['keep', 'reroute-blocked', 'reroute-all']),
          landing: Schema.Literals(['current-stage', 'route-start']),
          /** how many went over to the new steps */
          moved: Schema.Number,
        }),
      ),
      /** those that had passed, whose points were worked out anew, and how many of them changed */
      scoring: Schema.NullOr(Schema.Struct({ claims: Schema.Number, changed: Schema.Number })),
    }),
  ),
})

const amountOrNone = Schema.NullOr(Schema.String)
const paperEdit = Schema.Union([
  Schema.Struct({ of: Schema.Literal('name'), from: Schema.String, to: Schema.String }),
  /** the group a question counts in, or the one a group adds up into, by its name */
  Schema.Struct({ of: Schema.Literal('group'), from: amountOrNone, to: amountOrNone }),
  Schema.Struct({ of: Schema.Literals(['cap', 'floor']), from: amountOrNone, to: amountOrNone }),
  /** how many claims somebody may make to it; null for as many as they like */
  Schema.Struct({
    of: Schema.Literal('most'),
    from: Schema.NullOr(Schema.Number),
    to: Schema.NullOr(Schema.Number),
  }),
  /** something in one part of a question's settings; its versions say what */
  Schema.Struct({
    of: Schema.Literal('part'),
    part: Schema.Literals(['basics', 'scoring', 'form', 'review', 'basis']),
  }),
])

const paperChange = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(['item', 'group']),
  /** the question or the group; it may be gone by now */
  subjectId: Schema.String,
  /** what it was called then */
  name: Schema.String,
  act: Schema.Literals(['created', 'edited', 'published', 'stopped', 'resumed', 'deleted']),
  edits: Schema.Array(paperEdit),
  /** the version of the question it left, where it made one */
  version: Schema.NullOr(Schema.Number),
  at: Schema.String,
  /** null where nobody did it, or the account is gone */
  actorName: Schema.NullOr(Schema.String),
  /** why, where that was said */
  reason: Schema.NullOr(Schema.String),
})

export const itemView = Schema.Struct({
  id: Schema.String,
  batchId: Schema.String,
  itemType: Schema.String,
  title: Schema.String,
  scoreGroupId: Schema.String,
  maxEntries: Schema.NullOr(Schema.Number),
  sortOrder: Schema.Number,
  status: Schema.Literals(['draft', 'active', 'voided']),
  /** why it was withdrawn, for the paper to say so where it stands */
  voidReason: Schema.NullOr(Schema.String),
  currentRevision: Schema.NullOr(itemRevisionView),
  createdAt: Schema.String,
})

const scoreGroupView = Schema.Struct({
  id: Schema.String,
  /** the group this one adds up into; null is a top-level group */
  parentGroupId: Schema.NullOr(Schema.String),
  name: Schema.String,
  cap: Schema.NullOr(Schema.String),
  floor: Schema.NullOr(Schema.String),
  sortOrder: Schema.Number,
  itemCount: Schema.Number,
})

/**
 * An administrator's answer to an impact report.
 *
 * Two separate choices on purpose: what happens to the answers already
 * filed, and what happens to the reviews already running. Merged into one
 * "apply the new configuration" they would force a guess on whichever the
 * administrator did not mean.
 */
const changeEffects = Schema.Struct({
  /** the state the report was drawn from; a stale one is refused */
  impactToken: Schema.String,
  form: Schema.optional(
    Schema.Struct({
      inReview: Schema.Literals(['keep', 'return']),
      approved: Schema.Literals(['keep', 'return']),
      /** how long the owners have to put them right; required for a return while the round sets deadlines */
      within: Schema.optional(responseWithin),
    }),
  ),
  review: Schema.optional(
    Schema.Struct({
      open: Schema.Literals(['keep', 'reroute-blocked', 'reroute-all']),
      /** a round whose current step the new policy no longer has */
      missingCurrentStage: Schema.Literals(['refuse', 'restart-route']),
      /**
       * Where migrated rounds land: at their current step (the default), or
       * at the start of their own route - a full re-review under the new
       * policy. Route, not process: a round already in escalation restarts
       * escalation, because why it got there is a fact this edit cannot
       * unmake.
       */
      landing: Schema.optional(Schema.Literals(['current-stage', 'route-start'])),
    }),
  ),
})

export const itemConfigPayload = Schema.Struct({
  entryChannels: Schema.Array(entryChannel),
  formConfig: configJson,
  scoringConfig: configJson,
  reviewPolicy: configJson,
  displayConfig: Schema.optional(configJson),
  /** what is not named stays as it is */
  parts: Schema.optional(questionParts),
})

// a question's own limit may narrow the platform ceiling, never raise it
const entryLimit = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(1),
  Schema.isLessThanOrEqualTo(MAX_ENTRIES_PER_ITEM),
)
const sortOrder = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(-2_147_483_648),
  Schema.isLessThanOrEqualTo(2_147_483_647),
)

/** the most groups one paper's tree may hold */
export const MAX_SCORE_GROUPS = 200

const scoreGroupSpec = Schema.Struct({
  id: Schema.optional(uuidInput),
  /**
   * The group this one adds up into; null is top level.
   *
   * Stated rather than optional: a payload that left it out moved every group
   * it named to the top, so forgetting the field flattened the tree.
   */
  parentGroupId: Schema.NullOr(uuidInput),
  name: trimmedName(255),
  /**
   * Stated for the same reason as the parent: a set replacement reads an
   * absent limit as no limit, so leaving these out lifted every ceiling it
   * touched. Null is the way to say a group has none.
   */
  cap: Schema.NullOr(decimalAmount),
  floor: Schema.NullOr(decimalAmount),
  sortOrder: Schema.optional(sortOrder),
})

export const createItemPayload = Schema.Struct({
  itemType: itemTypeCode,
  title: trimmedName(255),
  scoreGroupId: uuidInput,
  maxEntries: Schema.optional(Schema.NullOr(entryLimit)),
  sortOrder: Schema.optional(sortOrder),
  /** the question it is made from: what other plugins keep of that one it has as well */
  like: Schema.optional(uuidInput),
  config: itemConfigPayload,
})

export const itemEndpoints = [
  // What a save would say about a whole candidate question, asked while it
  // is still being composed. The same gauntlet a save runs, under the same
  // lock, writing nothing; every reason comes back at once, each with the
  // path into the configuration it is about, so a screen can put each one
  // where the thing it names is drawn. A candidate that is fine answers
  // with an empty list, which is a success and not an absence.
  HttpApiEndpoint.post('checkItem', '/assessment/batches/:batchId/item-checks', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: Schema.Struct({
      /** the question being edited, when there is one */
      itemId: Schema.optional(uuidInput),
      itemType: itemTypeCode,
      scoreGroupId: uuidInput,
      config: itemConfigPayload,
    }),
    success: Schema.Struct({
      issues: Schema.Array(
        Schema.Struct({
          path: Schema.String,
          reason: Schema.String,
          /** the draft handle of a determination a save has not named yet */
          handle: Schema.optional(Schema.String),
          count: Schema.optional(Schema.Number),
          values: Schema.optional(Schema.Array(Schema.String)),
        }),
      ),
      /** what each determination already holds, and so may not be narrowed away from */
      standing: Schema.Array(
        Schema.Struct({
          recognitionId: Schema.String,
          records: Schema.Number,
          openRounds: Schema.Number,
          determined: Schema.Array(Schema.String),
        }),
      ),
    }),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // A composition tried on a few made-up records: what each is worth, and
  // what they come to together. Computed the way an account is, over a
  // plan compiled for the call; nothing is stored, the records included.
  HttpApiEndpoint.post('tryItem', '/assessment/batches/:batchId/item-trials', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: Schema.Struct({
      /** the question being edited, when there is one */
      itemId: Schema.optional(uuidInput),
      itemType: itemTypeCode,
      config: itemConfigPayload,
      /** none for a question granted to everybody, which has nothing to file */
      records: Schema.Array(
        Schema.Struct({
          payload: configJson,
          /** what was determined by hand, by handle; null clears what the filing pre-filled */
          recognition: Schema.Record(Schema.String, configJson),
        }),
      ).check(Schema.isMaxLength(TRIAL_RECORDS_MOST)),
    }),
    success: Schema.Struct({
      /** what keeps the composition from being scored; nothing was tried then */
      issues: Schema.Array(
        Schema.Struct({
          path: Schema.String,
          reason: Schema.String,
          handle: Schema.optional(Schema.String),
        }),
      ),
      records: Schema.Array(
        Schema.Struct({
          /** what the form would send back; the score is worked out all the same */
          issues: Schema.Array(Schema.Struct({ field: Schema.String, reason: Schema.String })),
          /** the determination in force, by handle */
          recognition: Schema.Record(Schema.String, configJson),
          unresolved: Schema.Array(Schema.Struct({ handle: Schema.String, reason: Schema.String })),
          /** what this record is worth by itself */
          amount: Schema.NullOr(Schema.String),
          /** what it adds once the records are taken together */
          counted: Schema.NullOr(Schema.String),
          /** the rule's own words, where it refuses these values */
          refusal: Schema.NullOr(Schema.String),
          /** the rule broke down on these values */
          failed: Schema.Boolean,
        }),
      ),
      /** the records together, before the limits of the section they count in */
      total: Schema.NullOr(Schema.String),
    }),
    error: [BatchNotFound, AccessDenied, ScoringUnavailable, BadRequest],
  }).middleware(Authenticated),
  // what a candidate's arithmetic would need, before anything is saved:
  // the real compile a save would run, so a screen never offers a binding
  // the save is about to refuse
  HttpApiEndpoint.post('previewScoring', '/assessment/batches/:batchId/scoring-preview', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: Schema.Struct({
      itemType: Schema.String,
      formConfig: Schema.Unknown,
      calculator: Schema.Struct({ ref: Schema.String, config: Schema.Unknown }),
      /** the question being edited, when there is one: the server reads
       *  ITS frozen plan for the binding being continued */
      itemId: Schema.optional(uuidInput),
    }),
    success: Schema.Struct({
      calculator: Schema.Struct({ ref: Schema.String, contractHash: Schema.String }),
      inputSchema: Schema.Unknown,
      /** how the form stands, which is a separate question from the
       *  calculator's: a question is composed by naming the arithmetic
       *  first, and its parameters are what the form is then built from */
      form: Schema.Struct({
        valid: Schema.Boolean,
        issues: Schema.Array(Schema.Struct({ path: Schema.String, reason: Schema.String })),
      }),
      bindableFields: Schema.Array(
        Schema.Struct({
          fieldId: Schema.String,
          payloadKey: Schema.String,
          schema: Schema.Unknown,
          always: Schema.Boolean,
        }),
      ),
    }),
    error: [BatchNotFound, AccessDenied, ItemConfigInvalid],
  }).middleware(Authenticated),
  // gone without ceremony: only for questions nothing ever happened to
  HttpApiEndpoint.delete('deleteItem', '/assessment/items/:itemId', {
    params: Schema.Struct({ itemId: uuidInput }),
    success: Schema.Struct({}),
    error: [ItemNotFound, BatchReadOnly, ItemActionRefused, AccessDenied],
  }).middleware(Authenticated),
  // voiding keeps every record and stops the counting; restoring reopens
  // the question for new work and revives nothing. Putting a question on
  // the round answers for its configuration too, so it refuses the way a
  // save of that configuration would
  HttpApiEndpoint.put('setItemStatus', '/assessment/items/:itemId/status', {
    params: Schema.Struct({ itemId: uuidInput }),
    payload: Schema.Union([
      Schema.Struct({ status: Schema.Literals(['voided']), reason: boundedText(500) }),
      Schema.Struct({ status: Schema.Literals(['active']) }),
    ]),
    success: Schema.Struct({ item: itemView }),
    error: [
      ItemNotFound,
      BatchReadOnly,
      ItemActionRefused,
      ItemConfigInvalid,
      ItemScoringIncompatible,
      ItemRevisionConflict,
      ScoringUnavailable,
      AccessDenied,
      BadRequest,
    ],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listItems', '/assessment/batches/:batchId/items', {
    params: Schema.Struct({ batchId: uuidInput }),
    success: Schema.Struct({
      items: Schema.Array(itemView),
      capabilities: Schema.Struct({ canManage: Schema.Boolean }),
    }),
    error: [AccessDenied, BatchNotFound],
  }).middleware(Authenticated),
  // How the questions stand beside what they say, for whoever runs the round:
  // apart from the list itself, which everybody in the round reads and which
  // changes only when somebody changes a question.
  HttpApiEndpoint.get('getQuestionsStanding', '/assessment/batches/:batchId/items/standing', {
    params: Schema.Struct({ batchId: uuidInput }),
    success: Schema.Struct({
      items: Schema.Array(
        Schema.Struct({
          itemId: Schema.String,
          /** the claims there are to it, as the page of claims counts them */
          claims: Schema.Number,
          /** what withdrawing it would end: whatever is not concluded, drafts among it */
          unfinished: Schema.Number,
          /** and what it would leave out of everybody's points */
          passed: Schema.Number,
          /** who saved the version in force */
          savedBy: Schema.NullOr(Schema.String),
          /** when it was withdrawn and by whom; null for one in use, or never in use */
          stopped: Schema.NullOr(
            Schema.Struct({ at: Schema.String, by: Schema.NullOr(Schema.String) }),
          ),
          /** what became of something it goes by since it was set up */
          news: Schema.Array(
            Schema.Struct({
              key: Schema.String,
              /** what it is about, as a sentence names it */
              name: Schema.String,
              how: Schema.Literals(['newer', 'withdrawn']),
              /** the part of its settings that is taken in */
              part: Schema.Literals(['scoring', 'basis']),
            }),
          ),
        }),
      ),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  // what was changed about any question or group, latest first
  HttpApiEndpoint.get('listPaperChanges', '/assessment/batches/:batchId/items/changes', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({
      ...pageQuery,
      kind: Schema.optional(Schema.Literals(['item', 'group'])),
      /** in the name of what was changed, of whoever did it, or in the reason given */
      search: Schema.optional(boundedText(200)),
    }),
    success: pageOf(paperChange),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('createItem', '/assessment/batches/:batchId/items', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: createItemPayload,
    success: Schema.Struct({ item: itemView }),
    error: [AccessDenied, BatchNotFound, BatchReadOnly, ItemConfigInvalid, BadRequest],
  }).middleware(Authenticated),
  // What a registrar's screen needs to collect a determination: the
  // frozen fields and the default map. Never the execution plan.
  HttpApiEndpoint.get('getRecognitionContract', '/assessment/items/:itemId/recognition-contract', {
    params: Schema.Struct({ itemId: uuidInput }),
    success: Schema.Struct({
      contract: Schema.NullOr(
        Schema.Struct({
          itemRevisionId: uuidInput,
          /** opaque recognition ids with their frozen schemas, in display order */
          fields: Schema.Array(Schema.Struct({ id: Schema.String, schema: configJson })),
          defaults: Schema.Array(
            Schema.Struct({
              recognitionId: Schema.String,
              /** the payload address the pre-fill reads from */
              payloadKey: Schema.String,
              assignment: Schema.Union([
                Schema.Struct({ kind: Schema.Literal('direct') }),
                Schema.Struct({
                  kind: Schema.Literal('convert'),
                  converter: Schema.Literal('integer-to-decimal@1'),
                }),
              ]),
            }),
          ),
        }),
      ),
    }),
    error: [ItemNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getItem', '/assessment/items/:itemId', {
    params: Schema.Struct({ itemId: uuidInput }),
    success: Schema.Struct({
      item: itemView,
      capabilities: Schema.Struct({ canManage: Schema.Boolean }),
    }),
    error: [AccessDenied, ItemNotFound],
  }).middleware(Authenticated),
  // newest first: the page before a revision is what came before it
  HttpApiEndpoint.get('listItemRevisions', '/assessment/items/:itemId/revisions', {
    params: Schema.Struct({ itemId: uuidInput }),
    query: Schema.Struct(pageQuery),
    success: Schema.Struct({
      revisions: Schema.Array(itemRevisionRecordView),
      nextCursor: Schema.NullOr(Schema.String),
    }),
    error: [AccessDenied, ItemNotFound, BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.patch('updateItem', '/assessment/items/:itemId', {
    params: Schema.Struct({ itemId: uuidInput }),
    payload: changed(
      {
        title: Schema.optional(trimmedName(255)),
        /** what kind of question this is; only a draft nothing was filed into may change it */
        itemType: Schema.optional(itemTypeCode),
        scoreGroupId: Schema.optional(uuidInput),
        maxEntries: Schema.optional(Schema.NullOr(entryLimit)),
        sortOrder: Schema.optional(sortOrder),
        config: Schema.optional(itemConfigPayload),
        reason: Schema.optional(boundedText(500)),
        /**
         * Which version this edit was composed against. Two administrators
         * with the same question open would otherwise both save, and the
         * second would be answering an impact report drawn from a state
         * that no longer exists.
         */
        expectedRevisionId: Schema.optional(Schema.NullOr(uuidInput)),
        /**
         * What should happen to work already under way. Absent on the
         * first pass: a save that would disturb something comes back with
         * the impact report and is sent again with this filled in.
         */
        effects: Schema.optional(changeEffects),
      },
      ['title', 'itemType', 'scoreGroupId', 'maxEntries', 'sortOrder', 'config'],
    ),
    success: Schema.Struct({ item: itemView }),
    error: [
      AccessDenied,
      ItemNotFound,
      BatchNotFound,
      BatchReadOnly,
      ItemChangeDecisionRequired,
      ItemConfigInvalid,
      ItemScoringIncompatible,
      ScoringUnavailable,
      BadRequest,
    ],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listScoreGroups', '/assessment/batches/:batchId/score-groups', {
    params: Schema.Struct({ batchId: uuidInput }),
    success: Schema.Struct({
      groups: Schema.Array(scoreGroupView),
      /** what a save of this tree has to state it was composed against */
      version: Schema.Number,
      capabilities: Schema.Struct({ canManage: Schema.Boolean }),
    }),
    error: [AccessDenied, BatchNotFound],
  }).middleware(Authenticated),
  HttpApiEndpoint.put('replaceScoreGroups', '/assessment/batches/:batchId/score-groups', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: Schema.Struct({
      // the whole tree, every time: a real paper has a few dozen groups,
      // and each one is checked against its ancestors and written under
      // the batch lock
      groups: Schema.Array(scoreGroupSpec).check(Schema.isMaxLength(MAX_SCORE_GROUPS)),
      expectedVersion,
      /** why, when a cap or floor moves on a running round */
      reason: Schema.optional(boundedText(500)),
    }),
    success: Schema.Struct({ groups: Schema.Array(scoreGroupView), version: Schema.Number }),
    error: [
      AccessDenied,
      BatchNotFound,
      BatchReadOnly,
      ScoreGroupInvalid,
      ScoreGroupVersionConflict,
      BadRequest,
    ],
  }).middleware(Authenticated),
] as const
