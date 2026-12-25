import { Schema } from 'effect'
import { HttpApiEndpoint } from 'effect/http-api'
import {
  BadRequest,
  boundedText,
  changed,
  kebabCode,
  pageOf,
  pageQuery,
  trimmedName,
  uuidInput,
} from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  AdvanceInvalid,
  BatchNoParticipants,
  BatchNotFound,
  BatchReadOnly,
  PhaseNotFound,
  PlanInvalid,
  TemplateConflict,
  TemplateNotFound,
} from '../errors.ts'
import { OFFERED_PHASE_CODES, PHASE_GATED_CODES } from '../permission-codes.ts'
import { MAX_NUMBERS_PASTED, MAX_PLAN_PHASES, MAX_STAGE_PEOPLE } from './limits.ts'
import { chosenPeople, idsUpTo, isoInstant } from './shared.ts'

// The stages of a round, the timeline they make, and the plans kept for the
// next one.

const phaseView = Schema.Struct({
  id: Schema.String,
  ordinal: Schema.Number,
  phaseKey: Schema.String,
  displayName: Schema.String,
  description: Schema.String,
  entryNote: Schema.String,
  plannedEntryAt: Schema.NullOr(Schema.String),
  actualEntryAt: Schema.NullOr(Schema.String),
  permissionProfile: Schema.Array(Schema.String),
  itemScope: Schema.Array(Schema.String),
  /** how many people it is open to only; null where it is open to everybody */
  admits: Schema.NullOr(Schema.Number),
  sourceTemplateId: Schema.NullOr(Schema.String),
  sourceTemplateVersion: Schema.NullOr(Schema.Number),
})

/**
 * The actions one phase opens. Each is one of the gate's own codes, so there
 * are never more than the gate knows; the service still names any it does
 * not recognize.
 */
export const permissionProfileInput = Schema.Array(
  Schema.String.check(Schema.isMaxLength(100)),
).check(Schema.isMaxLength(PHASE_GATED_CODES.length))

/**
 * One phase as a plan write states it: with an id it replaces that phase's
 * editable fields, without one it is an insertion at its position. Times are
 * deliberately absent - a plan write states what each phase is, and when they
 * begin is arranged through arrangePhases. The two scopes are the supplementary-phase allowances: empty means unrestricted,
 * and on a spec that names an existing phase an absent field leaves the
 * stored value alone, so a caller that echoes back a partial view of a plan
 * cannot blank what it never rendered.
 */
const phaseSpec = Schema.Struct({
  id: Schema.optional(uuidInput),
  phaseKey: kebabCode,
  displayName: trimmedName(100),
  description: Schema.optional(boundedText(500)),
  /** what the phase is waiting for, while it has no time of its own */
  entryNote: Schema.optional(boundedText(200)),
  permissionProfile: Schema.optional(permissionProfileInput),
  // as many people as one roster write may name, and more items than a
  // round carries
  itemScope: Schema.optional(idsUpTo(1000)),
  participantScope: Schema.optional(idsUpTo(MAX_STAGE_PEOPLE)),
})

/** a whole plan, or a whole timeline template, as one write states it */
const phaseSpecs = Schema.Array(phaseSpec).check(Schema.isMaxLength(MAX_PLAN_PHASES))

/**
 * A template's phase as it is served. Only writes carry the ceilings above: a
 * template stored before them still has to be readable, and a response that
 * fails its own schema reaches the reader as a server fault.
 */
const storedPhaseSpec = Schema.Struct({
  ...phaseSpec.fields,
  permissionProfile: Schema.optional(Schema.Array(Schema.String)),
  itemScope: Schema.optional(Schema.Array(Schema.String)),
  participantScope: Schema.optional(Schema.Array(Schema.String)),
})

/** a phase that has not begun, at its place among the others; one with no id is added here */
const arrangedPhase = Schema.Union([
  Schema.Struct({ id: uuidInput, plannedEntryAt: Schema.NullOr(isoInstant) }),
  Schema.Struct({
    add: Schema.Struct({
      displayName: trimmedName(100),
      description: Schema.optional(boundedText(500)),
      entryNote: Schema.optional(boundedText(200)),
      permissionProfile: Schema.optional(permissionProfileInput),
    }),
    plannedEntryAt: Schema.NullOr(isoInstant),
  }),
])

const planWarning = Schema.Struct({
  reason: Schema.String,
  phaseId: Schema.NullOr(Schema.String),
  index: Schema.optional(Schema.Number),
})

/**
 * What a stage narrows filing to, as a timeline says it.
 *
 * The items are named, because a participant reading "a supplementary stage"
 * needs to know which question it reopened. The people are not: that a stage
 * admits only some of the roster is the fact a timeline states, and who they
 * are is the roster's business - except for the reader, who is told whether
 * they are among them. An item still being composed is left out of the
 * names, since nobody outside the office can see it yet.
 */
const timelineScope = Schema.Struct({
  /** the items this stage alone opens for filing, in paper order; null when it opens every item */
  items: Schema.NullOr(Schema.Array(Schema.Struct({ id: Schema.String, title: Schema.String }))),
  /** whether this stage admits only some of the round's participants */
  participantsLimited: Schema.Boolean,
  /**
   * Whether the reader is among the participants this stage admits; null
   * when it admits everybody, or the reader is not on the roster.
   */
  includesReader: Schema.NullOr(Schema.Boolean),
})

// The plan as a reader sees it. No phaseKey: `stage-7` is the plan's internal
// handle for a row, meaningless to anybody reading a timeline, and a field
// nothing uses is a field somebody eventually starts depending on.
const timelineEntry = Schema.Struct({
  phaseId: Schema.String,
  displayName: Schema.String,
  /** why it has no time yet, in the words of whoever arranged the round */
  entryNote: Schema.String,
  status: Schema.Literals(['ended', 'current', 'future']),
  description: Schema.String,
  entry: Schema.Struct({
    kind: Schema.Literals(['entered', 'planned', 'pending']),
    at: Schema.NullOr(Schema.String),
  }),
  /** whether the stage opens reviewing */
  reviewing: Schema.Boolean,
  /** Whether the stage profile opens submission, before item and participant scopes. */
  submitting: Schema.optionalKey(Schema.Boolean),
  /** Whether the stage profile opens administrative recording, before scopes. */
  recording: Schema.optionalKey(Schema.Boolean),
  /** Operations open in this stage that the reader qualifies for in the batch. */
  operations: Schema.optionalKey(Schema.Array(Schema.Literals(OFFERED_PHASE_CODES))),
  scope: timelineScope,
})

const stagePerson = Schema.Struct({
  participantId: Schema.String,
  name: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  unitId: Schema.String,
  unitName: Schema.NullOr(Schema.String),
  /** the unit above theirs, as the round has it */
  above: Schema.NullOr(Schema.String),
})

const instantOrNone = Schema.NullOr(Schema.String)
const stage = Schema.String
/** one thing an act made different about the stages, each named as it is called afterwards */
const stageEdit = Schema.Union([
  Schema.Struct({ of: Schema.Literals(['added', 'removed']), stage, at: instantOrNone }),
  Schema.Struct({ of: Schema.Literal('entered'), stage, at: Schema.String, due: instantOrNone }),
  Schema.Struct({ of: Schema.Literal('time'), stage, from: instantOrNone, to: instantOrNone }),
  Schema.Struct({ of: Schema.Literal('order'), stages: Schema.Array(stage) }),
  Schema.Struct({
    of: Schema.Literal('opens'),
    stage,
    opened: Schema.Array(Schema.String),
    closed: Schema.Array(Schema.String),
  }),
  Schema.Struct({
    of: Schema.Literals(['items', 'people']),
    stage,
    from: Schema.Number,
    to: Schema.Number,
  }),
  Schema.Struct({ of: Schema.Literal('name'), stage, from: Schema.String }),
  Schema.Struct({
    of: Schema.Literal('entryNote'),
    stage,
    from: Schema.String,
    to: Schema.String,
  }),
  Schema.Struct({ of: Schema.Literal('description'), stage }),
])

const templateKind = Schema.Literals(['timeline', 'phase'])

const templateView = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  kind: templateKind,
  version: Schema.Number,
  phases: Schema.Array(storedPhaseSpec),
})

export const phaseEndpoints = [
  // what a question's configuration may point at, for whoever runs the round
  HttpApiEndpoint.get('itemOptions', '/assessment/batches/:batchId/item-options', {
    params: Schema.Struct({ batchId: uuidInput }),
    success: Schema.Struct({
      orgTypes: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
      roles: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getPhases', '/assessment/batches/:batchId/phases', {
    params: Schema.Struct({ batchId: uuidInput }),
    success: Schema.Struct({
      phases: Schema.Array(phaseView),
      /** the plan's structure as read; a whole-plan write hands it back */
      planFingerprint: Schema.String,
      /** what stands where and from when; whoever arranges it hands it back */
      arrangement: Schema.String,
      /** the reader may enter a stage before its time */
      forces: Schema.Boolean,
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  // the plan's structure as an idempotent replacement: named phases are
  // edited, unnamed ones inserted, and a timeline template appends its
  // phases to the end, copied server-side so its provenance lands with
  // them. Times are not part of it. Exactly one of the two fields.
  HttpApiEndpoint.put('putPhases', '/assessment/batches/:batchId/phases', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: Schema.Struct({
      fromTemplateId: Schema.optional(uuidInput),
      phases: Schema.optional(phaseSpecs),
      /**
       * The fingerprint of the plan these phases were edited from. A plan
       * that has changed since is refused rather than overwritten; absent,
       * the write is taken as it stands.
       */
      expectedPlanFingerprint: Schema.optional(Schema.String.check(Schema.isMaxLength(128))),
    }).check(
      Schema.makeFilter(
        (value: { fromTemplateId?: string; phases?: readonly unknown[] }) =>
          (value.fromTemplateId === undefined) !== (value.phases === undefined) ||
          'exactly one of fromTemplateId and phases must be present',
      ),
    ),
    success: Schema.Struct({
      phases: Schema.Array(phaseView),
      warnings: Schema.Array(planWarning),
    }),
    error: [BatchNotFound, BatchReadOnly, TemplateNotFound, PlanInvalid, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // everything that has not begun, in the order it is to run and each with
  // its time: moved, put in another order, added to or taken from in one act
  // (32.123). Whichever phase is not named goes away
  HttpApiEndpoint.put('arrangePhases', '/assessment/batches/:batchId/phases/arrangement', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: Schema.Struct({
      phases: Schema.Array(arrangedPhase).check(Schema.isMaxLength(MAX_PLAN_PHASES)),
      expected: Schema.String.check(Schema.isMaxLength(128)),
    }),
    success: Schema.Struct({ phases: Schema.Array(phaseView) }),
    error: [
      BatchNotFound,
      BatchReadOnly,
      PlanInvalid,
      // the first time a phase is given a time, the batch starts running,
      // and a batch that can enroll nobody may not
      BatchNoParticipants,
      AccessDenied,
      BadRequest,
    ],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listPhaseChanges', '/assessment/batches/:batchId/phases/changes', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct(pageQuery),
    success: pageOf(
      Schema.Struct({
        id: Schema.String,
        at: Schema.String,
        /** null for the clock */
        actorName: Schema.NullOr(Schema.String),
        /** why, where a stage was entered before its time */
        reason: Schema.NullOr(Schema.String),
        /** the timeline template the stages were copied from */
        template: Schema.NullOr(Schema.String),
        edits: Schema.Array(stageEdit),
      }),
    ),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // whom a stage can be opened to: the units with how many stand at each, and
  // the ones it is open to now
  HttpApiEndpoint.get('getPhasePeople', '/assessment/batches/:batchId/phases/people', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({ phaseId: Schema.optional(uuidInput) }),
    success: Schema.Struct({
      units: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          parentId: Schema.NullOr(Schema.String),
          /** whoever stands at it itself */
          many: Schema.Number,
        }),
      ),
      people: Schema.Array(stagePerson),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('findPhasePeople', '/assessment/batches/:batchId/phases/people/found', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({
      unitId: Schema.optional(uuidInput),
      search: Schema.optional(boundedText(100)),
    }),
    success: Schema.Struct({
      people: Schema.Array(stagePerson),
      /** how many there are, of whom the first are given */
      many: Schema.Number,
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.post(
    'findPhasePeopleByNumber',
    '/assessment/batches/:batchId/phases/people/found',
    {
      params: Schema.Struct({ batchId: uuidInput }),
      payload: Schema.Struct({
        numbers: Schema.Array(
          Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64)),
        ).check(Schema.isMaxLength(MAX_NUMBERS_PASTED)),
      }),
      success: Schema.Struct({
        people: Schema.Array(stagePerson),
        /** nobody on the roster has these */
        missing: Schema.Array(Schema.String),
      }),
      error: [BatchNotFound, AccessDenied],
    },
  ).middleware(Authenticated),
  // who a choice comes to, one by one: what a stage keeps is people, and a
  // unit is only the ones who stand in it at that moment
  HttpApiEndpoint.post('choosePhasePeople', '/assessment/batches/:batchId/phases/people/chosen', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: chosenPeople,
    success: Schema.Struct({ participantIds: Schema.Array(Schema.String) }),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // advancement replaces which phase is current, one boundary at a time
  HttpApiEndpoint.put('advancePhase', '/assessment/batches/:batchId/phase', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: Schema.Struct({
      to: uuidInput,
      force: Schema.optional(Schema.Boolean),
      reason: Schema.optional(boundedText(500)),
    }),
    success: Schema.Struct({ phases: Schema.Array(phaseView) }),
    error: [BatchNotFound, PhaseNotFound, AdvanceInvalid, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getTimeline', '/assessment/batches/:batchId/timeline', {
    params: Schema.Struct({ batchId: uuidInput }),
    success: Schema.Struct({ timeline: Schema.Array(timelineEntry) }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listTemplates', '/assessment/phase-templates', {
    query: Schema.Struct({ ...pageQuery, kind: Schema.optional(templateKind) }),
    success: pageOf(templateView),
    error: [AccessDenied, BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('createTemplate', '/assessment/phase-templates', {
    payload: Schema.Struct({
      name: trimmedName(100),
      kind: Schema.optional(templateKind),
      phases: phaseSpecs,
    }),
    success: Schema.Struct({ template: templateView }),
    error: [AccessDenied, TemplateConflict, PlanInvalid, BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.patch('updateTemplate', '/assessment/phase-templates/:templateId', {
    params: Schema.Struct({ templateId: uuidInput }),
    payload: changed(
      {
        name: Schema.optional(trimmedName(100)),
        phases: Schema.optional(phaseSpecs),
      },
      ['name', 'phases'],
    ),
    success: Schema.Struct({ template: templateView }),
    error: [TemplateNotFound, TemplateConflict, PlanInvalid, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.delete('deleteTemplate', '/assessment/phase-templates/:templateId', {
    params: Schema.Struct({ templateId: uuidInput }),
    success: Schema.Struct({ ok: Schema.Literal(true) }),
    error: [TemplateNotFound, AccessDenied],
  }).middleware(Authenticated),
] as const
