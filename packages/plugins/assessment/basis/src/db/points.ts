import { defineEntity } from '@mikro-orm/core'
import { Tenant } from '@qualy/plugin-org/db'

// What the people who run a round agreed its claims are judged by: a list for
// the whole round and one for each question (assessment-design §32.130 ①).

const p = defineEntity.properties

/** the tenant a row belongs to, cascading when the tenant goes */
export const tenantOf = (foreignKeyName: string) => () =>
  p
    .manyToOne(Tenant)
    .joinColumns('tenant_id')
    .referencedColumnNames('id')
    .foreignKeyName(foreignKeyName)
    .deleteRule('cascade')

/**
 * One of them, as it stands. A claim that was held against one keeps the
 * words it was held against, so a point taken off a list stays where it is
 * and only says when it was taken off.
 */
export const ReviewPoint = defineEntity({
  name: 'ReviewPoint',
  tableName: 'review_points',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('review_points_tenant_id_tenants_id_fkey'),
    batchId: p.uuid(),
    /** the question it is for; null where it is for every question of the round */
    itemId: p.uuid().nullable(),
    /** a condition is checked one by one, a method only says how to classify or count */
    kind: p.string().length(15),
    text: p.string().length(1000),
    position: p.integer(),
    /** one more with every change of its kind or its words */
    revision: p.integer().default(1),
    updatedAt: p.datetime(),
    updatedBy: p.uuid(),
    removedAt: p.datetime().nullable(),
    removedBy: p.uuid().nullable(),
  },
  checks: [
    { name: 'chk_review_points_kind', expression: `kind IN ('condition', 'method')` },
    { name: 'chk_review_points_text_not_blank', expression: `btrim(text) <> ''` },
    { name: 'chk_review_points_revision', expression: 'revision >= 1' },
    {
      name: 'chk_review_points_removed_shape',
      expression: '(removed_at IS NULL) = (removed_by IS NULL)',
    },
  ],
  indexes: [
    {
      name: 'uq_review_points_tenant_id_id',
      expression:
        'create unique index uq_review_points_tenant_id_id on review_points (tenant_id, id)',
    },
    {
      name: 'idx_review_points_list',
      expression:
        'create index idx_review_points_list on review_points (tenant_id, batch_id, item_id, position) where removed_at is null',
    },
  ],
})

/** what one said at each of its revisions, for whoever was judged by it then */
export const ReviewPointVersion = defineEntity({
  name: 'ReviewPointVersion',
  tableName: 'review_point_versions',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('review_point_versions_tenant_id_tenants_id_fkey'),
    pointId: p.uuid(),
    revision: p.integer(),
    kind: p.string().length(15),
    text: p.string().length(1000),
    writtenAt: p.datetime(),
    writtenBy: p.uuid(),
  },
  indexes: [
    {
      name: 'uq_review_point_versions_revision',
      expression:
        'create unique index uq_review_point_versions_revision on review_point_versions (tenant_id, point_id, revision)',
    },
  ],
})

export const reviewPointKeys = [
  // a round that is deleted while it is a draft takes its lists with it
  `alter table review_points add constraint fk_review_points_batch
     foreign key (tenant_id, batch_id) references assessment_batches (tenant_id, id) on delete cascade`,
  `alter table review_points add constraint fk_review_points_item
     foreign key (tenant_id, batch_id, item_id)
     references assessment_items (tenant_id, batch_id, id) on delete cascade`,
  `alter table review_point_versions add constraint fk_review_point_versions_point
     foreign key (tenant_id, point_id) references review_points (tenant_id, id) on delete cascade`,
]
