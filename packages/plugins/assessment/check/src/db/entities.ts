import { defineEntity } from '@mikro-orm/core'
import type { Finding } from '../finding.ts'
import type { Reading } from '../reading.ts'

// What holding claims against their material leaves behind: whether a round
// has it at all, what was read, what was found of each claim, and every
// question that was asked with its answer.
//
// All of it is kept for three years, whatever anybody decides afterwards
// (assessment-design §32.130 ③): somebody who takes their consent back is not
// checked again and nothing found of them is shown any more, and what
// happened until then can still be accounted for. So nothing here is
// rewritten. A decision is a new row, a second look at a claim is a new row,
// and the one before says when it was set aside.
//
// No foreign keys to the claims. A record of what a model was asked must not
// go away with what it was asked about, and must not keep anybody from
// deleting that either.

const p = defineEntity.properties

/** whether claims of a round are held against their material: the last row counts, and none is no */
export const CheckPolicy = defineEntity({
  name: 'CheckPolicy',
  tableName: 'check_policies',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: p.uuid(),
    batchId: p.uuid(),
    enabled: p.boolean(),
    /** whether a claim is held against the other claims of its person as well */
    repeats: p.boolean().default(false),
    /** the rounds besides this one those may be of; the rest have nothing to do with it */
    repeatRounds: p.array().columnType('uuid[]').defaultRaw(`'{}'::uuid[]`),
    changedAt: p.datetime(),
    changedBy: p.uuid(),
  },
  indexes: [
    {
      name: 'idx_check_policies_round',
      expression:
        'create index idx_check_policies_round on check_policies (tenant_id, batch_id, id desc)',
    },
  ],
})

/**
 * What people said while they were asked for each round by itself. Nobody is
 * any more: it is theirs to say once, for every round (../agreement.ts), and
 * nothing is written here. What was said is kept for its three years.
 */
export const CheckChoice = defineEntity({
  name: 'CheckChoice',
  tableName: 'check_choices',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: p.uuid(),
    batchId: p.uuid(),
    userId: p.uuid(),
    choice: p.string().length(15),
    /** the terms they were shown when they agreed, by what makes each the same one */
    terms: p.array().columnType('text[]'),
    madeAt: p.datetime(),
  },
  checks: [
    {
      name: 'chk_check_choices_choice',
      expression: `choice IN ('agreed', 'declined', 'withdrawn')`,
    },
  ],
  indexes: [
    {
      name: 'idx_check_choices_person',
      expression:
        'create index idx_check_choices_person on check_choices (tenant_id, batch_id, user_id, id desc)',
    },
  ],
})

/**
 * One page of one file, as a model copied it. A file never changes, so it is
 * read once, whichever claims and rounds it turns up in.
 */
export const MaterialReading = defineEntity({
  name: 'MaterialReading',
  tableName: 'material_readings',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: p.uuid(),
    attachmentId: p.uuid(),
    /** from 1; pictures inside a text document are counted like pages */
    page: p.integer(),
    /** the wording it was asked with: another wording reads it anew */
    prompt: p.string().length(63),
    reading: p.json<Reading>(),
    readAt: p.datetime(),
  },
  indexes: [
    {
      name: 'uq_material_readings_page',
      expression:
        'create unique index uq_material_readings_page on material_readings (tenant_id, attachment_id, page, prompt)',
    },
    {
      name: 'idx_material_readings_read',
      expression: 'create index idx_material_readings_read on material_readings (read_at)',
    },
  ],
})

/** one look at one claim in one round, with everything that was found */
export const ReviewCheck = defineEntity({
  name: 'ReviewCheck',
  tableName: 'review_checks',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: p.uuid(),
    batchId: p.uuid(),
    entryId: p.uuid(),
    instanceId: p.uuid(),
    subjectUserId: p.uuid(),
    state: p.string().length(15),
    /**
     * What it was held against: digests of the claim with its material, of
     * what the question is judged by, of the words that were to be answered,
     * and of the person's other claims. Any of them reading differently now is
     * a reason to look again.
     */
    material: p.string().length(64),
    basis: p.string().length(64),
    words: p.string().length(64),
    /** and of the other claims it was held against; empty where it was to be held against none */
    beside: p.string().length(64).default(''),
    finding: p.json<Finding>(),
    /** why it came to nothing, as a code */
    reason: p.string().length(63).nullable(),
    startedAt: p.datetime(),
    finishedAt: p.datetime().nullable(),
    /** when another look took its place, or what it rested on stopped holding */
    setAsideAt: p.datetime().nullable(),
  },
  checks: [
    {
      name: 'chk_review_checks_state',
      expression: `state IN ('working', 'ready', 'failed')`,
    },
  ],
  indexes: [
    {
      // one of them speaks for a round at a time
      name: 'uq_review_checks_standing',
      expression:
        'create unique index uq_review_checks_standing on review_checks (tenant_id, instance_id) where set_aside_at is null',
    },
    {
      name: 'idx_review_checks_person',
      expression:
        'create index idx_review_checks_person on review_checks (tenant_id, batch_id, subject_user_id) where set_aside_at is null',
    },
    {
      name: 'idx_review_checks_entry',
      expression: 'create index idx_review_checks_entry on review_checks (tenant_id, entry_id, id)',
    },
    {
      name: 'idx_review_checks_started',
      expression: 'create index idx_review_checks_started on review_checks (started_at)',
    },
  ],
})

/**
 * One question and its answer, word for word. A picture that went with it is
 * named and not kept again: the file it was made from is where it always was.
 */
export const CheckExchange = defineEntity({
  name: 'CheckExchange',
  tableName: 'check_exchanges',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: p.uuid(),
    /** the look it was asked for */
    checkId: p.uuid(),
    /** the gateway's own record of the call: which model, what it cost, how long it took */
    callId: p.uuid(),
    step: p.string().length(31),
    prompt: p.string().length(63),
    asked: p.text(),
    /** every picture that went with it, in order: a file, a page of it, and the part where it was one */
    pictures: p.array().columnType('text[]'),
    answered: p.text(),
    at: p.datetime(),
  },
  indexes: [
    {
      name: 'idx_check_exchanges_check',
      expression:
        'create index idx_check_exchanges_check on check_exchanges (tenant_id, check_id, at)',
    },
    {
      name: 'idx_check_exchanges_at',
      expression: 'create index idx_check_exchanges_at on check_exchanges (at)',
    },
  ],
})

export const entities = [
  CheckPolicy,
  CheckChoice,
  MaterialReading,
  ReviewCheck,
  CheckExchange,
] as const
