/**
 * The in-process authoring stand-in for tests: the same compiler pipeline
 * the authoring sandbox runs, the same wire-error dressing, no socket.
 * Not a supported runtime mode - production assembles the remote layer
 * only, and this subpath never enters production source (the testkit gate
 * holds that).
 */

import { Effect, Layer } from 'effect'
import { FORMULA_ABI_VERSION } from '@qualy/formula'
import {
  FORMULA_SOURCE_POLICY_VERSION,
  compileFormula,
  sourcePolicyParserVersion,
} from '@qualy/formula-compiler'
import {
  CompileBundleFailed,
  CompileSourceRefused,
  CompileSourceTooLarge,
  CompileTypecheckFailed,
  CompileTypecheckTimeout,
} from '@qualy/sandbox-rpc'
import { FormulaAuthoring, fromWire } from './server/authoring.ts'
import { bindingCatalogLayer } from './server/binding-catalog.ts'
import { FormulaCompileUnavailable } from './server/errors.ts'
import { candidatesLayer } from './server/candidates.ts'
import { FormulaSettings } from './server/config.ts'
import { layer as formulaLayer } from './server/library.ts'
import { runtimeStoreLayer } from './server/runtime-store.ts'
import { scoringBudgetLayer } from './scoring/budget.ts'

export const formulaAuthoringLocalLayer: Layer.Layer<FormulaAuthoring> = Layer.succeed(
  FormulaAuthoring,
  {
    compile: (source) =>
      Effect.tryPromise({
        try: () => compileFormula(source),
        catch: () => new FormulaCompileUnavailable(),
      }).pipe(
        Effect.flatMap((outcome) => {
          switch (outcome.kind) {
            case 'source-too-large':
              return Effect.fail(fromWire(new CompileSourceTooLarge({ limit: outcome.limit })))
            case 'source-refused':
              return Effect.fail(fromWire(new CompileSourceRefused({ findings: outcome.findings })))
            case 'typecheck-timeout':
              return Effect.fail(fromWire(new CompileTypecheckTimeout()))
            case 'typecheck-failed':
              return Effect.fail(
                fromWire(
                  new CompileTypecheckFailed({
                    diagnostics: outcome.diagnostics,
                    truncated: outcome.truncated,
                  }),
                ),
              )
            case 'bundle-failed':
              return Effect.fail(fromWire(new CompileBundleFailed({ message: outcome.message })))
            case 'compiled':
              return Effect.succeed({
                artifact: outcome.artifact,
                sourceSha256: outcome.sourceSha256,
                runtimeSha256: outcome.runtimeSha256,
                formulaRuntimeSha256: outcome.formulaRuntimeSha256,
                sourcePolicyVersion: FORMULA_SOURCE_POLICY_VERSION,
                sourcePolicyParserVersion: sourcePolicyParserVersion(),
                typescriptVersion: outcome.typescriptVersion,
                esbuildVersion: outcome.esbuildVersion,
                formulaAbiVersion: FORMULA_ABI_VERSION,
                authoringBuildId: 'in-process-test',
              })
          }
        }),
      ),
  },
)

/** the formula library's services, for tools that author and share formulas through them */
export { FormulaLibrary } from './server/library.ts'
export { FormulaTemplateLibrary } from './server/template-library.ts'

/** what a question is scored by a formula with, for a suite that assembles the engine */
export { formula1 } from './scoring/formula-calculator.ts'
export { formulaAuthoringPolicy } from './scoring/authoring-policy.ts'

/**
 * The candidates face over the real library, for another plugin's suites:
 * the same compiler, evaluator and draft saves the product runs, with the
 * in-process compiler above, and new bindings open. The suite brings what
 * the library stands on - a Sandbox, rbac, audit, and a database holding
 * this plugin's tables.
 */
export const candidatesTestLayer = candidatesLayer.pipe(
  Layer.provideMerge(formulaLayer.pipe(Layer.provide(formulaAuthoringLocalLayer))),
  Layer.provideMerge(Layer.merge(bindingCatalogLayer, runtimeStoreLayer)),
  Layer.provideMerge(scoringBudgetLayer),
  Layer.provideMerge(Layer.succeed(FormulaSettings, FormulaSettings.of({ authoring: true }))),
)
