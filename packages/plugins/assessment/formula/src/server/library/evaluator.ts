import { Effect, Fiber, Semaphore } from 'effect'
import { Sandbox, type SandboxRuntimeIdentity } from '@qualy/plugin-sandbox/engine'
import { MAX_COMPILED_ARTIFACT_BYTES } from '@qualy/sandbox-rpc'
import {
  canonicalDecimal,
  constraintOf,
  parameterSchemaAt,
  type NormalizedAtomicSchema,
  type NormalizedInputSchema,
} from '@qualy/value-schema'
import { validateValue } from '@qualy/value-schema/validate'
import { CASE_NOT_RUN } from '../../report-codes.ts'
import { decodeFormulaEnvelope } from '../envelope.ts'
import { FormulaCompileUnavailable } from '../errors.ts'

export interface TestProblem {
  readonly at: 'input' | 'expected' | 'output'
  readonly parameter?: string
  readonly reason: string
  readonly constraint?: string
}

export interface TestReportRow {
  readonly name: string
  readonly passed: boolean
  readonly expected: string
  readonly actual?: string
  readonly problems?: readonly TestProblem[]
  readonly refusal?: string
  readonly defect?: string
}

/** one case sent to the evaluator; expected is a regression check, not a requirement */
export interface EvaluationCaseInput {
  readonly input: unknown
  readonly expected?: string
}

/** one case's outcome: passed only exists where an expectation existed */
export interface EvaluatedCase {
  readonly passed?: boolean
  readonly expected?: string
  readonly actual?: string
  readonly problems?: readonly TestProblem[]
  readonly refusal?: string
  readonly defect?: string
}

/** what running cases needs of a formula, compiled just now or frozen long ago */
export interface RunnableFormula {
  readonly artifact: string
  readonly runtimeSha256: string
  readonly inputSchema: NormalizedInputSchema
  readonly outputSchema: NormalizedAtomicSchema
}

/** runs a formula on given cases, and says of each what came of it */
export const makeEvaluator = Effect.gen(function* () {
  const sandbox = yield* Sandbox

  // Every run this library asks of the runtime sandbox passes one permit.
  // Scoring shares that sandbox and never takes the permit, so however many
  // authors try formulas at once, a score waits behind at most one of their
  // runs. A run keeps the permit until the sandbox answers even when its
  // caller has gone: an abandoned run still occupies the sandbox until it
  // ends, and the next one must not be queued behind it meanwhile.
  const lane = yield* Semaphore.make(1)
  const onLane = <A, E>(run: Effect.Effect<A, E>): Effect.Effect<A, E> =>
    Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        yield* restore(lane.take(1))
        const held = yield* Effect.forkDetach(Effect.ensuring(run, lane.release(1)))
        return yield* restore(Fiber.join(held))
      }),
    )

  // ONE evaluator for every way a formula is tried outside scoring: the
  // ad-hoc try-run (no expectation), a single regression test, the whole
  // suite, the publish gate, and a published version tried as it was
  // frozen - same validation, same sandbox, same canonicalization, so no
  // second execution semantics can drift into being
  const evaluateCases = (
    runnable: RunnableFormula,
    cases: readonly EvaluationCaseInput[],
  ): Effect.Effect<
    { readonly results: readonly EvaluatedCase[]; readonly runtime: SandboxRuntimeIdentity | null },
    FormulaCompileUnavailable
  > =>
    Effect.gen(function* () {
      const { artifact, runtimeSha256: artifactHash, inputSchema, outputSchema } = runnable
      const report: EvaluatedCase[] = []
      // the identity of whoever answered; one round must be answered by one
      // process, or its provenance names an instance that ran only part of it
      let runtime: SandboxRuntimeIdentity | null = null
      // one case that ran out of time is the whole round's answer about
      // time: the cases after it are reported unrun rather than each given
      // the same deadline to spend in the sandbox everybody scores through
      let interrupted = false
      for (const test of cases) {
        // the row always carries what was expected, in the canonical spelling
        // the comparison uses; a lexically broken expectation shows as typed
        const expected =
          test.expected === undefined
            ? undefined
            : (canonicalDecimal(test.expected) ?? test.expected)
        const inputIssues = validateValue(inputSchema, test.input)
        const expectedIssues =
          test.expected === undefined ? [] : validateValue(outputSchema, test.expected)
        if (inputIssues.length > 0 || expectedIssues.length > 0) {
          const problems: TestProblem[] = [
            ...inputIssues.map((issue) => {
              const parameter = issue.path.startsWith('/') ? issue.path.slice(1) : undefined
              const at =
                parameter === undefined ? undefined : parameterSchemaAt(inputSchema, issue.path)
              const constraint = at === undefined ? undefined : constraintOf(at, issue.reason)
              return {
                at: 'input' as const,
                ...(parameter === undefined ? {} : { parameter }),
                reason: issue.reason,
                ...(constraint === undefined ? {} : { constraint }),
              }
            }),
            ...expectedIssues.map((issue) => {
              const constraint = constraintOf(outputSchema, issue.reason)
              return {
                at: 'expected' as const,
                reason: issue.reason,
                ...(constraint === undefined ? {} : { constraint }),
              }
            }),
          ]
          report.push({
            ...(expected === undefined ? {} : { passed: false, expected }),
            problems,
          })
          continue
        }
        if (interrupted) {
          report.push({
            ...(expected === undefined ? {} : { passed: false, expected }),
            defect: CASE_NOT_RUN,
          })
          continue
        }
        const outcome = yield* onLane(
          sandbox.invoke({
            artifact,
            artifactHash,
            entrypoint: '__qualyInvoke',
            arguments: [JSON.stringify(test.input)],
            limits: {
              artifactBytes: MAX_COMPILED_ARTIFACT_BYTES,
              // same reasoning as the contract extraction: each example
              // re-evaluates the artifact from cold on the publish path
              softDeadlineMs: 2_000,
              hardDeadlineMs: 10_000,
            },
          }),
        ).pipe(
          Effect.map((answer) => ({ kind: 'answered', answer }) as const),
          // an example that exhausts the engine is that EXAMPLE failing,
          // reported on its row - never the whole publish dressed up as an
          // infrastructure outage
          Effect.catchTags({
            SandboxEvalFailed: (failure) =>
              Effect.succeed({ kind: 'defect', message: failure.message } as const),
            SandboxTimeout: () =>
              Effect.succeed({
                kind: 'defect',
                message: 'execution interrupted',
                interrupted: true,
              } as const),
            SandboxMemoryExceeded: () =>
              Effect.succeed({ kind: 'defect', message: 'execution out of memory' } as const),
            SandboxStackExceeded: () =>
              Effect.succeed({ kind: 'defect', message: 'execution stack overflow' } as const),
            SandboxOutputTooLarge: () =>
              Effect.succeed({ kind: 'defect', message: 'the answer was too large' } as const),
          }),
          Effect.mapError(() => new FormulaCompileUnavailable()),
        )
        if (outcome.kind === 'defect') {
          if ('interrupted' in outcome) interrupted = true
          report.push({
            ...(expected === undefined ? {} : { passed: false, expected }),
            defect: outcome.message,
          })
          continue
        }
        if (runtime !== null && runtime.instanceId !== outcome.answer.runtime.instanceId) {
          // the serving process changed mid-round: whatever a mixed round
          // would prove, it is not one artifact judged by one runtime
          yield* Effect.logWarning(
            `sandbox runtime changed mid-evaluation: ${runtime.instanceId} -> ${outcome.answer.runtime.instanceId}`,
          )
          return yield* new FormulaCompileUnavailable()
        }
        runtime = outcome.answer.runtime
        const decodedAnswer = decodeFormulaEnvelope(outcome.answer.output)
        if (decodedAnswer._tag === 'malformed') {
          // an answer that is not the wrapper's envelope is this CASE's
          // defect, recorded beside the others; the round keeps evaluating
          report.push({
            ...(expected === undefined ? {} : { passed: false, expected }),
            defect: `malformed formula envelope: ${decodedAnswer.reason}`,
          })
          continue
        }
        const envelope = decodedAnswer.envelope
        if (!envelope.ok) {
          // the strict decoder already capped the message; forged envelopes
          // cannot carry an unbounded string to screens
          report.push({
            ...(expected === undefined ? {} : { passed: false, expected }),
            refusal: envelope.failure.message,
          })
          continue
        }
        const actual = canonicalDecimal(envelope.amount) ?? envelope.amount
        // the same boundary the official evaluator holds: what came back is
        // judged against the formula's own output contract before anything
        // compares or displays it - a violating answer is a broken contract,
        // never a normal actual
        const outputIssues = validateValue(outputSchema, actual)
        if (outputIssues.length > 0) {
          report.push({
            ...(expected === undefined ? {} : { passed: false, expected }),
            problems: outputIssues.map((issue) => {
              const constraint = constraintOf(outputSchema, issue.reason)
              return {
                at: 'output' as const,
                reason: issue.reason,
                ...(constraint === undefined ? {} : { constraint }),
              }
            }),
          })
          continue
        }
        report.push({
          actual,
          ...(expected === undefined ? {} : { passed: actual === expected, expected }),
        })
      }
      return { results: report, runtime }
    })

  return { onLane, evaluateCases }
})

export type Evaluator = Effect.Success<typeof makeEvaluator>
