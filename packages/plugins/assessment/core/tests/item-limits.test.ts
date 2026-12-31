import { randomUUID } from 'node:crypto'
import { Effect, Exit } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { ITEMS_PER_BATCH_MOST } from '../src/item/config.ts'
import { basisOf } from '../src/item/display.ts'
import { fixedScoring } from '../src/scoring/configuration.ts'
import { Assessment } from '../src/server/index.ts'
import { rewritableHistory } from './support/history.ts'
import { draftBatch, seed, studentConfig, tagOf } from './support/item-saves.ts'
import { errorOf, ok, one, run } from './support/round.ts'

// What an item is refused for when it is saved.

describe.runIf(postgresAvailable)('what an item may not be', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-item-config')
    await rewritableHistory(db)
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('refuses a configuration citing machinery nobody installed', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-refuse')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const create = (config: Record<string, unknown>) =>
            Effect.exit(
              assessment.createItem(
                f.tenant,
                batch.id,
                {
                  itemType: (config['itemType'] as string) ?? 'evidence',
                  title: 'strayed',
                  scoreGroupId: (config['scoreGroupId'] as string) ?? groupId,
                  maxEntries: null,
                  config: studentConfig(config),
                },
                f.principal,
              ),
            )
          return {
            unknownDriver: yield* create({ itemType: 'telepathy' }),
            unknownCalculator: yield* create({
              scoringConfig: {
                ...fixedScoring('3.00'),
                calculator: { ref: 'magic@1', config: {} },
              },
            }),
            floatAmount: yield* create({
              scoringConfig: {
                ...fixedScoring('3.00'),
                calculator: { ref: 'fixed@1', config: { value: 3 } },
              },
            }),
            badPolicy: yield* create({
              reviewPolicy: { normal: { stages: [] }, escalation: { stages: [] } },
            }),
            strayGroup: yield* create({ scoreGroupId: randomUUID() }),
          }
        }),
      ),
    )

    const issuesOf = (exit: Exit.Exit<unknown, unknown>) =>
      (errorOf<{ issues?: readonly { path: string; reason: string }[] }>(exit)?.issues ?? []).map(
        (issue) => issue.reason,
      )
    expect(issuesOf(result.unknownDriver)).toContain('item-type-not-installed')
    expect(issuesOf(result.unknownCalculator)).toContain('calculator-not-installed')
    expect(issuesOf(result.floatAmount)).toContain('calculator-config-invalid')
    expect(issuesOf(result.badPolicy)).toContain('policy-stages-required')
    expect(issuesOf(result.strayGroup)).toContain('group-not-in-batch')
  })

  // Every revision is served whole to everybody who can see the round, and a
  // participant's page asks again on every change. A description as long as
  // the request body, or keys nothing reads, used to be stored as sent.
  it('refuses a configuration too large to keep, and display settings nobody reads', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-weight')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const create = (over: Record<string, unknown>) =>
            Effect.exit(
              assessment.createItem(
                f.tenant,
                batch.id,
                {
                  itemType: 'evidence',
                  title: 'heavy',
                  scoreGroupId: groupId,
                  maxEntries: null,
                  config: studentConfig(over),
                },
                f.principal,
              ),
            )
          const heavy = yield* create({ displayConfig: { description: 'x'.repeat(300_000) } })
          const smuggled = yield* create({ displayConfig: { description: 'fine', junk: [1] } })
          const wordy = yield* create({ displayConfig: { description: 'x'.repeat(2001) } })
          const quoted = yield* create({ displayConfig: { basis: 'x'.repeat(4001) } })
          const shapeless = yield* create({ displayConfig: { basis: ['article twelve'] } })
          const items = yield* assessment.listItems(f.tenant, batch.id, f.principal)

          const kept = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: 'kept',
              scoreGroupId: groupId,
              maxEntries: null,
              config: studentConfig({
                displayConfig: { description: 'x'.repeat(2000), basis: 'y'.repeat(4000) },
              }),
            },
            f.principal,
          )
          const swollen = yield* Effect.exit(
            assessment.updateItem(
              f.tenant,
              kept.id,
              {
                config: studentConfig({
                  formConfig: { required: [], padding: 'x'.repeat(300_000) },
                }),
                reason: 'padding',
              },
              f.principal,
            ),
          )
          const after = yield* assessment.listItems(f.tenant, batch.id, f.principal)
          return { heavy, smuggled, wordy, quoted, shapeless, items, swollen, after }
        }),
      ),
    )
    const issuesOf = (exit: Exit.Exit<unknown, unknown>) =>
      errorOf<{ issues?: readonly { path: string; reason: string }[] }>(exit)?.issues ?? []
    expect(issuesOf(result.heavy)).toEqual([{ path: 'config', reason: 'config-too-large' }])
    expect(issuesOf(result.smuggled)).toContainEqual({
      path: 'displayConfig.junk',
      reason: 'display-unknown-key',
    })
    expect(issuesOf(result.wordy)).toContainEqual({
      path: 'displayConfig.description',
      reason: 'display-description-invalid',
    })
    for (const refused of [result.quoted, result.shapeless]) {
      expect(issuesOf(refused)).toContainEqual({
        path: 'displayConfig.basis',
        reason: 'display-basis-invalid',
      })
    }
    // nothing refused was written
    expect(result.items.items).toEqual([])
    expect(issuesOf(result.swollen)).toEqual([{ path: 'config', reason: 'config-too-large' }])
    expect(result.after.items.map((item) => item.currentRevision?.revisionNo)).toEqual([1])
    expect(basisOf(result.after.items[0]?.currentRevision?.displayConfig)).toBe('y'.repeat(4000))
  })

  // A bound on one configuration bounds nothing while the number of them is
  // open: the list of a round's questions carries every current revision,
  // withdrawn ones too, to everybody who can see the round.
  it('refuses a question past the most one batch may hold, withdrawn ones counted', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-count')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          // one short of the most, half of them withdrawn
          yield* runSql(sql`
            insert into assessment_items (
              tenant_id, batch_id, item_type, title, score_group_id,
              status, voided_at, voided_by, void_reason)
            select ${f.tenant}, ${batch.id}, 'evidence', 'q' || n, ${groupId},
                   case when n % 2 = 0 then 'voided' else 'draft' end,
                   case when n % 2 = 0 then now() end,
                   case when n % 2 = 0 then ${f.admin}::uuid end,
                   case when n % 2 = 0 then 'withdrawn' end
            from generate_series(1, ${ITEMS_PER_BATCH_MOST - 1}) as n`)
          const create = (title: string) =>
            Effect.exit(
              assessment.createItem(
                f.tenant,
                batch.id,
                {
                  itemType: 'evidence',
                  title,
                  scoreGroupId: groupId,
                  maxEntries: null,
                  config: studentConfig(),
                },
                f.principal,
              ),
            )
          const last = yield* create('the last place')
          const over = yield* create('one too many')
          const count = one<{ count: string }>(
            yield* runSql(
              sql`select count(*) as count from assessment_items where batch_id = ${batch.id}`,
            ),
          ).count
          return { last, over, count: Number(count) }
        }),
      ),
    )
    expect(result.last._tag).toBe('Success')
    expect(tagOf(result.over)).toBe('ASSESSMENT_ITEM_CONFIG_INVALID')
    expect(
      errorOf<{ issues?: readonly { path: string; reason: string }[] }>(result.over)?.issues,
    ).toEqual([{ path: 'batch', reason: 'too-many-items' }])
    // nothing refused was written
    expect(result.count).toBe(ITEMS_PER_BATCH_MOST)
  })

  // A pattern inside the dialect can still weigh more than a new formula
  // contract may carry, and every pattern a form holds is compiled when an
  // answer is read: a form being written is held to the same weight.
  it('refuses a form whose patterns weigh too much together', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-pattern-weight')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const create = (pattern: string) =>
            Effect.exit(
              assessment.createItem(
                f.tenant,
                batch.id,
                {
                  itemType: 'evidence',
                  title: 'coded',
                  scoreGroupId: groupId,
                  maxEntries: null,
                  config: studentConfig({ formConfig: { pattern } }),
                },
                f.principal,
              ),
            )
          return { heavy: yield* create('^\\pL{900}x'), everyday: yield* create('^[A-Z][0-9]{6}$') }
        }),
      ),
    )
    expect(
      errorOf<{ issues?: readonly { path: string; reason: string }[] }>(result.heavy)?.issues,
    ).toEqual([{ path: 'formConfig.fields.claimed-code-slot', reason: 'pattern-too-complex' }])
    expect(result.everyday._tag).toBe('Success')
  })

  // Only a form being written is weighed: one stored before the rule keeps
  // meaning what it meant, so saving it again unchanged or publishing the
  // question weighs nothing, and only a new form is held to the weight.
  it('weighs a form only when it is written', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-pattern-stored')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const created = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: 'coded',
              scoreGroupId: groupId,
              maxEntries: null,
              config: studentConfig({ formConfig: { pattern: '^[A-Z][0-9]{6}$' } }),
            },
            f.principal,
          )
          // a heavy pattern stored before the weight was held to anything
          yield* runSql(sql`
            update assessment_item_revisions
            set form_config = replace(form_config::text, '^[A-Z][0-9]{6}$', ${'^\\\\pL{900}x'})::jsonb
            where item_id = ${created.id}`)
          const stored = one<{ form_config: Record<string, unknown> }>(
            yield* runSql(sql`
              select form_config from assessment_item_revisions where item_id = ${created.id}`),
          ).form_config
          const again = yield* Effect.exit(
            assessment.updateItem(
              f.tenant,
              created.id,
              { config: studentConfig({ formConfig: stored }), reason: 'the same form again' },
              f.principal,
            ),
          )
          const published = yield* Effect.exit(
            assessment.setItemStatus(f.tenant, created.id, { status: 'active' }, f.principal),
          )
          const rewritten = yield* Effect.exit(
            assessment.updateItem(
              f.tenant,
              created.id,
              {
                config: studentConfig({ formConfig: { pattern: '^\\pL{901}x' } }),
                reason: 'a new form',
              },
              f.principal,
            ),
          )
          return { stored, again, published, rewritten }
        }),
      ),
    )
    expect(JSON.stringify(result.stored)).toContain('900')
    expect(result.again._tag).toBe('Success')
    expect(result.published._tag).toBe('Success')
    expect(
      errorOf<{ issues?: readonly { path: string; reason: string }[] }>(result.rewritten)?.issues,
    ).toEqual([{ path: 'formConfig.fields.claimed-code-slot', reason: 'pattern-too-complex' }])
  })

  it('takes the whole chain grammar, and refuses what is outside it', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-policy')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const create = (
            reviewPolicy: unknown,
            entryChannels: readonly ('participant' | 'administrative')[],
          ) =>
            Effect.exit(
              assessment.createItem(
                f.tenant,
                batch.id,
                {
                  itemType: 'evidence',
                  title: 'policy probe',
                  scoreGroupId: groupId,
                  maxEntries: null,
                  config: studentConfig({ entryChannels, reviewPolicy }),
                },
                f.principal,
              ),
            )
          const stage = (id: string) => ({
            id,
            selector: { kind: 'roleAt', nodeTypeId: randomUUID(), roleIds: [randomUUID()] },
            quorum: { type: 'any' },
          })
          const routes = (normal: unknown[], escalation: unknown[] = []) => ({
            normal: { stages: normal },
            escalation: { stages: escalation },
          })
          return {
            twoRoutes: yield* create(routes([stage('n1'), stage('n2')], [stage('d1')]), [
              'participant',
            ]),
            unknownSelector: yield* create(
              routes([
                { id: 'n1', selector: { kind: 'whoeverIsAround' }, quorum: { type: 'any' } },
              ]),
              ['participant'],
            ),
            nearestRole: yield* create(
              routes([
                {
                  id: 'n1',
                  selector: { kind: 'nearestRole', roleId: randomUUID() },
                  quorum: { type: 'any' },
                },
              ]),
              ['participant'],
            ),
            quorumAll: yield* create(routes([{ ...stage('n1'), quorum: { type: 'all' } }]), [
              'participant',
            ]),
            unnamedStage: yield* create(
              routes([{ selector: stage('n1').selector, quorum: { type: 'any' } }]),
              ['participant'],
            ),
            // the trusted path never walks the chain on the way in, but an
            // appeal walks its escalation route: that must be there
            administrativeChain: yield* create(routes([stage('n1')], [stage('a1')]), [
              'administrative',
            ]),
            administrativeNoAppeal: yield* create(routes([stage('n1')]), ['administrative']),
            // and nothing staff record walks the ordinary one (§32.139)
            administrativeOnlyAppeal: yield* create(routes([], [stage('a1')]), ['administrative']),
            bothDoors: yield* create(routes([], [stage('a1')]), ['participant', 'administrative']),
            administrativeEmpty: yield* create({}, ['administrative']),
          }
        }),
      ),
    )

    const issuesOf = (exit: Exit.Exit<unknown, unknown>) =>
      (errorOf<{ issues?: readonly { path: string; reason: string }[] }>(exit)?.issues ?? []).map(
        (issue) => issue.reason,
      )
    // the two routes the domain describes are stored as written
    expect(Exit.isSuccess(result.twoRoutes)).toBe(true)
    expect(Exit.isSuccess(result.nearestRole)).toBe(true)
    // a panel is an escalation middle step's shape; the ordinary route
    // refuses it by that name (§32.66)
    expect(issuesOf(result.quorumAll)).toContain('policy-quorum-all-normal')
    // and what is outside the grammar is still named and refused
    expect(issuesOf(result.unknownSelector)).toContain('policy-selector-kind')
    expect(issuesOf(result.unnamedStage)).toContain('policy-stage-id-required')
    expect(Exit.isSuccess(result.administrativeChain)).toBe(true)
    expect(issuesOf(result.administrativeNoAppeal)).toEqual(['policy-escalation-required'])
    expect(Exit.isSuccess(result.administrativeOnlyAppeal)).toBe(true)
    expect(issuesOf(result.bothDoors)).toEqual(['policy-stages-required'])
    expect(issuesOf(result.administrativeEmpty)).toEqual(['policy-escalation-required'])
  })

  it('keeps configuration management inside the batch boundary', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-authz')
          const stranger = yield* seed('item-authz-stranger')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const foreign = yield* Effect.exit(
            assessment.createItem(
              stranger.tenant,
              batch.id,
              {
                itemType: 'evidence',
                title: 'across the fence',
                scoreGroupId: groupId,
                maxEntries: null,
                config: studentConfig(),
              },
              stranger.principal,
            ),
          )
          const item = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: 'voidable',
              scoreGroupId: groupId,
              maxEntries: null,
              config: studentConfig(),
            },
            f.principal,
          )
          yield* runSql(sql`
            update assessment_items
            set status = 'voided', voided_at = now(), voided_by = ${f.principal.userId},
                void_reason = 'configured against the wrong rule'
            where id = ${item.id}`)
          const editVoided = yield* Effect.exit(
            assessment.updateItem(f.tenant, item.id, { title: 'renamed anyway' }, f.principal),
          )
          return { foreign, editVoided }
        }),
      ),
    )

    // another tenant's batch answers not-found, not forbidden: its existence
    // is nobody else's business
    expect(tagOf(result.foreign)).toBe('ASSESSMENT_BATCH_NOT_FOUND')
    const issues = errorOf<{ issues?: readonly { reason: string }[] }>(result.editVoided)
    expect((issues?.issues ?? []).map((issue) => issue.reason)).toContain('item-voided')
  })
})
