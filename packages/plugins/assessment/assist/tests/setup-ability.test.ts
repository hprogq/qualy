import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { Effect, Schema as S } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { AssessmentRoundMaking } from '@qualy/plugin-assessment/plugin'
import { Assessment, schedulePhase } from '@qualy/plugin-assessment/testkit'
import type { OperationTool, ReadTool } from '@qualy/plugin-assistant/plugin'
import { abilityIn, bench, quotedFrom } from '@qualy/plugin-assistant/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { render, type Text } from '@qualy/text'
import { installProductMessages } from '@qualy/text/node'
import { setupTools } from '../src/server/setup-ability.ts'
import { seed, stackFor } from './support/stack.ts'

// What the assistant does for a round that is being set up: what may be
// chosen, a draft of one and its stages once somebody has decided, and what
// still lacks. It never gives a stage a time: that is what starts a round.

const seeded = Effect.fn('test.seeded')(function* (slug: string) {
  const round = yield* seed(slug)
  const tools = yield* bench(setupTools)
  const conversationId = randomUUID()
  const by = (principal: Principal) => ({ principal, conversationId, quoted: quotedFrom() })
  return { ...round, tools, by, me: by(round.admin), assessment: yield* Assessment }
})
type Seeded = Effect.Success<ReturnType<typeof seeded>>
type Choices = {
  readonly units: readonly { id: string; name: string; under?: string }[]
  readonly kinds: readonly { id: string; name: string }[]
  readonly totalUnits: number
}
type Check = {
  readonly ready: boolean
  readonly state: string
  readonly checks: readonly { check: string; stands: string; count?: number }[]
}
const { tools: declared } = abilityIn(setupTools)
const zh = (words: Text | string | number) =>
  typeof words === 'string' || typeof words === 'number'
    ? String(words)
    : render(words, { locale: 'zh-CN' })

describe.runIf(postgresAvailable)('a round that is being set up', () => {
  let database: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    await installProductMessages(path.resolve(import.meta.dirname, '../../../../..'))
    database = await createTestContext('assist-setup')
  })
  afterAll(() => database?.dispose())
  const run = <A, E>(slug: string, effect: (world: Seeded) => Effect.Effect<A, E, any>) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.flatMap(seeded(slug), effect).pipe(Effect.provide(stackFor(database.url))),
      ) as Effect.Effect<A, E>,
    )
  const choicesOf = ({ tools, me }: Seeded, query?: string) =>
    tools.read('batch_choices', query === undefined ? {} : { query }, me) as Effect.Effect<Choices>
  const checkOf = ({ tools, me }: Seeded, batchId: string) =>
    tools.read('check_batch', { batchId }, me) as Effect.Effect<Check>
  const facts = (name: 'create' | 'stages', card: unknown) => {
    const tool = declared[name] as OperationTool
    return tool.facts!(S.decodeUnknownSync(tool.card)(card)).map(({ label, value }) => [
      zh(label),
      zh(value),
    ])
  }

  it('is made as a draft, out of the units and kinds somebody can choose', async () => {
    const seen = await run('setup-make', (world) =>
      Effect.gen(function* () {
        const { units, kinds, totalUnits } = yield* choicesOf(world)
        const given = {
          name: '2027 年度评定',
          from: '2026-09-01',
          to: '2027-08-31',
          unitIds: [units.find(({ name }) => name === 'College A')!.id],
          kindIds: [kinds[0]!.id],
        }
        const ready = yield* world.tools.prepare('create_batch', given, world.me)
        if (ready === 'unchanged') throw new Error('nothing to do')
        const before = yield* world.assessment.pageBatches(
          world.t,
          { page: 1, limit: 20 },
          world.admin,
        )
        const done = yield* ready.commit
        const made = yield* world.assessment.getBatch(world.t, done.object.id, world.admin)
        const refused = (more: object, as = world.me) =>
          Effect.map(
            Effect.flip(world.tools.prepare('create_batch', { ...given, ...more }, as)),
            (failure) => (failure as { code: string }).code,
          )
        return {
          units,
          totalUnits,
          found: yield* choicesOf(world, 'college'),
          card: ready.card,
          before: before.total,
          done,
          made,
          refused: [
            yield* refused({ unitIds: [randomUUID()] }),
            yield* refused({ kindIds: [randomUUID()] }),
            yield* refused({ from: '2027-09-01' }),
            yield* refused({}, world.by(world.bystander)),
          ],
        }
      }),
    )
    expect(seen.totalUnits).toBe(2)
    expect(seen.units).toMatchObject([{ name: 'Root' }, { name: 'College A', under: 'Root' }])
    expect(seen.found.units.map(({ name }) => name)).toEqual(['College A'])
    expect(facts('create', seen.card)).toEqual([
      ['材料日期', '2026-09-01 至 2027-08-31'],
      ['参评单位', 'College A'],
      ['人员类别', 'Student'],
    ])
    // nothing is there before it is decided on
    expect(seen.before).toBe(1)
    expect(seen.done.result).toMatchObject({ batchId: seen.made.id, participants: 1 })
    expect(seen.made).toMatchObject({
      name: '2027 年度评定',
      status: 'draft',
      materialRange: { start: '2026-09-01', end: '2027-09-01' },
    })
    expect(seen.refused.slice(0, 3)).toEqual([
      'no-such-unit',
      'no-such-kind',
      'period-ends-before-it-begins',
    ])
    expect(seen.refused[3]).toBe('forbidden')
  })

  it('has its stages laid out with what each opens, and with no time', async () => {
    const planned = [
      { name: 'entry', opens: ['filing'], description: '提交材料' },
      { name: '审核', opens: ['reviewing', 'filing'] },
      { name: '公布', opens: [] },
    ]
    const seen = await run('setup-stages', (world) =>
      Effect.gen(function* () {
        const { tools, me, batchId, t, admin } = world
        const making = yield* AssessmentRoundMaking
        const [was] = yield* making.getPlan(t, batchId, admin)
        const ready = yield* tools.prepare('plan_stages', { batchId, stages: planned }, me)
        if (ready === 'unchanged') throw new Error('nothing to do')
        // somebody lays them out by hand in the meantime
        const late = yield* tools.prepare(
          'plan_stages',
          { batchId, stages: planned.slice(0, 1) },
          me,
        )
        yield* ready.commit
        const plan = yield* making.getPlan(t, batchId, admin)
        const same = yield* tools.prepare('plan_stages', { batchId, stages: planned }, me)
        const moved =
          late === 'unchanged'
            ? undefined
            : yield* Effect.flip(late.commit as Effect.Effect<never, unknown>)
        const twice = yield* Effect.flip(
          tools.prepare('plan_stages', { batchId, stages: [planned[0], planned[0]] }, me),
        )
        yield* schedulePhase(t, batchId, plan[0]!.id, Date.now() + 3_600_000, admin)
        const running = yield* Effect.flip(
          tools.prepare('plan_stages', { batchId, stages: planned.slice(0, 2) }, me),
        )
        return { was, card: ready.card, plan, same, refused: [moved, twice, running] }
      }),
    )
    expect(facts('stages', seen.card)).toEqual([
      ['1. entry', '开放申报'],
      ['2. 审核', '开放申报、审核'],
      ['3. 公布', '不开放操作'],
      ['移除的阶段', 'archive'],
    ])
    expect(
      seen.plan.map(({ displayName, permissionProfile, plannedEntryAt }) => [
        displayName,
        permissionProfile.includes('assessment.entry.submit'),
        permissionProfile.includes('assessment.review.process'),
        plannedEntryAt,
      ]),
    ).toEqual([
      ['entry', true, false, null],
      ['审核', true, true, null],
      ['公布', false, false, null],
    ])
    // one of the same name stays the stage it was
    expect(seen.plan[0]).toMatchObject({ id: seen.was!.id, description: '提交材料' })
    expect(seen.same).toBe('unchanged')
    expect(seen.refused).toMatchObject([
      { code: 'moved' },
      { code: 'names-twice' },
      { code: 'on-its-page' },
    ])
  })

  it('is looked over for what it still lacks, and its card has all of it', async () => {
    const seen = await run('setup-check', (world) =>
      Effect.gen(function* () {
        const { tools, me, batchId, t, admin, existingItemId, assessment } = world
        const first = yield* checkOf(world, batchId)
        yield* assessment.setItemStatus(t, existingItemId, { status: 'active' }, admin)
        const ready = yield* tools.prepare(
          'plan_stages',
          {
            batchId,
            stages: [
              { name: '审核', opens: ['reviewing'] },
              { name: '申报', opens: ['filing'] },
            ],
          },
          me,
        )
        if (ready !== 'unchanged') yield* ready.commit
        return {
          first,
          next: yield* checkOf(world, batchId),
          refused: yield* Effect.flip(
            tools.read('check_batch', { batchId }, world.by(world.bystander)),
          ),
        }
      }),
    )
    const open = ({ checks }: Check) =>
      checks.flatMap(({ check, stands }) => (stands === 'fine' ? [] : [`${check} ${stands}`]))
    expect(seen.first).toMatchObject({ ready: false, state: 'preparing' })
    expect(open(seen.first)).toEqual(
      expect.arrayContaining(['items missing', 'unpublished-items look', 'no-times missing']),
    )
    expect(open(seen.next)).toEqual(
      expect.arrayContaining(['no-reviewing-after-filing missing', 'no-times missing']),
    )
    expect(open(seen.next)).not.toContain('items missing')
    expect(seen.refused).toBeDefined()
    const check = declared['check'] as ReadTool
    const card = check.card!(S.decodeUnknownSync(check.result)(seen.next))!
    const [block] = card.blocks
    expect(block?.kind === 'things' && block.items.map(({ name }) => zh(name))).toContain(
      '申报之后没有开放审核的阶段',
    )
  })
})
