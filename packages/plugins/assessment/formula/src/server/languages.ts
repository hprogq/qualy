/**
 * What the language of a formula does for the server: a program out of its
 * text, and answers about the text while somebody writes it. Both are the
 * work of the plugin that brought the language, in the sandbox.
 *
 * What comes back was made out of somebody's text by somebody else's program.
 * It is read as the word of a stranger before anything is kept of it.
 */

import { inspectProgram, usesFloats } from '@qualy/program'
import { Sandbox, type SandboxError } from '@qualy/plugin-sandbox/service'
import type { Principal } from '@qualy/rbac-contract'
import type { LanguageAnswer, LanguageQuestion } from '@qualy/sandbox/language'
import type { Json } from '@qualy/sandbox/module'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
import { Context, Effect, Layer, Schema } from 'effect'
import { failedCompilation, type FormulaCompilation, type FormulaText } from '../language/index.ts'
import { FormulaLanguages } from '../language/plugin.ts'
import type { CompiledFormula, FormulaAbout } from '../language/sandbox.ts'
import { formulaProblems } from '../wire.ts'
import {
  FormulaCompileUnavailable,
  FormulaHelpUnavailable,
  FormulaLanguageMissing,
} from './errors.ts'

export class LanguageTools extends Context.Service<
  LanguageTools,
  {
    /** `parameters` have been found to be a formula's; see `parameterIssues` */
    readonly compile: (
      language: string,
      formula: FormulaText,
    ) => Effect.Effect<FormulaCompilation, FormulaLanguageMissing | FormulaCompileUnavailable>
    readonly ask: (
      language: string,
      asked: {
        readonly formula: FormulaText
        /** who is writing it */
        readonly as: Principal
        readonly question: LanguageQuestion
      },
    ) => Effect.Effect<LanguageAnswer, FormulaLanguageMissing | FormulaHelpUnavailable>
  }
>()('@qualy/plugin-assessment-formula/LanguageTools') {}

const compiledFormula = Schema.Struct({
  program: Schema.NullOr(Schema.String),
  problems: formulaProblems,
  toolchain: Schema.Record(Schema.String, Schema.String),
}) satisfies Schema.Schema<CompiledFormula>

const readCompiled = Schema.decodeUnknownEffect(compiledFormula)

/**
 * The longest formula takes a compiler that has just started a few seconds,
 * even on a slow machine. There are formulas none ever finishes with, and
 * whoever else wants to publish waits behind them.
 */
const COMPILE_WITHIN_MS = 10_000

/**
 * One conversation to a person, however many windows they write in: there are
 * only a few language servers, and nobody holds more than one. The sandbox is
 * given a hash, as who they are is none of its business.
 */
const conversationOf = ({ tenantId, userId }: Principal): string =>
  hashCanonicalJson([tenantId, userId])

export const languageToolsLayer: Layer.Layer<LanguageTools, never, Sandbox | FormulaLanguages> =
  Layer.effect(
    LanguageTools,
    Effect.gen(function* () {
      const sandbox = yield* Sandbox
      const languages = yield* FormulaLanguages

      const pluginOf = (language: string) => {
        const found = languages.get(language)
        return found === undefined
          ? Effect.fail(new FormulaLanguageMissing({ language }))
          : Effect.succeed(found.plugin)
      }

      const outage = (what: string, why: string) =>
        Effect.logWarning(`${what}: ${why}`).pipe(Effect.andThen(new FormulaCompileUnavailable()))

      const compile = Effect.fn('formula.compile')(function* (
        language: string,
        { source, parameters }: FormulaText,
      ) {
        const plugin = yield* pluginOf(language)
        const answer = yield* sandbox
          .use(plugin, { source, parameters } as unknown as Json, COMPILE_WITHIN_MS)
          .pipe(
            Effect.matchEffect({
              onSuccess: (compiled) => Effect.succeed({ compiled }),
              onFailure: (error: SandboxError) => {
                // The same source would do it again: it is said of the
                // formula, not of the moment. The sandbox keeps what it knows.
                if (error._tag === 'SandboxOverrun') {
                  return Effect.succeed({ failed: failedCompilation('overrun') })
                }
                if (error._tag === 'SandboxBroke') {
                  return Effect.succeed({ failed: failedCompilation('broke') })
                }
                return outage('a formula could not be compiled', error._tag)
              },
            }),
          )
        if ('failed' in answer) return answer.failed
        const { program, problems, toolchain } = yield* readCompiled(answer.compiled).pipe(
          Effect.catchTag('SchemaError', () =>
            outage('a compiled formula could not be read', plugin),
          ),
        )
        if (program === null || problems.some(({ severity }) => severity === 'error')) {
          return { program: null, problems, toolchain }
        }
        const bytes = new Uint8Array(Buffer.from(program, 'base64'))
        const issues = inspectProgram(bytes)
        if (issues.length > 0) {
          return yield* outage('a compiled formula is no program', issues.join(', '))
        }
        if (usesFloats(bytes)) {
          return yield* outage('a compiled formula computes with floating point', plugin)
        }
        return { program: bytes, problems, toolchain }
      })

      const ask = Effect.fn('formula.ask')(function* (
        language: string,
        {
          formula: { source, parameters },
          as,
          question,
        }: {
          readonly formula: FormulaText
          readonly as: Principal
          readonly question: LanguageQuestion
        },
      ) {
        const plugin = yield* pluginOf(language)
        const about: FormulaAbout = { parameters }
        const found = yield* sandbox
          .ask({
            plugin,
            conversation: conversationOf(as),
            about: about as unknown as Json,
            text: source,
            question,
          })
          .pipe(Effect.mapError(() => new FormulaHelpUnavailable()))
        return { ask: question.ask, found } as LanguageAnswer
      })

      return { compile, ask }
    }),
  )
