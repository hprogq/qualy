import { inspect } from 'node:util'
import { Effect, Exit, Schema } from 'effect'
import { describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { transaction } from '@qualy/plugin-database/server'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { entities as authEntities } from '@qualy/plugin-auth/db'
import { entities as rbacEntities } from '@qualy/plugin-rbac/db'
import { VALUE_SCHEMA_PROFILE_VERSION } from '@qualy/value-schema'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
import { REGEX_PROFILE_VERSION } from '@qualy/value-schema/regex'
import { entities } from '../src/db/entities.ts'
import { CalculatorRuntimeError, type CalculatorRegistration } from '../src/plugin.ts'
import { auditStoredPlans } from '../src/scoring/stored-plans.ts'
import { builtinAggregators, builtinCalculators } from '../src/scoring/builtins.ts'
import { compileScoringPlan } from '../src/scoring/compile-plan.ts'
import { fixedScoring } from '../src/scoring/configuration.ts'
import { semanticPlanBody, type ScoringPlan } from '../src/scoring/plan.ts'
import { testDefinitions, testRuntime } from './support/catalogs.ts'
import { storedQuestion, storedRevision } from './support/stored-question.ts'
import { rewritableHistory } from './support/history.ts'

// What stands between a stored plan and a results page: every plan is read,
// and its calculator asked about it, before the port opens.

describe.runIf(postgresAvailable)('the stored-plan boot gate', () => {
  it('refuses ready while any frozen plan is unreadable or names an absent driver', async () => {
    const db = await createTestContext('plan-driver-gate', {
      entities: [...orgEntities, ...authEntities, ...rbacEntities, ...entities],
    })
    try {
      await rewritableHistory(db)
      const question = await storedQuestion(db, 'plan-gate')
      const catalogs = {
        definitions: testDefinitions([...builtinCalculators], builtinAggregators),
        ...testRuntime([...builtinCalculators]),
      }
      // start from a REAL plan, off the shipped compiler, so the deep reader
      // passes and what remains under test is exactly the gate in question
      const config = fixedScoring('3')
      const compiled = await Effect.runPromise(
        compileScoringPlan({
          definitions: catalogs.definitions,
          compile: catalogs.compile,
          host: { tenantId: question.tenantId, batchId: question.batchId },
          itemType: undefined,
          formConfig: {},
          scoringConfig: config,
          batch: { materialRange: { start: '2026-03-01', end: '2026-09-01' } },
          recognitionSource: 'administrative',
        }),
      )
      if (!('plan' in compiled)) throw new Error(`refused: ${JSON.stringify(compiled.issues)}`)
      const revision = await storedRevision(db, question, { config, plan: compiled.plan })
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
      const audit = () => provided(auditStoredPlans(catalogs))
      expect(Exit.isSuccess(await audit())).toBe(true)

      const stored = (
        await db.row<{ scoring_plan: ScoringPlan }>(
          `select scoring_plan from assessment_item_revisions where id = $1`,
          [revision],
        )
      ).scoring_plan
      // poison only the driver name and restate the hash the poisoned body
      // would carry: the deep reader passes, the driver gate must refuse
      const { planHash: _oldHash, ...body } = stored
      const calculatedBy = (ref: string) => {
        const moved = { ...body, calculator: { ...body.calculator, ref } }
        return { ...moved, planHash: hashCanonicalJson(semanticPlanBody(moved)) }
      }
      await db.query(
        `update assessment_item_revisions set scoring_plan = $2::jsonb where id = $1`,
        [revision, JSON.stringify(calculatedBy('formula@1'))],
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
      await db.query(
        `update assessment_item_revisions set scoring_plan = $2::jsonb where id = $1`,
        [revision, JSON.stringify(calculatedBy('verify-test@1'))],
      )
      const installed = [...builtinCalculators, verifyRefusing]
      const unverifiable = await provided(
        auditStoredPlans({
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
      // and what verify received was the whole frozen fact of the stored
      // plan: contract identity, the schema and the profiles it was proven
      // under, with no invented runtime reference for a plan that froze none
      expect(handed).toEqual([
        {
          config: body.calculator.config,
          contractHash: body.calculator.contractHash,
          inputSchema: body.inputSchema,
          valueSchemaProfileVersion: VALUE_SCHEMA_PROFILE_VERSION,
          regexProfileVersion: REGEX_PROFILE_VERSION,
        },
      ])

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
