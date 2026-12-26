/**
 * The formula@1 calculator: a published FormulaVersion, bound to a question.
 *
 * The administrator's whole configuration is one exact UUID. Compiling
 * resolves that immutable version and - for a NEW binding - proves it
 * bindable; a compile that carries the previous plan's own runtime identity
 * is a continuation of an existing binding and is never re-gated, so
 * archiving a function or moving its owner cannot strand a question that
 * already runs it.
 *
 * Neither compile nor verify ever contacts the sandbox: a published
 * version's parameters were checked, its program tried and both frozen at
 * publication, and boot readiness must not require an execution process to
 * be online. Prepare re-proves the whole frozen fact in ONE resolution and
 * captures the exact program that resolution returned; evaluate hands it to
 * the sandbox and reads the answer the one way a formula's answer is read.
 *
 * What a formula was written in plays no part here: a version is a program,
 * and it goes on scoring when its language has long left the product.
 *
 * Every failure carries its kind. Integrity means a frozen promise broke;
 * a refusal is the calculator lawfully saying no; an invariant is the host
 * contradicting itself - a batch the save already locked reported missing,
 * or a version this compile just resolved reported nonexistent.
 */

import { Effect, Exit, Request, RequestResolver, Schema } from 'effect'
import {
  CalculatorContractError,
  CalculatorEvaluationError,
  CalculatorRuntimeError,
  type CalculatorCompileContext,
  type CalculatorHostContext,
  type CalculatorRegistration,
  type CompiledCalculator,
  type FrozenCalculatorContract,
} from '@qualy/plugin-assessment/plugin'
import type { Sandbox, SandboxError } from '@qualy/plugin-sandbox/service'
import { hashCanonicalJson, semanticHashOfInput } from '@qualy/value-schema/hash'
import type { FormulaAnswer } from '../language/index.ts'
import { FORMULA_REF } from './ref.ts'
import { BindableFormulaCatalog, type FormulaNotBindable } from '../server/binding-catalog.ts'
import { formulaRunner, type FormulaRun, type FormulaRunner } from '../server/programs.ts'
import {
  FormulaRuntimeStore,
  type FormulaRuntimeResolutionError,
  type FormulaRuntimeVersion,
} from '../server/runtime-store.ts'

export { FORMULA_REF }
export const RUNTIME_REF_KIND = 'formula-version'
const UUIDV7_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export interface FormulaConfig {
  readonly versionId: string
}

/**
 * The exact raw reading of this calculator's one-field language: a plain
 * object whose own keys are exactly {versionId}, holding a server-minted
 * identity. Shared by the authoring schema below and by the frozen-config
 * decode in resolveFrozen - the two doors a config can arrive through.
 */
export const decodeFormulaConfig = (raw: unknown): FormulaConfig | undefined => {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const proto = Object.getPrototypeOf(raw)
  if (proto !== Object.prototype && proto !== null) return undefined
  const keys = Object.keys(raw)
  if (keys.length !== 1 || keys[0] !== 'versionId') return undefined
  const versionId = (raw as Record<string, unknown>)['versionId']
  if (typeof versionId !== 'string' || !UUIDV7_SHAPE.test(versionId)) return undefined
  return { versionId }
}

/**
 * The strict codec the core's generic config decode runs. It judges the RAW
 * object - Schema.Unknown decodes as identity, so the filter sees what the
 * administrator actually submitted, before any projection could strip an
 * unknown key. An excess key therefore refuses the save at the seam; the
 * calculator's own compile never has to see it to say no.
 */
export const formulaConfigSchema = Schema.Unknown.pipe(
  Schema.check(
    Schema.makeFilter((raw) =>
      decodeFormulaConfig(raw) === undefined
        ? 'a formula binding names exactly { versionId }'
        : undefined,
    ),
  ),
)

const contractRefusal = (
  kind: ConstructorParameters<typeof CalculatorContractError>[0],
  code: string,
  reason: string,
) => new CalculatorContractError(kind, reason, code)

/** how a resolution failure reads at compile time: for a continuation the
 *  version's absence is a broken frozen promise; for a new binding it is
 *  the administrator naming a version that does not exist */
const compileResolutionFailure = (error: FormulaRuntimeResolutionError, continuation: boolean) => {
  switch (error._tag) {
    case 'ASSESSMENT_FORMULA_RUNTIME_MISSING':
      return continuation
        ? contractRefusal(
            'integrity',
            'formula-runtime-missing',
            `formula version ${error.versionId} is frozen onto this question but no longer resolvable`,
          )
        : contractRefusal(
            'refusal',
            'formula-version-not-found',
            `formula version ${error.versionId} does not exist for this tenant`,
          )
    case 'ASSESSMENT_FORMULA_RUNTIME_TAMPERED':
      return contractRefusal(
        'integrity',
        'formula-runtime-tampered',
        `formula version ${error.versionId} no longer matches its published ${error.field}`,
      )
    case 'ASSESSMENT_FORMULA_RUNTIME_UNSUPPORTED':
      return contractRefusal(
        'integrity',
        'formula-runtime-unsupported',
        `formula version ${error.versionId} was published for program interface ${error.programInterface}, which this build does not have`,
      )
  }
}

/** how the bindability answer reads: one lawful refusal, and one answer
 *  that contradicts what this very compile already proved */
const bindabilityFailure = (error: FormulaNotBindable) => {
  switch (error.reason) {
    case 'function-archived':
      return contractRefusal(
        'refusal',
        'formula-function-archived',
        'the formula function is archived; a new binding needs a live one',
      )
    case 'version-not-found':
      // this compile resolved the immutable version moments ago
      return contractRefusal(
        'invariant',
        'formula-version-vanished',
        'a version this compile just resolved is reported nonexistent',
      )
  }
}

const integrity = (reason: string) => new CalculatorRuntimeError('integrity', reason)

/**
 * The one proof behind verify and prepare: strict config decode, exact
 * resolution, and the frozen fact held to it field by field. The contract is
 * what the parameters admit: the hash of the frozen ones must be the frozen
 * contract, which must be the one the version was published with - which the
 * store itself re-proved against the version's own. What prepare executes is
 * what THIS resolution returned.
 */
const resolveFrozenWith = Effect.fnUntraced(function* (
  store: FormulaRuntimeStore['Service'],
  frozen: FrozenCalculatorContract,
  host: CalculatorHostContext,
) {
  const config = decodeFormulaConfig(frozen.config)
  if (config === undefined) {
    return yield* Effect.fail(integrity("the frozen config is not this calculator's language"))
  }
  const resolved = yield* store
    .resolve({ tenantId: host.tenantId, versionId: config.versionId })
    .pipe(
      Effect.mapError((error) =>
        integrity(`formula version ${config.versionId} broke its frozen promise: ${error._tag}`),
      ),
    )
  const reference = frozen.runtimeRef
  if (
    reference === undefined ||
    reference.kind !== RUNTIME_REF_KIND ||
    reference.id !== config.versionId ||
    reference.sha256 !== resolved.programSha256
  ) {
    return yield* Effect.fail(
      integrity('the frozen runtime reference is not this published version'),
    )
  }
  if (frozen.contractHash !== resolved.parametersSha256) {
    return yield* Effect.fail(integrity('the frozen contract is not this published contract'))
  }
  const hash = yield* Effect.try({
    try: () => semanticHashOfInput(frozen.inputSchema),
    catch: () => integrity('the frozen parameters cannot be read as any'),
  })
  if (hash !== frozen.contractHash) {
    return yield* Effect.fail(integrity('the frozen parameters are not the frozen contract'))
  }
  return resolved
})

/**
 * The ways the sandbox does not answer, sorted into the failure taxonomy.
 * None of them says anything about the formula: the account is unavailable
 * for now, never scored from a guess. A program it cannot take is another
 * matter, as this server read the very same one before it was published.
 */
const sandboxFailure = (error: SandboxError) =>
  error._tag === 'SandboxRefused'
    ? new CalculatorEvaluationError('invariant', `a published program was refused: ${error.issue}`)
    : new CalculatorEvaluationError('unavailable', `the sandbox did not answer: ${error._tag}`)

/**
 * How many answers a bound calculator keeps.
 *
 * Every read of an account asks each approved claim's rule again, one
 * sandbox run apiece, and the pages that show an account ask again every
 * half minute. A published formula is a pure program, so the same program
 * told the same values answers the same way every time: it needs asking
 * once. Only what the formula itself said is kept - an amount, or a refusal
 * - never a run that was cut short, which says nothing about the next time.
 * A key is two hashes, so a few thousand of them are a few hundred kilobytes.
 */
export const REMEMBERED_ANSWERS = 4096

type Said = Exclude<FormulaAnswer, { outcome: 'failed' }>

/** the last answers there were, the one asked longest ago the first to go */
const makeMemory = () => {
  // a Map iterates in insertion order and a hit is put back at the end
  const answers = new Map<string, Said>()
  return {
    recall: (key: string): Said | undefined => {
      const hit = answers.get(key)
      if (hit !== undefined) {
        answers.delete(key)
        answers.set(key, hit)
      }
      return hit
    },
    keep: (key: string, answer: Said) => {
      answers.set(key, answer)
      if (answers.size > REMEMBERED_ANSWERS) {
        const oldest = answers.keys().next()
        if (oldest.done !== true) answers.delete(oldest.value)
      }
    },
  }
}

/**
 * One evaluation of one version. The same rule is asked about everybody on a
 * page at the same moment, and what is asked at the same moment goes to the
 * sandbox in one message instead of one apiece.
 */
class Evaluation extends Request.TaggedClass('FormulaEvaluation')<
  { readonly version: FormulaRuntimeVersion; readonly input: Record<string, unknown> },
  FormulaRun,
  CalculatorEvaluationError
> {}

const evaluationsBy = (run: FormulaRunner) =>
  RequestResolver.makeGrouped<Evaluation, string>({
    key: ({ request }) => request.version.programSha256,
    resolver: (entries) =>
      run(
        entries[0].request.version,
        entries.map(({ request }) => request.input),
      ).pipe(
        Effect.mapError(sandboxFailure),
        Effect.map((runs) =>
          entries.forEach((entry, at) => entry.completeUnsafe(Exit.succeed(runs[at]!))),
        ),
      ),
  })

const amountOf = (answer: Said) =>
  answer.outcome === 'amount'
    ? Effect.succeed(answer.amount)
    : Effect.fail(new CalculatorEvaluationError('refusal', answer.reason))

export const formula1: CalculatorRegistration<
  FormulaRuntimeStore | BindableFormulaCatalog | Sandbox
> = {
  kind: 'calculator',
  ref: FORMULA_REF,
  configSchema: formulaConfigSchema,
  bind: Effect.gen(function* () {
    const store = yield* FormulaRuntimeStore
    const bindable = yield* BindableFormulaCatalog
    const evaluations = evaluationsBy(yield* formulaRunner)
    // held by this binding, so it lives as long as the layer and no longer
    const memory = makeMemory()

    const evaluate = Effect.fnUntraced(function* (
      version: FormulaRuntimeVersion,
      input: Record<string, unknown>,
    ) {
      const key = `${version.programSha256}:${hashCanonicalJson(input)}`
      const known = memory.recall(key)
      if (known !== undefined) return yield* amountOf(known)
      const { answer } = yield* Effect.request(new Evaluation({ version, input }), evaluations)
      if (answer.outcome === 'failed') {
        return yield* Effect.fail(
          new CalculatorEvaluationError(
            'execution',
            `the formula did not come to an answer: ${answer.failure.kind}`,
          ),
        )
      }
      memory.keep(key, answer)
      return yield* amountOf(answer)
    })

    const compile = Effect.fnUntraced(function* (
      config: unknown,
      context: CalculatorCompileContext,
    ) {
      // the core seam already refused anything outside the language; this
      // is the defensive re-read, not the gate
      const decoded = decodeFormulaConfig(config)
      if (decoded === undefined) {
        return yield* Effect.fail(
          contractRefusal(
            'invariant',
            'formula-config-invalid',
            'a config the strict schema admitted no longer decodes',
          ),
        )
      }
      const { versionId } = decoded
      const previous = context.previousRuntimeRef
      if (previous !== undefined && previous.kind !== RUNTIME_REF_KIND) {
        // another calculator's identity under this calculator's recompile:
        // the plan and its calculator have come apart
        return yield* Effect.fail(
          contractRefusal(
            'integrity',
            'formula-previous-runtime-alien',
            'the previous plan froze a runtime identity that is not a formula version',
          ),
        )
      }
      const continuation = previous !== undefined && previous.id === versionId
      const resolved = yield* store
        .resolve({ tenantId: context.tenantId, versionId })
        .pipe(Effect.mapError((error) => compileResolutionFailure(error, continuation)))
      if (!continuation) {
        yield* bindable
          .requireBindable(context.tenantId, versionId)
          .pipe(Effect.mapError(bindabilityFailure))
      } else if (previous.sha256 !== resolved.programSha256) {
        // the SAME identity, all three fields of it: a matching id with a
        // corrupt historical sha is a broken frozen promise, and a plain
        // resave must never quietly repair it to the current bytes
        return yield* Effect.fail(
          contractRefusal(
            'integrity',
            'formula-continuation-corrupt',
            "the previous plan's runtime hash is not this version's published hash",
          ),
        )
      }
      return {
        inputSchema: resolved.parameters,
        contractHash: resolved.parametersSha256,
        config: { versionId },
        runtimeRef: { kind: RUNTIME_REF_KIND, id: versionId, sha256: resolved.programSha256 },
      } satisfies CompiledCalculator
    })

    return {
      ref: FORMULA_REF,
      compile,
      verify: (frozen, context) => resolveFrozenWith(store, frozen, context).pipe(Effect.asVoid),
      prepare: (frozen, context) =>
        resolveFrozenWith(store, frozen, context).pipe(
          Effect.map((version) => ({
            evaluate: (input) => evaluate(version, input),
            // a program is a pure function, and the page that writes formulas
            // runs them already
            portable: { program: Buffer.from(version.program).toString('base64') },
          })),
        ),
    }
  }),
}
