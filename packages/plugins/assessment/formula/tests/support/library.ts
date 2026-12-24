// This plugin's services over a real database, asked the way the server asks
// them, for every suite about writing formulas. What they are written in is the
// made-up language of the testkit, compiled and run on the test's own thread.

import { inspect } from 'node:util'
import { runSql } from '@qualy/plugin-database/testkit'
import { Sandbox } from '@qualy/plugin-sandbox/service'
import type { Principal } from '@qualy/rbac-contract'
import type { InputSchema } from '@qualy/value-schema'
import { Effect, Exit, Layer } from 'effect'
import { sql } from 'kysely'
import { emptyContent } from '../../src/content.ts'
import type { GivenContent } from '../../src/server/library/content.ts'
import type { DraftPatch } from '../../src/server/library/functions.ts'
import type { RestoreSource } from '../../src/server/library/rows.ts'
import { FormulaLibrary } from '../../src/server/library.ts'
import { formulaServicesLayer, PLAIN, plainLanguageLayer } from '../../src/testkit/index.ts'
import { servicesFor } from './stack.ts'

type Sandboxed = Sandbox['Service']

/** the made-up language over a sandbox that does some of its work otherwise */
export const plainOver = (otherwise: (sandbox: Sandboxed) => Partial<Sandboxed>) =>
  Layer.effect(
    Sandbox,
    Effect.map(Sandbox, (sandbox) => Sandbox.of({ ...sandbox, ...otherwise(sandbox) })),
  ).pipe(Layer.provideMerge(plainLanguageLayer))

export const libraryStack = (url: string, languages = plainLanguageLayer) =>
  formulaServicesLayer.pipe(Layer.provideMerge(languages), Layer.provideMerge(servicesFor(url)))

export type LibraryServices = Layer.Success<ReturnType<typeof libraryStack>>

/** runs it with services of its own; two calls share nothing but the database */
export const run = <A, E>(
  url: string,
  effect: Effect.Effect<A, E, LibraryServices>,
  languages?: typeof plainLanguageLayer,
) => Effect.runPromiseExit(Effect.provide(effect, libraryStack(url, languages)))

export const ok = <A, E>(exit: Exit.Exit<A, E>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${inspect(exit.cause, { depth: 10 })}`)
}

/** the refusal an exit carries, or undefined where it succeeded or broke */
export const refusalOf = <E>(exit: Exit.Exit<unknown, E>): E | undefined => {
  if (Exit.isSuccess(exit)) return undefined
  for (const reason of exit.cause.reasons) if (reason._tag === 'Fail') return reason.error
  return undefined
}

export type Draft = Omit<GivenContent, 'language'>

/** the parameters of every formula here, unless a suite is about parameters */
export const PARAMETERS: InputSchema = {
  type: 'object',
  properties: {
    value: {
      type: 'string',
      format: 'qualy-decimal',
      'x-qualy-minimum': '0',
      'x-qualy-maximum': '10',
      'x-qualy-maxScale': 2,
      title: '分值',
    },
  },
  required: ['value'],
  additionalProperties: false,
}

/** gives back what it is told */
export const IDENTITY: Draft = {
  source: 'give value',
  parameters: PARAMETERS,
  examples: [{ name: 'three', input: { value: '3' }, expected: '3' }],
}

/** the same but for one value, which makes it another rule */
export const DOUBLED: Draft = {
  source: 'when value is 3: give 6\ngive value',
  parameters: PARAMETERS,
  examples: [{ name: 'six', input: { value: '3' }, expected: '6' }],
}

/** a draft that says something and proves nothing yet */
export const written = (source: string): Draft => ({ source, parameters: PARAMETERS, examples: [] })

/** a new formula, empty the way the page makes one */
export const createFormula = (
  as: Principal,
  name: string,
  given: { readonly description?: string } = {},
) =>
  Effect.gen(function* () {
    const library = yield* FormulaLibrary
    return yield* library.createFunction({ name, ...given, content: emptyContent(PLAIN.id) }, as)
  })

export const save = (
  as: Principal,
  functionId: string,
  expectedDraftRevision: number,
  draft: Draft,
  more: Pick<DraftPatch, 'candidate'> = {},
) =>
  Effect.gen(function* () {
    const library = yield* FormulaLibrary
    return yield* library.updateDraft(functionId, { expectedDraftRevision, draft, ...more }, as)
  })

/** a formula of this person's, with this as its draft at revision 2 */
export const draftedFormula = (as: Principal, name: string, draft: Draft = IDENTITY) =>
  Effect.gen(function* () {
    const { id } = yield* createFormula(as, name)
    return yield* save(as, id, 1, draft)
  })

/** puts an earlier state back, over the revision there is */
export const restore = (
  as: Principal,
  functionId: string,
  expectedDraftRevision: number,
  from: RestoreSource,
) =>
  Effect.gen(function* () {
    const library = yield* FormulaLibrary
    return yield* library.restoreDraft(functionId, { expectedDraftRevision, from }, as)
  })

export const publish = (
  as: Principal,
  functionId: string,
  expectedDraftRevision: number,
  releaseName: string,
  releaseNotes?: string,
) =>
  Effect.gen(function* () {
    const library = yield* FormulaLibrary
    return yield* library.publish(
      functionId,
      { expectedDraftRevision, releaseName, releaseNotes },
      as,
    )
  })

/** a formula of this person's with one published version, of its draft at revision 2 */
export const publishedFormula = (as: Principal, name: string, draft: Draft = IDENTITY) =>
  Effect.gen(function* () {
    const { id } = yield* draftedFormula(as, name, draft)
    const { versionId } = yield* publish(as, id, 2, 'first')
    return { functionId: id, versionId }
  })

/** offers a version to everybody at a unit and under it, whoever may do that */
export const offer = (by: Principal, versionId: string, orgNodeId: string) =>
  runSql(sql`
    insert into assessment_formula_share_scopes (tenant_id, version_id, org_node_id, shared_by)
    values (${by.tenantId}, ${versionId}, ${orgNodeId}, ${by.userId})`)

export const withdraw = (versionId: string) =>
  runSql(sql`delete from assessment_formula_share_scopes where version_id = ${versionId}`)
