import { defineEntity } from '@mikro-orm/core'

// What assist keeps of the work a model did for somebody.
//
// A run is one request - these rules, for this batch - and its progress. The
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
    batchId: p.uuid(),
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
  ],
  indexes: [
    {
      name: 'idx_assist_runs_batch_created',
      expression:
        'create index idx_assist_runs_batch_created on assist_runs (tenant_id, batch_id, created_at desc, id desc)',
    },
    {
      name: 'idx_assist_runs_claimable',
      expression: `create index idx_assist_runs_claimable on assist_runs (created_at) where status in ('queued', 'running')`,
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

/** the temporary copy of what one run sent: pasted text, or one picture */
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
      expression: `(kind = 'text' AND text IS NOT NULL AND bytes IS NULL) OR (kind = 'image' AND bytes IS NOT NULL AND media_type IS NOT NULL AND text IS NULL)`,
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
    revision: p.integer(),
    idempotencyKey: p.uuid(),
    itemId: p.uuid(),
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
  ],
})

export const entities = [
  AssistRun,
  AssistRunStep,
  AssistInput,
  AssistCandidate,
  AssistCandidateRevision,
  AssistAdoption,
] as const
