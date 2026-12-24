import { Context, Data, Effect, Layer } from 'effect'
import { PROGRAM_INTERFACE } from '@qualy/program'
import { withDatabase } from '@qualy/plugin-database/server'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import { semanticHashOfInput } from '@qualy/value-schema/hash'
import { query } from './db.ts'
import { programSha256, type FormulaProgram } from './programs.ts'

// The runtime half of the formula world: what one immutable published
// version IS, by exact identity, for whoever replays it - and nothing else.
//
// This is deliberately not the FormulaLibrary. The library is authoring:
// every method authenticates a principal against the manage permission and
// collapses "unauthorized" into "not found". Historical execution is a
// different right with a different lifetime - a batch keeps scoring by a
// version long after its author lost interest, its function was archived,
// or the language it was written in left the product - so resolution here
// takes no principal, consults no permission, and reads nothing about the
// function's or its owner's CURRENT state. The row is the fact; the store
// proves the row still says what it said when it was published.

/** the immutable execution fact, resolved and verified */
export interface FormulaRuntimeVersion extends FormulaProgram {
  readonly versionId: string
  readonly programSha256: string
  readonly parameters: NormalizedInputSchema
  readonly parametersSha256: string
}

/** no such version in this tenant - and a wrong-tenant UUID reads the same */
export class FormulaRuntimeMissing extends Data.TaggedError('ASSESSMENT_FORMULA_RUNTIME_MISSING')<{
  readonly versionId: string
}> {}

/** the row no longer carries what its own hashes promise */
export class FormulaRuntimeTampered extends Data.TaggedError(
  'ASSESSMENT_FORMULA_RUNTIME_TAMPERED',
)<{
  readonly versionId: string
  readonly field: 'program' | 'parameters'
}> {}

/** a program that is told its values in a way this build does not know */
export class FormulaRuntimeUnsupported extends Data.TaggedError(
  'ASSESSMENT_FORMULA_RUNTIME_UNSUPPORTED',
)<{
  readonly versionId: string
  readonly programInterface: number
}> {}

export type FormulaRuntimeResolutionError =
  | FormulaRuntimeMissing
  | FormulaRuntimeTampered
  | FormulaRuntimeUnsupported

export class FormulaRuntimeStore extends Context.Service<
  FormulaRuntimeStore,
  {
    readonly resolve: (which: {
      readonly tenantId: string
      readonly versionId: string
    }) => Effect.Effect<FormulaRuntimeVersion, FormulaRuntimeResolutionError>
  }
>()('@qualy/plugin-assessment-formula/FormulaRuntimeStore') {}

/** what is read back can be anything: parameters nobody can hash are not the ones hashed */
const hashOf = (parameters: NormalizedInputSchema): string | undefined => {
  try {
    return semanticHashOfInput(parameters)
  } catch {
    return undefined
  }
}

const resolve = Effect.fnUntraced(function* (tenantId: string, versionId: string) {
  const row = yield* query((k) =>
    k
      .selectFrom('FormulaVersion')
      .select(['program', 'programSha256', 'programInterface', 'parameters', 'parametersSha256'])
      // tenant first: a UUID leaked across tenants resolves to nothing,
      // indistinguishable from never having existed
      .where('tenantId', '=', tenantId)
      .where('id', '=', versionId)
      .executeTakeFirst(),
  )
  if (row === undefined) return yield* new FormulaRuntimeMissing({ versionId })
  const { programInterface, ...stored } = row
  if (programSha256(stored.program) !== stored.programSha256) {
    return yield* new FormulaRuntimeTampered({ versionId, field: 'program' })
  }
  if (programInterface !== PROGRAM_INTERFACE) {
    return yield* new FormulaRuntimeUnsupported({ versionId, programInterface })
  }
  if (hashOf(stored.parameters) !== stored.parametersSha256) {
    return yield* new FormulaRuntimeTampered({ versionId, field: 'parameters' })
  }
  return { versionId, ...stored } satisfies FormulaRuntimeVersion
})

export const runtimeStoreLayer = Layer.effect(
  FormulaRuntimeStore,
  Effect.map(withDatabase, (withDb) => ({
    resolve: ({ tenantId, versionId }) => withDb(resolve(tenantId, versionId)),
  })),
)
