import { Effect, Option, Ref } from 'effect'
import { FORMULA_ABI_VERSION, SCORE_AMOUNT_SCHEMA } from '@qualy/formula'
import { Sandbox, type SandboxRuntimeIdentity } from '@qualy/plugin-sandbox/engine'
import { MAX_COMPILED_ARTIFACT_BYTES } from '@qualy/sandbox-rpc'
import {
  assignmentPlan,
  kindOf,
  normalizeAtomicSchema,
  normalizeInputSchema,
  validateAtomicProfile,
  validateInputProfile,
  type AtomicSchema,
  type InputSchema,
} from '@qualy/value-schema'
import { patternIssues, patternWeightIssues } from '@qualy/value-schema/regex'
import { FAILED_UNDER_SCORING_BUDGET, OVER_SCORING_BUDGET } from '../../report-codes.ts'
import { FormulaScoringBudget } from '../../scoring/budget.ts'
import { invokeForScore } from '../../scoring/invoke.ts'
import { REFERENCE_INPUT, REFERENCE_SOURCE } from '../../scoring/reference.ts'
import { FormulaAuthoring } from '../authoring.ts'
import { contractIdentityOf } from '../contract-identity.ts'
import {
  FormulaBundleFailed,
  FormulaCompileUnavailable,
  FormulaContractInvalid,
  FormulaExecutionLimitExceeded,
  FormulaSourceRefused,
  FormulaSourceTooLarge,
  FormulaTestFailed,
  FormulaTypecheckFailed,
} from '../errors.ts'
import type { Evaluator, RunnableFormula, TestReportRow } from './evaluator.ts'
import type { FormulaTestInput } from './rows.ts'

/** the sandbox transport for __qualyContract, above the largest legal
 * contract so a real one always arrives whole */
const MAX_CONTRACT_TRANSPORT_BYTES = 131_072
/** the canonical bytes of a legal contract; part of the v1 profile budget */
const MAX_CANONICAL_CONTRACT_BYTES = 65_536

/** how often an example that crossed the scoring deadline is asked again, host permitting */
const SCORING_BUDGET_ROUNDS = 3

/** how a sandbox run can fail, as the service declares it */
type SandboxFailure = Effect.Error<ReturnType<Sandbox['Service']['invoke']>>

/**
 * The refusals the value profile raised inside the guest, read back as the
 * facts they are about.
 *
 * `normalizeAtomicSchema` throws `not a profile schema: <path> <reason>; …` -
 * our own wording on both sides of the sandbox - and an author is owed the
 * parameters and the rules, not a stack trace. Anything else keeps the generic
 * classification, with the guest's words carried as detail.
 */
const profileRefusals = (
  message: string,
): readonly { readonly path: string; readonly reason: string }[] => {
  const found = /not a profile schema:\s*(.+)$/.exec(message)
  if (found === null) return []
  return found[1]!
    .split(';')
    .map((one) => /^\s*(\S*)\s+([a-z-]+)\s*$/.exec(one))
    .filter((one): one is RegExpExecArray => one !== null)
    .map((one) => ({ path: one[1] ?? '', reason: one[2]! }))
}

/** everything a source compiles to, before any example runs */
export interface PreparedFormula extends RunnableFormula {
  readonly sourceSha256: string
  readonly contractSha256: string
  /** the runtime instance that proved the contract; answers carry it */
  readonly sandboxRuntime: SandboxRuntimeIdentity
  /** the ABI the artifact actually speaks, as the sidecar reported it */
  readonly formulaAbiVersion: number
  readonly formulaRuntimeSha256: string
  readonly typescriptVersion: string
  readonly esbuildVersion: string
  readonly sourcePolicyVersion: number
  readonly sourcePolicyParserVersion: string
  readonly authoringBuildId: string
}

/** a draft whose examples ran too: everything a version row needs except its number */
interface CompiledFormula extends PreparedFormula {
  readonly report: readonly TestReportRow[]
}

export type CompileRefusal =
  | FormulaSourceTooLarge
  | FormulaSourceRefused
  | FormulaTypecheckFailed
  | FormulaBundleFailed
  | FormulaExecutionLimitExceeded
  | FormulaContractInvalid
  | FormulaTestFailed
  | FormulaCompileUnavailable

/** why a source that is only being tried did not become something that runs */
export type DraftRefusal = Exclude<CompileRefusal, FormulaTestFailed>

/** from a source to a formula that answers, and to one that may be published */
export const makeCompiler = Effect.fnUntraced(function* ({ onLane, evaluateCases }: Evaluator) {
  const sandbox = yield* Sandbox
  const authoring = yield* FormulaAuthoring
  const { limits: scoringLimits } = yield* FormulaScoringBudget

  const extractContract = (
    artifact: string,
    artifactHash: string,
  ): Effect.Effect<
    {
      readonly contract: { input?: unknown; output?: unknown }
      readonly runtime: SandboxRuntimeIdentity
    },
    CompileRefusal
  > =>
    onLane(
      sandbox.invoke({
        artifact,
        artifactHash,
        entrypoint: '__qualyContract',
        arguments: [],
        limits: {
          artifactBytes: MAX_COMPILED_ARTIFACT_BYTES,
          outputBytes: MAX_CONTRACT_TRANSPORT_BYTES,
          // publication-sized deadlines: extracting a contract cold-loads
          // the whole artifact, and this path is a publish, not a score
          softDeadlineMs: 2_000,
          hardDeadlineMs: 10_000,
        },
      }),
    ).pipe(
      // the guest wrote this string, so it is not known to be json until it
      // parses. Thrown here it would be a defect - a 500 on a publish - for
      // the same thing the branch below already calls the author's problem.
      Effect.flatMap((answer) =>
        Effect.try({
          try: () => ({
            contract: JSON.parse(answer.output) as { input?: unknown; output?: unknown },
            runtime: answer.runtime,
          }),
          catch: () =>
            new FormulaContractInvalid({ issues: [{ path: '', reason: 'contract-error' }] }),
        }),
      ),
      Effect.catchTags({
        // the guest's own failure to hand a contract out is the author's
        // problem, classified as such - never a 503
        SandboxEvalFailed: (failure) =>
          Effect.fail(
            new FormulaContractInvalid({
              issues: (() => {
                const refused = profileRefusals(failure.message)
                return refused.length === 0 ? [{ path: '', reason: 'contract-error' }] : refused
              })(),
              detail: `${failure.name}: ${failure.message}`,
            }),
          ),
        SandboxOutputTooLarge: () =>
          Effect.fail(
            new FormulaContractInvalid({ issues: [{ path: '', reason: 'contract-too-large' }] }),
          ),
        SandboxTimeout: (failure) =>
          Effect.fail(
            new FormulaExecutionLimitExceeded({ phase: 'contract', verdict: failure.phase }),
          ),
        SandboxMemoryExceeded: () =>
          Effect.fail(new FormulaExecutionLimitExceeded({ phase: 'contract', verdict: 'memory' })),
        SandboxStackExceeded: () =>
          Effect.fail(new FormulaExecutionLimitExceeded({ phase: 'contract', verdict: 'stack' })),
      }),
      Effect.mapError((failure) =>
        failure instanceof FormulaContractInvalid ||
        failure instanceof FormulaExecutionLimitExceeded
          ? failure
          : new FormulaCompileUnavailable(),
      ),
    )

  // prepare's error union is CompileRefusal for reuse; the draft tools can
  // never see a test failure out of it, and the narrowing keeps that a type
  const dropTestFailure = <A>(
    effect: Effect.Effect<A, CompileRefusal>,
  ): Effect.Effect<A, DraftRefusal> =>
    effect.pipe(
      Effect.catchTag('ASSESSMENT_FORMULA_TEST_FAILED', () =>
        Effect.die(new Error('prepare raised a test failure')),
      ),
    )

  // source -> everything but the examples: the artifact, the proven
  // contract and every identity hash. Preview, try-runs and publication all
  // start HERE, so there is exactly one interpretation of a formula source.
  const prepare = (source: string): Effect.Effect<PreparedFormula, CompileRefusal> =>
    Effect.gen(function* () {
      // the compiler lives behind the authoring service (a separate process
      // in production); refusals come back already dressed as wire errors.
      // Everything AFTER the artifact exists stays here: contract
      // extraction, the score proof and the examples, on the runtime
      // sandbox, followed by the host-side validation of it all.
      const compiled = yield* authoring.compile(source)

      // in a rolling upgrade the sidecar may still speak an older formula
      // ABI; recording this host's constant for an artifact that sidecar
      // built would falsify the version row and its fingerprint. Refuse the
      // pairing outright - an operator outage, not an author mistake.
      if (compiled.formulaAbiVersion !== FORMULA_ABI_VERSION) {
        yield* Effect.logError(
          `authoring sidecar produced formula abi ${compiled.formulaAbiVersion}, this host supports ${FORMULA_ABI_VERSION}`,
        )
        return yield* new FormulaCompileUnavailable()
      }

      const extracted = yield* extractContract(compiled.artifact, compiled.runtimeSha256)
      const contract = extracted.contract

      // patterns are only worth checking on a structurally sound
      // input, and patternIssues itself is fail-closed on any shape:
      // a contract forged past the type system (input: undefined)
      // must end as a 422, never as a host-side throw
      const inputShapeIssues = validateInputProfile(contract.input)
      // what the patterns weigh together first: it stops at the line, where
      // the dialect check compiles every one of them however heavy
      const inputWeightIssues =
        inputShapeIssues.length === 0 ? patternWeightIssues(contract.input) : []
      const inputPatternIssues =
        inputShapeIssues.length === 0 && inputWeightIssues.length === 0
          ? patternIssues(contract.input)
          : inputWeightIssues
      const issues = [
        ...[...inputShapeIssues, ...inputPatternIssues].map((issue) => ({
          path: issue.path === '' ? 'input' : `input.${issue.path}`,
          reason: issue.reason,
        })),
        ...validateAtomicProfile(contract.output).map((issue) => ({
          path: issue.path === '' ? 'output' : `output.${issue.path}`,
          reason: issue.reason,
        })),
      ]
      if (issues.length === 0 && kindOf(contract.output as AtomicSchema) !== 'decimal')
        issues.push({ path: 'output', reason: 'not-a-decimal' })
      if (issues.length > 0) return yield* new FormulaContractInvalid({ issues })

      const inputSchema = normalizeInputSchema(contract.input as InputSchema)
      const outputSchema = normalizeAtomicSchema(contract.output as AtomicSchema)

      // a scoring formula's answer must fit what the scorer can carry:
      // the platform amount is numeric(12,4), so an unbounded or wider
      // output is publishable nowhere and refused here by proof
      const intoScore = assignmentPlan(outputSchema, normalizeAtomicSchema(SCORE_AMOUNT_SCHEMA))
      if (intoScore.kind !== 'direct') issues.push({ path: 'output', reason: 'not-a-score-amount' })

      const { canonicalInput, canonicalOutput, contractSha256 } = contractIdentityOf(
        inputSchema,
        outputSchema,
      )
      if (
        Buffer.byteLength(canonicalInput, 'utf8') + Buffer.byteLength(canonicalOutput, 'utf8') >
        MAX_CANONICAL_CONTRACT_BYTES
      )
        issues.push({ path: '', reason: 'contract-too-large' })
      if (issues.length > 0) return yield* new FormulaContractInvalid({ issues })

      return {
        artifact: compiled.artifact,
        inputSchema,
        outputSchema,
        sourceSha256: compiled.sourceSha256,
        runtimeSha256: compiled.runtimeSha256,
        contractSha256,
        sandboxRuntime: extracted.runtime,
        formulaAbiVersion: compiled.formulaAbiVersion,
        formulaRuntimeSha256: compiled.formulaRuntimeSha256,
        typescriptVersion: compiled.typescriptVersion,
        esbuildVersion: compiled.esbuildVersion,
        sourcePolicyVersion: compiled.sourcePolicyVersion,
        sourcePolicyParserVersion: compiled.sourcePolicyParserVersion,
        authoringBuildId: compiled.authoringBuildId,
      } satisfies PreparedFormula
    })

  const compile = (
    source: string,
    tests: readonly FormulaTestInput[],
  ): Effect.Effect<CompiledFormula, CompileRefusal> =>
    Effect.gen(function* () {
      const prepared = yield* prepare(source)
      const evaluated = yield* evaluateCases(prepared, tests)
      if (
        evaluated.runtime !== null &&
        evaluated.runtime.instanceId !== prepared.sandboxRuntime.instanceId
      ) {
        // contract proven by one runtime instance, examples by another:
        // whichever identity a version row recorded would be part fiction
        yield* Effect.logWarning(
          `sandbox runtime changed between contract and examples: ${prepared.sandboxRuntime.instanceId} -> ${evaluated.runtime.instanceId}`,
        )
        return yield* new FormulaCompileUnavailable()
      }
      // the publish gate: every named example, an expectation on each, all
      // of them passing - the evaluator itself never requires any of that
      const report: TestReportRow[] = evaluated.results.map((row, index) => ({
        name: tests[index]!.name,
        passed: row.passed ?? false,
        expected: row.expected ?? tests[index]!.expected,
        ...(row.actual === undefined ? {} : { actual: row.actual }),
        ...(row.problems === undefined ? {} : { problems: row.problems }),
        ...(row.refusal === undefined ? {} : { refusal: row.refusal }),
        ...(row.defect === undefined ? {} : { defect: row.defect }),
      }))
      if (tests.length === 0 || report.some((row) => !row.passed))
        return yield* new FormulaTestFailed({ report })
      return { ...prepared, report } satisfies CompiledFormula
    })

  // The reference formula (../scoring/reference.ts), compiled the first time
  // a publication needs it and kept: the same source through the same
  // compiler is the same artifact. A compile that failed is not kept.
  const referenceHeld = yield* Ref.make<
    Option.Option<{ readonly runtimeJs: string; readonly runtimeSha256: string }>
  >(Option.none())
  const referenceArtifact = Effect.gen(function* () {
    const held = yield* Ref.get(referenceHeld)
    if (Option.isSome(held)) return held.value
    const compiled = yield* authoring.compile(REFERENCE_SOURCE).pipe(
      Effect.tapError((error) =>
        Effect.logWarning(`the scoring reference formula did not compile: ${error._tag}`),
      ),
      // the reference is the host's own yardstick, not the author's code:
      // whatever keeps it from compiling leaves the question unanswered
      Effect.mapError(() => new FormulaCompileUnavailable()),
    )
    const artifact = { runtimeJs: compiled.artifact, runtimeSha256: compiled.runtimeSha256 }
    yield* Ref.set(referenceHeld, Option.some(artifact))
    return artifact
  })

  /**
   * Whether a version's own examples can be scored in the scoring budget.
   *
   * They passed under the publication's deadline, which is sized for a cold
   * start; a score is asked under a far tighter one, and a version whose own
   * examples cannot be scored in it would pass here and fail every
   * settlement and every read that meets it. So each is asked the way a
   * score asks it - which loads the whole artifact, so whatever the module
   * does as it loads is counted with the run.
   *
   * The budget is the program's CPU time, which a cold engine spends more of
   * than a warm one, so an example that misses it is weighed against the
   * reference formula asked the same way: when the reference
   * fits and the example again does not, the time is the example's own and
   * the version is refused; when even the reference does not fit, the host
   * cannot say anything about the formula right now, and the publication is
   * refused as unavailable, to be asked again - never let through unasked.
   */
  const scoringBudgetCheck = (
    compiled: CompiledFormula,
    tests: readonly FormulaTestInput[],
  ): Effect.Effect<void, FormulaTestFailed | FormulaCompileUnavailable> =>
    Effect.gen(function* () {
      const artifact = { runtimeJs: compiled.artifact, runtimeSha256: compiled.runtimeSha256 }
      const outageOrVerdict = <A>(run: Effect.Effect<A, SandboxFailure>) =>
        onLane(run).pipe(
          Effect.as<string | null>(null),
          Effect.catchTags({
            SandboxUnavailable: () => Effect.fail(new FormulaCompileUnavailable()),
            SandboxWorkerLost: () => Effect.fail(new FormulaCompileUnavailable()),
            SandboxTimeout: () => Effect.succeed(OVER_SCORING_BUDGET),
          }),
          // nothing else differs between the two budgets; whatever else the
          // scoring one refuses is this example failing, named on its row
          Effect.catch((refused) =>
            Effect.logWarning(`an example failed under the scoring budget: ${refused._tag}`).pipe(
              Effect.as(FAILED_UNDER_SCORING_BUDGET),
            ),
          ),
        )
      const reference = Effect.gen(function* () {
        const yardstick = yield* referenceArtifact
        return yield* outageOrVerdict(
          invokeForScore(sandbox, yardstick, REFERENCE_INPUT, scoringLimits),
        )
      })
      const report = [...compiled.report]
      for (const [index, test] of tests.entries()) {
        let verdict: string | null = null
        for (let round = 0; round < SCORING_BUDGET_ROUNDS; round += 1) {
          verdict = yield* outageOrVerdict(
            invokeForScore(sandbox, artifact, test.input, scoringLimits),
          )
          if (verdict !== OVER_SCORING_BUDGET) break
          if ((yield* reference) !== null) {
            yield* Effect.logWarning(
              'the sandbox is too busy to tell whether a formula fits the scoring budget',
            )
            return yield* new FormulaCompileUnavailable()
          }
        }
        if (verdict !== null) report[index] = { ...report[index]!, passed: false, defect: verdict }
      }
      if (report.some((row) => !row.passed)) return yield* new FormulaTestFailed({ report })
    })

  return { prepare, dropTestFailure, compile, scoringBudgetCheck }
})

export type Compiler = Effect.Success<ReturnType<typeof makeCompiler>>
