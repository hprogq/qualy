import type { createTestContext } from '@qualy/plugin-database/testkit'

// The rows a stored question revision hangs on, written straight to the
// tables: for suites that ask what a plan already in the column is worth,
// and never go through the save that would have put it there.

type TestDatabase = Awaited<ReturnType<typeof createTestContext>>

/** one question of one round, and an account to have written it */
export const storedQuestion = async (db: TestDatabase, slug: string) => {
  const one = async (sql: string, values: unknown[] = []) =>
    (await db.row<{ id: string }>(sql, values)).id
  const tenantId = await one(`insert into tenants (slug, name) values ($1, $1) returning id`, [
    slug,
  ])
  const orgTypeId = await one(
    `insert into org_types (tenant_id, name) values ($1, 'Unit') returning id`,
    [tenantId],
  )
  const nodeId = await one(
    `insert into org_nodes (tenant_id, org_type_id, name, path, depth)
     values ($1, $2, 'Unit', 'unit', 0) returning id`,
    [tenantId, orgTypeId],
  )
  const userTypeId = await one(
    `insert into user_types (tenant_id, code, name, placement_mode)
     values ($1, 'staff', 'Staff', 'unrestricted') returning id`,
    [tenantId],
  )
  const userId = await one(
    `insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
     values ($1, 'Li Si', $2, $3) returning id`,
    [tenantId, userTypeId, nodeId],
  )
  const batchId = await one(
    `insert into assessment_batches (tenant_id, name, material_range)
     values ($1, 'Round', daterange('2026-03-01', '2026-09-01')) returning id`,
    [tenantId],
  )
  const groupId = await one(
    `insert into score_groups (tenant_id, batch_id, name) values ($1, $2, 'Group') returning id`,
    [tenantId, batchId],
  )
  const itemId = await one(
    `insert into assessment_items (tenant_id, batch_id, item_type, title, score_group_id, status)
     values ($1, $2, 'evidence', 'Question', $3, 'active') returning id`,
    [tenantId, batchId, groupId],
  )
  return { tenantId, batchId, itemId, userId }
}

/** its first revision, holding exactly the configuration and plan given */
export const storedRevision = async (
  db: TestDatabase,
  question: Awaited<ReturnType<typeof storedQuestion>>,
  scoring: { readonly config: unknown; readonly plan: unknown },
) =>
  (
    await db.row<{ id: string }>(
      `insert into assessment_item_revisions
         (tenant_id, item_id, revision_no, entry_channels, form_config, scoring_config, scoring_plan, review_policy, display_config, created_by)
       values ($1, $2, 1, '["administrative"]', '{}', $3::jsonb, $4::jsonb, '{}', '{}', $5) returning id`,
      [
        question.tenantId,
        question.itemId,
        JSON.stringify(scoring.config),
        JSON.stringify(scoring.plan),
        question.userId,
      ],
    )
  ).id
