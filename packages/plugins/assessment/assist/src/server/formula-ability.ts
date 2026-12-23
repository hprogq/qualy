import { isDeepStrictEqual } from 'node:util'
import { Effect, Schema as S } from 'effect'
import { boundedText, trimmedName, uuidInput } from '@qualy/api-kit/schema'
import {
  FormulaCandidates,
  MAX_EVALUATION_CASES,
  type SavedDraft,
} from '@qualy/plugin-assessment-formula/plugin'
import { formulaTerms } from '@qualy/plugin-assessment-formula/terms'
import { assessmentTerms } from '@qualy/plugin-assessment/terms'
import { Assistant, MOVED, refused, type Outcome } from '@qualy/plugin-assistant/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import { declaredTitle, inputOrder } from '@qualy/value-schema'
import type * as M from '#messages'
import { FormulaCard, FormulaChange, NAMED } from '../formula-card.ts'
import { lineDiff } from '../line-diff.ts'

// What the assistant can do with a person's formulas: find, read and try
// them, and submit a new draft or a change to one.
//
// A formula is tried by the formula plugin's own compiler and evaluator, and
// saved through its own draft save. When somebody is asked, and what comes of
// it, is the platform's (docs/adr/0014-assistant-platform-boundary.md).

const m = messageRefs<typeof M>(import.meta.url)

/**
 * The one import a formula may have, as a formula writes it. It is text put
 * in front of a model, not an import of this package, so its quotes are
 * spelled as escapes that the dependency gates do not read as one.
 */
export const FORMULA_IMPORT = 'import { Schema, defineFormula } from \u0027@qualy/formula\u0027'

export const formulas = Assistant.capability({
  code: 'assessment.formula',
  name: text(m.cap_formula),
  permission: 'assessment.formula.author',
  purpose: { id: 'assessment.formula.drafting', label: text(m.cap_formulaPurpose) },
  data: [{ id: 'assistant.formulas', label: text(m.cap_formulaData), class: 'tenant_content' }],
  objects: {
    formula: {
      label: text(m.object_formula),
      icon: 'square-function',
      version: (revision) => text(m.object_revision, { revision }),
    },
  },
  operations: {
    create: { label: text(m.op_create), undo: text(m.op_createUndo), reach: 'own' },
    change: { label: text(m.op_change), undo: text(m.op_changeUndo), reach: 'own' },
  },
  guide: `Search the library before writing a new formula, and read a formula before reusing or changing it. When one was pointed out to you, use its id.
A formula computes one recognized entry. Evidence, what a reviewer checks, how entries add up and the cap of a score group lie outside it: name them apart from the formula. Settle what the rule leaves open before you write, and never make up a rule.
Take in only facts that change the score, in the words of the person's own table where there is one. No redundant switches, and no input for a unit that never varies. Every input is required.
Supply one complete TypeScript module:
${FORMULA_IMPORT}
export default defineFormula({
 input: Schema.input({count: Schema.integer({minimum: 1, title: 'Count'})}),
 output: Schema.scoreAmount({maxScale: 2}),
 run: (input, q) => q.decimal.mulInteger(q.decimal.fromString('0.2'), input.count),
})
Inputs are made with Schema: choice({gold: 'Gold', silver: 'Silver'}, {title: 'Award'}) takes a map of strings, never a list, and gives the key, as in input.award === 'gold'; integer({minimum, maximum, title}) gives a number; decimal({minimum: '0', maximum: '10', maxScale: 2, title}); boolean({title}); text({minLength, maxLength, pattern, title}), where patterns are RE2 without lookaround or backreferences; date({title}). Write titles and labels in the person's language.
Inside run a decimal input already is a Decimal: use input.hours as it is, never fromString(input.hours). Only the JSON of an example writes decimals as strings; integers are numbers there. q.decimal has fromString for exact constants, fromInteger, add, sub, mul, mulInteger, compare (-1, 0 or 1), min, max, abs, negate and quantize. Reject an input with q.fail('reason'). No other imports, no type escapes, no assertions except as const.
A new draft and a change are compiled and run with all their examples before they are submitted, so do not try the same source on its own first. When one is refused, correct it from the diagnostics and never send the same source again. Give every example a name, the whole input and the expected decimal string. Cover the boundaries, and keep earlier examples that still hold. Never change an expectation only to make it pass: say which one changes and why. Leave source that has nothing to do with the change exactly as it is.
A draft is private and unpublished; publishing happens on its page. Once it is saved, answer briefly, without repeating the source or failed attempts.`,
  terms: { ...assessmentTerms, ...formulaTerms },
  offers: text(m.cap_formulaOffers),
  starters: [text(m.cap_formulaStarterWrite), text(m.cap_formulaStarterCheck)],
})

const revision = S.Int.check(S.isGreaterThan(0))
const source = boundedText(262_144).check(S.isMinLength(1)).annotate({
  description: 'The complete TypeScript module.',
})
const Test = S.Struct({
  name: trimmedName(100),
  input: S.Record(S.String, S.Union([S.String, S.Boolean, S.Finite])),
  expected: boundedText(63).check(S.isMinLength(1)),
})
type Test = typeof Test.Type
const tests = S.Array(Test)
  .check(S.isMinLength(1), S.isMaxLength(MAX_EVALUATION_CASES))
  .annotate({ description: 'All examples it is to have, not only new ones.' })

/** the examples that did not come out as expected, as a refusal carries them */
const FAILED = 'tests-failed'
const isFailedList = S.is(S.Array(S.Struct({ passed: S.optional(S.Boolean) })))
const wentWrong = (outcome: Outcome<unknown> | undefined) => {
  if (outcome?.kind !== 'refused') return undefined
  const { code, details } = outcome
  if (code === MOVED) return text(m.step_moved)
  if (code === FAILED && isFailedList(details))
    return text(m.step_failing, { count: details.filter(({ passed }) => !passed).length })
  return code === 'does-not-compile' ? text(m.step_notRun) : undefined
}

const search = formulas.read({
  name: 'search_formulas',
  description:
    "Search the person's own formulas by name, a page at a time. An empty query lists all of them.",
  parameters: { query: boundedText(255), page: S.optional(revision) },
  result: S.Struct({
    formulas: S.Array(
      S.Struct({
        functionId: S.String,
        name: S.String,
        description: S.NullOr(S.String),
        status: S.String,
        revision: S.Int,
        latestVersion: S.NullOr(S.Int),
      }),
    ),
    page: S.Int,
    pageSize: S.Int,
    total: S.Int,
  }),
  object: 'formula',
  say: ({ query }, outcome) => ({
    doing: query ? text(m.step_searching, { query }) : text(m.step_browsing),
    label: query ? text(m.step_search, { query }) : text(m.step_browse),
    outcome:
      outcome?.kind === 'done'
        ? outcome.result.total
          ? text(m.step_found, { count: outcome.result.total })
          : text(m.step_none)
        : undefined,
  }),
})
const read = formulas.read({
  name: 'read_formula',
  description:
    'Read one formula of the person: the source and the examples of its draft, with the revision a change has to name.',
  parameters: { functionId: uuidInput },
  result: S.Struct({
    functionId: S.String,
    name: S.String,
    archived: S.Boolean,
    revision: S.Int,
    source: S.String,
    tests: S.Array(S.Struct({ name: S.String, input: S.Json, expected: S.String })),
    latestVersion: S.NullOr(S.Int),
  }),
  object: 'formula',
  say: ({ functionId }, outcome) => ({
    doing: text(m.step_reading),
    label: text(m.step_read),
    object: {
      id: functionId,
      name: outcome?.kind === 'done' ? outcome.result.name : undefined,
    },
  }),
})
const trial = formulas.read({
  name: 'trial_formula',
  description:
    'Compile a formula and run examples without saving anything. Give either a source or the functionId of an existing formula.',
  parameters: { source: S.optional(source), functionId: S.optional(uuidInput), tests },
  result: S.Struct({ passed: S.Int }),
  object: 'formula',
  say: ({ functionId, tests }, outcome) => ({
    doing: text(m.step_trying, { count: tests.length }),
    label: text(m.step_try, { count: tests.length }),
    outcome: outcome?.kind === 'done' ? text(m.step_passed) : wentWrong(outcome),
    object: { id: functionId },
  }),
})
const component = 'assessment-assist/formula-card'
const create = formulas.operation('create', {
  name: 'create_formula_draft',
  description:
    'Submit one new private draft, with its complete source and all its examples. Only when the person asked for a new formula.',
  parameters: { name: trimmedName(255), source, tests },
  result: S.Struct({ functionId: S.String, revision: S.Int }),
  object: 'formula',
  card: FormulaCard,
  component,
  say: ({ name }, outcome) => ({
    doing: text(m.step_drafting),
    label: text(m.op_create),
    outcome: wentWrong(outcome),
    object: { name },
  }),
})
const change = formulas.operation('change', {
  name: 'change_formula_draft',
  description:
    'Submit a change to the draft of an existing formula, against the revision that was read: the complete new source and all its examples.',
  parameters: { functionId: uuidInput, baseRevision: revision, source, tests },
  result: S.Struct({
    functionId: S.String,
    revision: S.Int,
    /** `settled`: the person decided on the examples one by one, so read them again */
    examples: S.Literals(['as-submitted', 'settled']),
  }),
  object: 'formula',
  card: FormulaCard,
  detail: FormulaChange,
  component,
  say: ({ functionId }, outcome) => ({
    doing: text(m.step_revising),
    label: text(m.op_change),
    outcome: wentWrong(outcome),
    object: { id: functionId },
  }),
})

type Failed<K extends 'evaluate' | 'readDraft' | 'createDraft' | 'saveDraft'> = Effect.Error<
  ReturnType<FormulaCandidates['Service'][K]>
>

/**
 * What is wrong with the source itself. Anything a refusal carries beyond
 * this, such as the words a formula threw while it was read, stays where it
 * was raised.
 */
const findingsOf = (failure: Failed<'evaluate' | 'readDraft' | 'createDraft' | 'saveDraft'>) => {
  switch (failure._tag) {
    case 'ASSESSMENT_FORMULA_TYPECHECK_FAILED':
      return {
        diagnostics: failure.diagnostics.map(({ line, column, code, message }) => ({
          line,
          column,
          code,
          message,
        })),
      }
    case 'ASSESSMENT_FORMULA_SOURCE_REFUSED':
      return { reason: failure.reason, specifier: failure.specifier }
    case 'ASSESSMENT_FORMULA_CONTRACT_INVALID':
      return { issues: failure.issues.map(({ path, reason }) => ({ path, reason })) }
    case 'ASSESSMENT_FORMULA_EXECUTION_LIMIT_EXCEEDED':
      return { phase: failure.phase }
    default:
      return {}
  }
}

/** why the formula plugin would not do it, for a model to correct itself by */
const refusalOf = (failure: Failed<'evaluate' | 'readDraft' | 'createDraft' | 'saveDraft'>) => {
  switch (failure._tag) {
    case 'ASSESSMENT_FORMULA_AUTHORING_BUSY':
    case 'ASSESSMENT_FORMULA_COMPILE_UNAVAILABLE':
      return refused('busy', { transient: true })
    case 'ACCESS_DENIED':
      return refused('forbidden')
    case 'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND':
      return refused('not-found')
    case 'ASSESSMENT_FORMULA_FUNCTION_ARCHIVED':
    case 'ASSESSMENT_FORMULA_DRAFT_CONFLICT':
    case 'ASSESSMENT_FORMULA_DETAILS_CONFLICT':
      return refused(MOVED)
    case 'ASSESSMENT_FORMULA_TESTS_TOO_LARGE':
      return refused('examples-too-large', { details: { bytes: failure.limit } })
    case 'ASSESSMENT_FORMULA_SOURCE_TOO_LARGE':
      return refused('source-too-large', { details: { bytes: failure.limit } })
    default:
      return refused('does-not-compile', {
        details: { tag: failure._tag, ...findingsOf(failure) },
      })
  }
}

const JsonTests = S.Array(
  S.Struct({ name: S.String, input: S.Record(S.String, S.Json), expected: S.String }),
)
const areExamples = S.is(JsonTests)

/** what becomes of each example; it is the same one as before if it goes by the same name */
const exampleChanges = (
  base: typeof JsonTests.Type,
  next: readonly Test[],
): FormulaChange['examples'] => {
  const left = base.map((example, index) => ({ example, index }))
  const changes: FormulaChange['examples'][number][] = []
  for (const one of next) {
    const at = left.findIndex(({ example }) => example.name === one.name)
    const [was] = at < 0 ? [] : left.splice(at, 1)
    if (!was) {
      changes.push({ kind: 'add', ...one, reason: null })
      continue
    }
    const { example, index } = was
    const input = isDeepStrictEqual(example.input, one.input) ? {} : { input: one.input }
    const expected = example.expected.trim() === one.expected ? {} : { expected: one.expected }
    const both = { ...input, ...expected }
    if (Object.keys(both).length) changes.push({ kind: 'change', index, ...both, reason: null })
  }
  for (const { index } of left) changes.push({ kind: 'remove', index, reason: null })
  return changes
}

const versionOf = (revision: number) => String(revision)
/** where a saved draft says it came from */
const refOf = (conversationId: string) => 'assistant:' + conversationId.toLowerCase()

export const formulaTools = Assistant.tools(
  formulas,
  { search, read, trial, create, change },
  Effect.gen(function* () {
    const library = yield* FormulaCandidates
    const draftOf = (functionId: string, as: Principal) =>
      library.readDraft(functionId.toLowerCase(), as).pipe(Effect.mapError(refusalOf))
    /** compiled and run, and every example came out as it says */
    const proven = Effect.fn('Formulas.proven')(function* (
      source: string,
      tests: readonly Test[],
      as: Principal,
    ) {
      const tried = yield* library.evaluate(source, tests, as).pipe(Effect.mapError(refusalOf))
      if (tried.results.every(({ passed }) => passed === true)) return tried
      return yield* refused(FAILED, {
        details: tried.results.map((result, index) => ({ name: tests[index]?.name, ...result })),
      })
    })
    const target = ({ functionId, name }: SavedDraft, revision: number) => ({
      id: functionId,
      name,
      version: versionOf(revision),
    })
    const movedFrom = ({ archived, draftRevision }: SavedDraft, base: number) =>
      archived || draftRevision !== base

    return {
      search: ({ query, page = 1 }, { principal }) =>
        library.search(query, page, principal).pipe(
          Effect.mapError(({ _tag }) =>
            refused(_tag === 'ACCESS_DENIED' ? 'forbidden' : 'invalid-page'),
          ),
          Effect.map(({ items, ...window }) => ({
            ...window,
            formulas: items.map(({ id, draftRevision, latestVersionNo, ...item }) => ({
              ...item,
              functionId: id,
              revision: draftRevision,
              latestVersion: latestVersionNo,
            })),
          })),
        ),
      read: ({ functionId }, { principal }) =>
        draftOf(functionId, principal).pipe(
          Effect.map((draft) => ({
            functionId: draft.functionId,
            name: draft.name,
            archived: draft.archived,
            revision: draft.draftRevision,
            source: draft.draftSourceTs,
            tests: draft.draftTests.map(({ name, input, expected }) => ({
              name,
              input: input as S.Json,
              expected,
            })),
            latestVersion: draft.latestVersion?.versionNo ?? null,
          })),
        ),
      trial: Effect.fn('Formulas.trial')(function* ({ source, functionId, tests }, { principal }) {
        if ((source === undefined) === (functionId === undefined))
          return yield* refused('one-source-required')
        const code = source ?? (yield* draftOf(functionId!, principal)).draftSourceTs
        yield* proven(code, tests, principal)
        return { passed: tests.length }
      }),
      create: {
        prepare: Effect.fn('Formulas.create')(function* ({ name, source, tests }, { principal }) {
          const { inputSchema } = yield* proven(source, tests, principal)
          const inputs = inputOrder(inputSchema).map(
            (key) => declaredTitle(inputSchema.properties[key]!, '') ?? key,
          )
          return {
            object: { name },
            card: {
              kind: 'create',
              inputs: inputs.slice(0, 2 * NAMED),
              moreInputs: Math.max(0, inputs.length - 2 * NAMED),
              passed: tests.length,
              examples: tests.slice(0, NAMED).map(({ name, expected }) => ({ name, expected })),
            },
            commit: library.createDraft({ name, source, tests }, principal).pipe(
              Effect.mapError(refusalOf),
              Effect.map(({ functionId, draftRevision, name }) => ({
                object: { id: functionId, name, version: versionOf(draftRevision) },
                result: { functionId, revision: draftRevision },
              })),
            ),
          } as const
        }),
      },
      change: {
        prepare: Effect.fn('Formulas.change')(function* (
          { functionId, baseRevision, source, tests },
          { principal, conversationId },
        ) {
          const draft = yield* draftOf(functionId, principal)
          if (movedFrom(draft, baseRevision))
            return yield* refused(MOVED, {
              details: { revision: draft.draftRevision, archived: draft.archived },
            })
          const before = { source: draft.draftSourceTs, tests: draft.draftTests }
          // written before examples had to be readable: its author puts it right first
          if (!areExamples(before.tests)) return yield* refused('unreadable-examples')
          const base = { source: before.source, tests: before.tests }
          const examples = exampleChanges(base.tests, tests)
          if (!examples.length && source === base.source) return 'unchanged' as const
          yield* proven(source, tests, principal)
          const lines = lineDiff(base.source, source)
          const count = (kind: FormulaChange['examples'][number]['kind']) =>
            examples.filter((example) => example.kind === kind).length
          return {
            object: target(draft, baseRevision),
            card: {
              kind: 'change',
              lines: lines && {
                added: lines.filter(({ kind }) => kind === 'added').length,
                removed: lines.filter(({ kind }) => kind === 'removed').length,
              },
              passed: tests.length,
              examples: {
                changed: count('change'),
                added: count('add'),
                removed: count('remove'),
              },
              shown: examples.slice(0, NAMED).map((example) => {
                if (example.kind === 'add')
                  return { name: example.name, was: null, now: example.expected }
                const { name, expected } = base.tests[example.index]!
                return {
                  name,
                  was: expected,
                  now: example.kind === 'remove' ? null : (example.expected ?? expected),
                }
              }),
            },
            detail: { baseRevision, base, source, examples },
            commit: library
              .saveDraft(
                {
                  functionId: draft.functionId,
                  baseRevision,
                  source,
                  tests,
                  ref: refOf(conversationId),
                },
                principal,
              )
              .pipe(
                Effect.mapError(refusalOf),
                Effect.map(({ draftRevision }) => ({
                  object: target(draft, draftRevision),
                  result: {
                    functionId: draft.functionId,
                    revision: draftRevision,
                    examples: 'as-submitted' as const,
                  },
                })),
              ),
          } as const
        }),
        // the author may review it in the editor instead, and save it there
        standing: Effect.fn('Formulas.standing')(function* (
          { functionId, baseRevision, source },
          { principal, conversationId },
        ) {
          const draft = yield* draftOf(functionId, principal)
          const revision = baseRevision + 1
          const saved = yield* library.savedFrom(
            draft.functionId,
            revision,
            refOf(conversationId),
            source,
            principal,
          )
          if (saved)
            return {
              object: target(draft, revision),
              result: {
                functionId: draft.functionId,
                revision,
                examples: saved.edited ? ('settled' as const) : ('as-submitted' as const),
              },
            }
          return movedFrom(draft, baseRevision) ? 'moved' : 'applies'
        }),
      },
    }
  }),
)
