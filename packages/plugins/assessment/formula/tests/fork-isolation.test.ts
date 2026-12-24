import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { formulaAuthoringPolicy } from '../src/scoring/authoring-policy.ts'
import { BindableFormulaCatalog } from '../src/server/binding-catalog.ts'
import { FormulaLibrary } from '../src/server/library.ts'
import { FormulaTemplateLibrary } from '../src/server/template-library.ts'
import { offer, ok, publish, publishedFormula, run, withdraw } from './support/library.ts'
import { seedFormulaFixture } from './support/stack.ts'

// The line between being offered something and being allowed to run it.
//
// Sharing hands over discovery and a copy. It never hands over the right to
// point a question at somebody else's published version - that stays with
// whoever wrote it, and a fork is how a reader gets a program they may
// bind. This file bears exactly the two halves of that: what stays refused
// however widely it was offered, and what the fork actually buys.

/** the same question a save asks, asked directly of the seam that answers it */
const mayBind = (versionId: string, as: Principal) =>
  Effect.gen(function* () {
    const policy = yield* formulaAuthoringPolicy.bind
    return yield* policy
      .authorize({
        tenantId: as.tenantId,
        batchId: '01920000-0000-7000-8000-0000000000aa',
        principal: as,
        config: { versionId },
      })
      .pipe(
        Effect.as('allowed'),
        Effect.catch(({ reason }) => Effect.succeed(reason)),
      )
  })

/** what a chooser offers this person to point a question at */
const offeredTo = (as: Principal) =>
  Effect.gen(function* () {
    const catalog = yield* BindableFormulaCatalog
    const { items } = yield* catalog.listForBatch(as.tenantId, as.userId)
    return items.map(({ versionId }) => versionId)
  })

describe.runIf(postgresAvailable)('what a shared formula does and does not grant', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('formula-fork-isolation')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  /** a formula of A's, offered to B, who made a copy and published that */
  const forked = Effect.fnUntraced(function* (slug: string) {
    const f = yield* seedFormulaFixture(slug)
    const templates = yield* FormulaTemplateLibrary
    const author = f.principal(f.authorA)
    const reader = f.principal(f.authorB)
    const original = yield* publishedFormula(author, '共享但不可绑')
    yield* offer(author, original.versionId, f.collegeA)
    const listed = templates
      .listTemplates(f.t, { userId: f.authorB, nodeId: f.collegeA })
      .pipe(Effect.map(({ items }) => items.map(({ versionId }) => versionId)))
    const before = {
      listed: yield* listed,
      // discovery is not a right to run somebody else's program
      mayBind: yield* mayBind(original.versionId, reader),
      offered: yield* offeredTo(reader),
    }
    const { functionId } = yield* templates.copyTemplate(f.t, original.versionId, reader, {
      name: '我的分叉',
    })
    const { versionId } = yield* publish(reader, functionId, 1, 'mine')
    return { author, reader, original, listed, before, fork: { functionId, versionId } }
  })

  it('stays unbindable however widely it was offered, and the fork is what changes that', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { author, reader, original, before, fork } = yield* forked('fork-line')
          return {
            original: original.versionId,
            fork: fork.versionId,
            before,
            own: yield* mayBind(original.versionId, author),
            // the fork is B's own program, by the same rule that refused the original
            forkForB: yield* mayBind(fork.versionId, reader),
            forkForA: yield* mayBind(fork.versionId, author),
            offeredToB: yield* offeredTo(reader),
          }
        }),
      ),
    )
    expect(outcome).toEqual({
      original: outcome.original,
      fork: outcome.fork,
      before: { listed: [outcome.original], mayBind: 'formula-not-yours', offered: [] },
      own: 'allowed',
      forkForB: 'allowed',
      forkForA: 'formula-not-yours',
      // exactly the fork - never the version it was taken from
      offeredToB: [outcome.fork],
    })
  })

  it('leaves a fork standing when the offer behind it is taken back', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { author, reader, original, listed, fork } = yield* forked('fork-withdrawn')
          const library = yield* FormulaLibrary
          // A withdraws the offer and archives the source behind it
          yield* withdraw(original.versionId)
          yield* library.setStatus(original.functionId, 'archived', author)
          return {
            listed: yield* listed,
            detail: yield* library.getFunction(fork.functionId, reader),
            original: original.versionId,
            mayBind: yield* mayBind(fork.versionId, reader),
          }
        }),
      ),
    )
    // the library forgets it; nothing else does
    expect(outcome.listed).toEqual([])
    expect(outcome.detail.function).toMatchObject({ name: '我的分叉', status: 'active' })
    // provenance is a fact about where this draft came from, and survives
    // the withdrawal of the offer that made it possible
    expect(outcome.detail.copiedFrom?.versionId).toBe(outcome.original)
    expect(outcome.mayBind).toBe('allowed')
  })
})
