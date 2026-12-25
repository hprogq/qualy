import { defineEntity } from '@mikro-orm/core'
import { Tenant } from '@qualy/plugin-org/db'
import type { Audience } from '../audience.ts'
import type { FrozenAccount, FrozenRound } from '../content.ts'

// What was published of a round, and what is shown of it.
//
// The first two tables are the copy: once a publication was confirmed the
// database refuses to change either (db/baseline/0001_publication_kept.sql).
// What an administrator may still decide - its name and notes, when it closes
// and who sees what of whom - stands on the publication beside it, and every
// one of those decisions is kept with it. When each person first saw theirs is
// kept too, and is as little to be changed (0002_publication_views.sql).

const p = defineEntity.properties

const tenantOf = (foreignKeyName: string) => () =>
  p
    .manyToOne(Tenant)
    .joinColumns('tenant_id')
    .referencedColumnNames('id')
    .foreignKeyName(foreignKeyName)
    .deleteRule('cascade')

export const AssessmentPublication = defineEntity({
  name: 'AssessmentPublication',
  tableName: 'assessment_publications',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('assessment_publications_tenant_id_tenants_id_fkey'),
    batchId: p.uuid(),
    name: p.string().length(100),
    /** what people are told beside the results, as markdown */
    notes: p.text().default(''),

    /** the moment the round is shown as of, and its last change up to then */
    asOf: p.datetime(),
    position: p.bigint(),
    round: p.json<FrozenRound>(),
    people: p.integer(),
    contentHash: p.string().length(64),
    madeAt: p.datetime(),
    madeBy: p.uuid(),

    /** what others' results are opened to, and to whom */
    audience: p.json<Audience>(),
    /** a stage of the round it is open for; no key, since a stage may be taken out of a plan */
    stageId: p.uuid().nullable(),
    opensAt: p.datetime().nullable(),
    closesAt: p.datetime().nullable(),
    /** moves with every decision above, so that two people do not decide over each other */
    revision: p.integer().default(1),

    confirmedAt: p.datetime().nullable(),
    confirmedBy: p.uuid().nullable(),
    endedAt: p.datetime().nullable(),
    endedBy: p.uuid().nullable(),
    /** said to everybody who could see it */
    endReason: p.string().length(500).nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
    updatedAt: p.datetime().defaultRaw('now()'),
  },
  checks: [
    { name: 'chk_assessment_publications_name_not_blank', expression: `btrim(name) <> ''` },
    { name: 'chk_assessment_publications_people', expression: 'people >= 1' },
    {
      name: 'chk_assessment_publications_timing',
      expression: `(stage_id IS NULL OR (opens_at IS NULL AND closes_at IS NULL)) AND (opens_at IS NULL OR closes_at IS NULL OR opens_at < closes_at)`,
    },
    {
      name: 'chk_assessment_publications_confirmed',
      expression: `(confirmed_at IS NULL) = (confirmed_by IS NULL) AND (confirmed_at IS NULL OR stage_id IS NOT NULL OR opens_at IS NOT NULL)`,
    },
    {
      name: 'chk_assessment_publications_ended',
      expression: `(ended_at IS NULL AND ended_by IS NULL AND end_reason IS NULL) OR (confirmed_at IS NOT NULL AND ended_at IS NOT NULL AND ended_by IS NOT NULL AND btrim(end_reason) <> '')`,
    },
  ],
  indexes: [
    {
      name: 'uq_assessment_publications_tenant_id_id',
      expression:
        'create unique index uq_assessment_publications_tenant_id_id on assessment_publications (tenant_id, id)',
    },
    {
      name: 'idx_assessment_publications_batch',
      expression:
        'create index idx_assessment_publications_batch on assessment_publications (tenant_id, batch_id, created_at desc)',
    },
  ],
})

/** one person of a publication, with everything their page and any list says of them */
export const AssessmentPublicationAccount = defineEntity({
  name: 'AssessmentPublicationAccount',
  tableName: 'assessment_publication_accounts',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('assessment_publication_accounts_tenant_id_tenants_id_fkey'),
    publicationId: p.uuid(),
    participantId: p.uuid(),
    /** who may read it as their own; no key, so it outlives the account */
    userId: p.uuid(),
    displayName: p.string().length(255),
    businessNo: p.string().length(64).nullable(),
    units: p.json<FrozenAccount['units']>(),
    total: p.decimal().precision(14).scale(2),
    groups: p.json<FrozenAccount['groups']>(),
    items: p.json<FrozenAccount['items']>(),
    account: p.json<FrozenAccount['account']>(),
    claims: p.json<FrozenAccount['claims']>(),
    factsHash: p.string().length(64),
    contentHash: p.string().length(64),
  },
  indexes: [
    {
      name: 'uq_assessment_publication_accounts_participant',
      expression:
        'create unique index uq_assessment_publication_accounts_participant on assessment_publication_accounts (tenant_id, publication_id, participant_id)',
    },
    {
      name: 'uq_assessment_publication_accounts_user',
      expression:
        'create unique index uq_assessment_publication_accounts_user on assessment_publication_accounts (tenant_id, publication_id, user_id)',
    },
    {
      name: 'idx_assessment_publication_accounts_total',
      expression:
        'create index idx_assessment_publication_accounts_total on assessment_publication_accounts (tenant_id, publication_id, total desc)',
    },
  ],
})

/**
 * When somebody first had their own result of a publication before them. Kept
 * once and never moved (§32.123): it is what a dispute is settled by, and
 * says nothing of how often they came back.
 */
export const AssessmentPublicationView = defineEntity({
  name: 'AssessmentPublicationView',
  tableName: 'assessment_publication_views',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('assessment_publication_views_tenant_id_tenants_id_fkey'),
    publicationId: p.uuid(),
    participantId: p.uuid(),
    seenAt: p.datetime(),
  },
  indexes: [
    {
      name: 'uq_assessment_publication_views_participant',
      expression:
        'create unique index uq_assessment_publication_views_participant on assessment_publication_views (tenant_id, publication_id, participant_id)',
    },
  ],
})

/** who decided what about a publication, in the order it was decided */
export const AssessmentPublicationEvent = defineEntity({
  name: 'AssessmentPublicationEvent',
  tableName: 'assessment_publication_events',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('assessment_publication_events_tenant_id_tenants_id_fkey'),
    publicationId: p.uuid(),
    kind: p.string().length(16),
    actorId: p.uuid(),
    /** what it was before and is after, or what a check found */
    details: p.json<Record<string, unknown>>().defaultRaw(`'{}'`),
    occurredAt: p.datetime().defaultRaw('now()'),
  },
  checks: [
    {
      name: 'chk_assessment_publication_events_kind',
      expression: `kind IN ('made', 'remade', 'changed', 'checked', 'confirmed', 'withdrawn', 'ended')`,
    },
  ],
  indexes: [
    {
      name: 'idx_assessment_publication_events_publication',
      expression:
        'create index idx_assessment_publication_events_publication on assessment_publication_events (tenant_id, publication_id, occurred_at desc, id desc)',
    },
  ],
})

export const compositeForeignKeys = [
  `alter table assessment_publications add constraint fk_assessment_publications_batch
     foreign key (tenant_id, batch_id) references assessment_batches (tenant_id, id) on delete cascade`,
  `alter table assessment_publication_accounts add constraint fk_assessment_publication_accounts_publication
     foreign key (tenant_id, publication_id) references assessment_publications (tenant_id, id) on delete cascade`,
  `alter table assessment_publication_views add constraint fk_assessment_publication_views_account
     foreign key (tenant_id, publication_id, participant_id)
     references assessment_publication_accounts (tenant_id, publication_id, participant_id) on delete cascade`,
  `alter table assessment_publication_events add constraint fk_assessment_publication_events_publication
     foreign key (tenant_id, publication_id) references assessment_publications (tenant_id, id) on delete cascade`,
]

export const entities = [
  AssessmentPublication,
  AssessmentPublicationAccount,
  AssessmentPublicationView,
  AssessmentPublicationEvent,
] as const
