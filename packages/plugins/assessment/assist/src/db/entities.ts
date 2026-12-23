import { defineEntity } from '@mikro-orm/core'

// What is kept of the work a model did for somebody before there was an
// assistant. Nothing makes a new row in any of these tables; the sweep in
// server/retention.ts takes away what has run out.
//
// A run is one request - these rules, for this batch; this formula, for its
// author - and its progress. The
// input is a temporary copy of what was sent, kept no longer than the run's
// own retention. A candidate is one question the model proposed; every edit
// a person makes is a new revision of it, and the model's own answer is the
// first. An adoption says which revision became which question, and stays
// after the drafts around it are gone, so a question can always be traced to
// what it was adopted from.
//
// No foreign keys to tenants or batches, and none to items: the records here
// outlive what they point at by their own rules, and assist is the one that
// decides when they go.

const p = defineEntity.properties

export const AssistRun = defineEntity({
  name: 'AssistRun',
  tableName: 'assist_runs',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: p.uuid(),
    /** the batch a question-drafting run is for; null for any other purpose */
    batchId: p.uuid().nullable(),
    /** the formula a formula run is for, and the draft revision it read */
    functionId: p.uuid().nullable(),
    baseDraftRevision: p.integer().nullable(),
    /**
     * The exchange a formula run goes on: the id of the run that began it.
     * Null for a run that begins one, and for runs kept before exchanges
     * were told apart - each of those is an exchange of its own.
     */
    conversationId: p.uuid().nullable(),
    /** the gateway purpose the run calls for */
    purpose: p.string().length(63),
    /** the prompt wording, so an answer can be read against what was asked */
    promptVersion: p.string().length(31),
    status: p.string().length(15).default('queued'),
    /** the tenant switch generation the run was started under */
    llmGeneration: p.integer(),
    createdByUserId: p.uuid(),
    createdAt: p.datetime(),
    /** which worker holds the run, and until when; a lease past its time is anybody's */
    leaseOwner: p.string().length(63).nullable(),
    leaseGeneration: p.integer().default(0),
    leaseExpiresAt: p.datetime().nullable(),
    attempts: p.integer().default(0),
    startedAt: p.datetime().nullable(),
    finishedAt: p.datetime().nullable(),
    /** why it did not succeed, as a code */
    errorCode: p.string().length(63).nullable(),
    /** when what it produced and was not adopted is deleted */
    expiresAt: p.datetime().nullable(),
  },
  checks: [
    {
      name: 'chk_assist_runs_status',
      expression: `status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')`,
    },
    {
      // each purpose is scoped to one kind of thing, and only that kind
      name: 'chk_assist_runs_scope',
      expression: `(purpose = 'assessment-assist.item-proposal' AND batch_id IS NOT NULL AND function_id IS NULL AND base_draft_revision IS NULL) OR (purpose = 'assessment-assist.formula-candidate' AND batch_id IS NULL AND function_id IS NOT NULL AND base_draft_revision IS NOT NULL)`,
    },
  ],
  indexes: [
    {
      name: 'idx_assist_runs_function_created',
      expression:
        'create index idx_assist_runs_function_created on assist_runs (tenant_id, function_id, created_at desc, id desc) where function_id is not null',
    },
    {
      name: 'idx_assist_runs_conversation',
      expression:
        'create index idx_assist_runs_conversation on assist_runs (tenant_id, conversation_id, created_at) where conversation_id is not null',
    },
    {
      name: 'idx_assist_runs_batch_created',
      expression:
        'create index idx_assist_runs_batch_created on assist_runs (tenant_id, batch_id, created_at desc, id desc)',
    },
    {
      name: 'idx_assist_runs_claimable',
      // spelled as the migration that made it, so the two definitions postgres
      // keeps of it compare equal
      expression: `create index idx_assist_runs_claimable on assist_runs (created_at) where (status)::text = ANY ((ARRAY['queued'::character varying, 'running'::character varying])::text[])`,
    },
    {
      name: 'idx_assist_runs_expires',
      expression:
        'create index idx_assist_runs_expires on assist_runs (expires_at) where expires_at is not null',
    },
  ],
})

/** one thing a run did, in order; codes only, the screen says them */
export const AssistRunStep = defineEntity({
  name: 'AssistRunStep',
  tableName: 'assist_run_steps',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: p.uuid(),
    runId: p.uuid(),
    seq: p.integer(),
    code: p.string().length(31),
    at: p.datetime(),
  },
  indexes: [
    {
      name: 'uq_assist_run_steps_run_seq',
      expression:
        'create unique index uq_assist_run_steps_run_seq on assist_run_steps (run_id, seq)',
    },
  ],
})

/**
 * The temporary copy of what one run sent: pasted text, one picture, or a
 * formula request - what it asks, the draft it read, the cases and the rule.
 */
export const AssistInput = defineEntity({
  name: 'AssistInput',
  tableName: 'assist_inputs',
  properties: {
    runId: p.uuid().primary(),
    tenantId: p.uuid(),
    kind: p.string().length(15),
    text: p.text().nullable(),
    mediaType: p.string().length(63).nullable(),
    bytes: p.blob().nullable(),
    /** sha256 of what was sent, hex */
    digest: p.string().length(64),
    size: p.integer(),
  },
  checks: [
    {
      name: 'chk_assist_inputs_kind',
      expression: `(kind IN ('text', 'formula') AND text IS NOT NULL AND bytes IS NULL) OR (kind = 'image' AND bytes IS NOT NULL AND media_type IS NOT NULL AND text IS NULL)`,
    },
  ],
})

/** one question a run proposed */
export const AssistCandidate = defineEntity({
  name: 'AssistCandidate',
  tableName: 'assist_candidates',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: p.uuid(),
    batchId: p.uuid(),
    runId: p.uuid(),
    /** where in the model's answer it came */
    position: p.integer(),
    createdAt: p.datetime(),
  },
  indexes: [
    {
      name: 'idx_assist_candidates_run',
      expression: 'create index idx_assist_candidates_run on assist_candidates (run_id, position)',
    },
  ],
})

/** one version of a candidate: the model's, then each a person saved */
export const AssistCandidateRevision = defineEntity({
  name: 'AssistCandidateRevision',
  tableName: 'assist_candidate_revisions',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: p.uuid(),
    candidateId: p.uuid(),
    revision: p.integer(),
    /** the proposal, as the candidate schema decodes it */
    proposal: p.json<Record<string, unknown>>(),
    scoreGroupId: p.uuid().nullable(),
    /** the question whose review route it takes */
    policyItemId: p.uuid().nullable(),
    /** model or person */
    author: p.string().length(15),
    createdByUserId: p.uuid().nullable(),
    createdAt: p.datetime(),
  },
  checks: [
    {
      name: 'chk_assist_candidate_revisions_author',
      expression: `(author = 'model' AND created_by_user_id IS NULL) OR (author = 'person' AND created_by_user_id IS NOT NULL)`,
    },
  ],
  indexes: [
    {
      name: 'uq_assist_candidate_revisions_candidate_revision',
      expression:
        'create unique index uq_assist_candidate_revisions_candidate_revision on assist_candidate_revisions (candidate_id, revision)',
    },
  ],
})

/**
 * Which revision of a candidate became which question.
 *
 * One per candidate, and one per idempotency key: asking twice - a retry
 * after a lost response, a second press - finds the first answer.
 */
export const AssistAdoption = defineEntity({
  name: 'AssistAdoption',
  tableName: 'assist_adoptions',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: p.uuid(),
    candidateId: p.uuid(),
    /** the confirmed candidate revision recorded when this adoption completed */
    revision: p.integer(),
    /** the candidate revision the administrator opened before editing; null for legacy adoptions */
    baseRevision: p.integer().nullable(),
    idempotencyKey: p.uuid(),
    itemId: p.uuid(),
    /** the exact first assessment_item_revisions.id created at adoption time, if one was created */
    itemRevisionId: p.uuid().nullable(),
    /** sha256 of canonical (baseRevision, normalized CreateItemPayload); distinguishes equivalent retries from conflicting submissions */
    submissionDigest: p.string().length(64).nullable(),
    /** creation-time fields not stored on assessment_item_revisions (title, scoreGroupId, maxEntries, itemType) */
    createdMeta: p.json<Record<string, unknown>>().nullable(),
    adoptedByUserId: p.uuid(),
    adoptedAt: p.datetime(),
  },
  indexes: [
    {
      name: 'uq_assist_adoptions_candidate',
      expression:
        'create unique index uq_assist_adoptions_candidate on assist_adoptions (candidate_id)',
    },
    {
      name: 'uq_assist_adoptions_key',
      expression:
        'create unique index uq_assist_adoptions_key on assist_adoptions (tenant_id, idempotency_key)',
    },
    {
      name: 'idx_assist_adoptions_item',
      expression: 'create index idx_assist_adoptions_item on assist_adoptions (tenant_id, item_id)',
    },
  ],
})

/**
 * One round of a formula run: the source a generation made, what the model
 * said beside it, and what trying it established. Kept as the run's other
 * temporary records are, and gone with them.
 */
export const AssistFormulaRound = defineEntity({
  name: 'AssistFormulaRound',
  tableName: 'assist_formula_rounds',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: p.uuid(),
    runId: p.uuid(),
    /** which generation of the run made it, from 1 */
    generation: p.integer(),
    source: p.text(),
    /** the model's answer as the candidate schema decodes it */
    answer: p.json<Record<string, unknown>>(),
    /** what trying it established; null when the infrastructure could not try it */
    verdict: p.json<Record<string, unknown>>().nullable(),
    evaluationError: p.string().length(63).nullable(),
    createdAt: p.datetime(),
  },
  checks: [
    {
      name: 'chk_assist_formula_rounds_tried',
      expression: '(verdict IS NULL) <> (evaluation_error IS NULL)',
    },
  ],
  indexes: [
    {
      name: 'uq_assist_formula_rounds_run_generation',
      expression:
        'create unique index uq_assist_formula_rounds_run_generation on assist_formula_rounds (run_id, generation)',
    },
  ],
})

/**
 * Written by an earlier flow, in which a model proposed a new formula's
 * contract for a person to settle before any source was asked for. Nothing
 * reads or writes it now; the table stays until it is dropped.
 */
export const AssistFormulaProposal = defineEntity({
  name: 'AssistFormulaProposal',
  tableName: 'assist_formula_proposals',
  properties: {
    runId: p.uuid().primary(),
    tenantId: p.uuid(),
    /** the proposal as the proposal schema decodes it */
    proposal: p.json<Record<string, unknown>>(),
    createdAt: p.datetime(),
  },
})

/**
 * Written by an earlier flow, in which a round was saved as a draft on the
 * server. A proposal now goes into the formula's editor and is saved there,
 * and the draft's own history says which it was. Nothing reads or writes
 * this now; the table stays until it is dropped.
 */
export const AssistFormulaAdoption = defineEntity({
  name: 'AssistFormulaAdoption',
  tableName: 'assist_formula_adoptions',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: p.uuid(),
    roundId: p.uuid(),
    functionId: p.uuid(),
    /** the draft revision the save was made over, and the one it made */
    fromDraftRevision: p.integer(),
    draftRevision: p.integer(),
    idempotencyKey: p.uuid(),
    adoptedByUserId: p.uuid(),
    adoptedAt: p.datetime(),
  },
  indexes: [
    {
      name: 'uq_assist_formula_adoptions_round',
      expression:
        'create unique index uq_assist_formula_adoptions_round on assist_formula_adoptions (round_id)',
    },
    {
      name: 'uq_assist_formula_adoptions_key',
      expression:
        'create unique index uq_assist_formula_adoptions_key on assist_formula_adoptions (tenant_id, idempotency_key)',
    },
  ],
})

export const entities = [
  AssistRun,
  AssistRunStep,
  AssistInput,
  AssistCandidate,
  AssistCandidateRevision,
  AssistAdoption,
  AssistFormulaRound,
  AssistFormulaProposal,
  AssistFormulaAdoption,
] as const
