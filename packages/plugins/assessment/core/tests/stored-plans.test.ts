import { inspect } from 'node:util'
import { Effect, Exit, Schema } from 'effect'
import { describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { transaction } from '@qualy/plugin-database/server'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
import { CalculatorRuntimeError, type CalculatorRegistration } from '../src/plugin.ts'
import { auditStoredPlans, sweepScoringPlans } from '../src/scoring/backfill.ts'
import { builtinAggregators, builtinCalculators } from '../src/scoring/builtins.ts'
import { semanticPlanBody } from '../src/scoring/plan.ts'
import { testDefinitions, testRuntime } from './support/catalogs.ts'

// What stands between a stored plan and a results page: every plan is read,
// and its calculator asked about it, before the port opens.

describe.runIf(postgresAvailable)('the stored-plan boot gate', () => {
  it('refuses ready while any frozen plan is unreadable or names an absent driver', async () => {
    const db = await createTestContext('plan-driver-gate')
    try {
      const one = async (sql: string, values: unknown[] = []) =>
        (await db.row<{ id: string }>(sql, values)).id
      const tenant = await one(
        `insert into tenants (slug, name) values ('gate', 'Gate') returning id`,
      )
      const orgType = await one(
        `insert into org_types (tenant_id, name) values ($1, 'Class') returning id`,
        [tenant],
      )
      const node = await one(
        `insert into org_nodes (tenant_id, org_type_id, name, path, depth)
         values ($1, $2, 'Class', 'gate', 0) returning id`,
        [tenant, orgType],
      )
      const userType = await one(
        `insert into user_types (tenant_id, code, name, placement_mode)
         values ($1, 'student', 'Student', 'unrestricted') returning id`,
        [tenant],
      )
      const user = await one(
        `insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
         values ($1, 'Li Si', $2, $3) returning id`,
        [tenant, userType, node],
      )
      const batch = await one(
        `insert into assessment_batches (tenant_id, name, material_range)
         values ($1, 'Gate rounds', daterange('2026-03-01', '2026-09-01')) returning id`,
        [tenant],
      )
      const group = await one(
        `insert into score_groups (tenant_id, batch_id, name) values ($1, $2, '学业') returning id`,
        [tenant, batch],
      )
      const item = await one(
        `insert into assessment_items (tenant_id, batch_id, item_type, title, score_group_id, status)
         values ($1, $2, 'evidence', '竞赛', $3, 'active') returning id`,
        [tenant, batch, group],
      )
      // start from a REAL plan: the sweep compiles it through the shipped
      // compiler, so the deep reader passes and what remains under test is
      // exactly the gate in question
      const revision = await one(
        `insert into assessment_item_revisions
           (tenant_id, item_id, revision_no, entry_channels, form_config, scoring_config, review_policy, display_config, created_by)
         values ($1, $2, 1, '["participant"]', '{}',
                 '{"calculator":{"ref":"fixed@1","config":{"value":"3"}},"aggregator":{"ref":"sum@1","config":{}}}',
                 '{}', '{}', $3) returning id`,
        [tenant, item, user],
      )
      const catalogs = {
        itemTypes: new Map(),
        definitions: testDefinitions([...builtinCalculators], builtinAggregators),
        ...testRuntime([...builtinCalculators]),
      }
      const provided = <A, E>(effect: Effect.Effect<A, E, unknown>) =>
        Effect.runPromiseExit(
          Effect.provide(
            effect.pipe(
              Effect.catchTag('QueryFailed' as never, (error) => Effect.die(error)),
              (one) => transaction(one as never),
            ) as never,
            db.services,
          ),
        )
      expect(Exit.isSuccess(await provided(sweepScoringPlans(catalogs)))).toBe(true)
      const audit = () => provided(auditStoredPlans(catalogs))
      expect(Exit.isSuccess(await audit())).toBe(true)

      const stored = (
        await db.row<{ scoring_plan: Record<string, unknown> }>(
          `select scoring_plan from assessment_item_revisions where id = $1`,
          [revision],
        )
      ).scoring_plan
      // poison only the driver name and restate the hash the poisoned body
      // would carry: the deep reader passes, the driver gate must refuse
      const { planHash: _oldHash, ...body } = stored as { planHash: string } & Record<
        string,
        unknown
      >
      const poisoned = {
        ...body,
        calculator: { ...(body['calculator'] as Record<string, unknown>), ref: 'formula@1' },
      }
      await db.query(
        `update assessment_item_revisions set scoring_plan = $2::jsonb where id = $1`,
        [
          revision,
          JSON.stringify({
            ...poisoned,
            planHash: hashCanonicalJson(semanticPlanBody(poisoned as never)),
          }),
        ],
      )
      const missing = await audit()
      expect(Exit.isFailure(missing)).toBe(true)
      const said = inspect(missing, { depth: 8 })
      expect(said).toContain('ASSESSMENT_STORED_SCORING_DRIVER_MISSING')
      expect(said).toContain('formula@1')
      expect(said).toContain(revision)

      // a plan whose body and identity have come apart is refused as
      // unreadable, whatever drivers it names
      await db.query(
        `update assessment_item_revisions set scoring_plan = $2::jsonb where id = $1`,
        [revision, JSON.stringify({ ...stored, planHash: 'f'.repeat(64) })],
      )
      const corrupted = await audit()
      expect(Exit.isFailure(corrupted)).toBe(true)
      expect(inspect(corrupted, { depth: 8 })).toContain(
        'ASSESSMENT_STORED_SCORING_PLAN_UNREADABLE',
      )

      // A driver may be installed and the plan perfectly readable, and the
      // frozen runtime fact behind it still gone - the verify gate is the
      // one that notices, and it must say which revision and which
      // calculator, without ever contacting an execution process.
      const handed: unknown[] = []
      const verifyRefusing: CalculatorRegistration = {
        kind: 'calculator',
        ref: 'verify-test@1',
        configSchema: Schema.Struct({}),
        bind: Effect.succeed({
          ref: 'verify-test@1',
          compile: () => Effect.die(new Error('compile is not part of this audit')),
          // records what the audit handed over before refusing: the boot
          // audit must pass the WHOLE frozen fact, not just a config
          verify: (frozen) =>
            Effect.suspend(() => {
              handed.push(frozen)
              return Effect.fail(
                new CalculatorRuntimeError('integrity', 'the frozen runtime fact is gone'),
              )
            }),
          prepare: () => Effect.die(new Error('prepare is not part of this audit')),
        }),
      }
      const refused = {
        ...body,
        calculator: { ...(body['calculator'] as Record<string, unknown>), ref: 'verify-test@1' },
      }
      await db.query(
        `update assessment_item_revisions set scoring_plan = $2::jsonb where id = $1`,
        [
          revision,
          JSON.stringify({
            ...refused,
            planHash: hashCanonicalJson(semanticPlanBody(refused as never)),
          }),
        ],
      )
      const installed = [...builtinCalculators, verifyRefusing]
      const unverifiable = await provided(
        auditStoredPlans({
          itemTypes: new Map(),
          definitions: testDefinitions(installed, builtinAggregators),
          ...testRuntime(installed),
        }),
      )
      expect(Exit.isFailure(unverifiable)).toBe(true)
      const spoken = inspect(unverifiable, { depth: 8 })
      expect(spoken).toContain('ASSESSMENT_STORED_SCORING_RUNTIME_INVALID')
      expect(spoken).toContain('verify-test@1')
      expect(spoken).toContain(revision)
      expect(spoken).toContain('the frozen runtime fact is gone')
      // and what verify received was the whole frozen fact of the stored V1
      // plan - contract identity and both schemas intact, with no invented
      // runtime reference or profile versions for a plan that froze none
      expect(handed).toHaveLength(1)
      const frozen = handed[0] as Record<string, unknown>
      const storedPlan = refused as Record<string, unknown>
      expect(frozen['contractHash']).toBe(
        (storedPlan['calculator'] as Record<string, unknown>)['contractHash'],
      )
      expect(frozen['config']).toEqual(
        (storedPlan['calculator'] as Record<string, unknown>)['config'],
      )
      expect(frozen['inputSchema']).toEqual(storedPlan['inputSchema'])
      expect(frozen['outputSchema']).toEqual(storedPlan['outputSchema'])
      expect(frozen['runtimeRef']).toBeUndefined()
      expect(frozen['valueSchemaProfileVersion']).toBeUndefined()
      expect(frozen['regexProfileVersion']).toBeUndefined()

      // restoring the true plan clears the gate
      await db.query(
        `update assessment_item_revisions set scoring_plan = $2::jsonb where id = $1`,
        [revision, JSON.stringify(stored)],
      )
      expect(Exit.isSuccess(await audit())).toBe(true)
    } finally {
      await db.dispose()
    }
  }, 240_000)
})
