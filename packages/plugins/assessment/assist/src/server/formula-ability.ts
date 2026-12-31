import { isDeepStrictEqual } from 'node:util'
import { Effect, Schema as S } from 'effect'
import { boundedText, trimmedName, uuidInput } from '@qualy/api-kit/schema'
import {
  FormulaCandidates,
  passes,
  type ExampleReport,
  type FormulaExample,
  type SavedDraft,
} from '@qualy/plugin-assessment-formula/plugin'
import { formulaTerms } from '@qualy/plugin-assessment-formula/terms'
import { assessmentTerms } from '@qualy/plugin-assessment/terms'
import { asks } from './asks.ts'
import {
  Assistant,
  MOVED,
  refused,
  type Outcome,
  type ToolContext,
} from '@qualy/plugin-assistant/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import { displayTitle, inputOrder, type InputSchema } from '@qualy/value-schema'
import type * as M from '#messages'
import {
  Examples,
  alteredExamples,
  exampleChanges,
  examplesFrom,
  type AlteredExample,
  type ExampleChange,
  type FailedTry,
} from '../formula/examples.ts'
import {
  Parameters,
  SaidParameter,
  parameterChanges,
  parameterProblems,
  parametersFrom,
  saidParameters,
} from '../formula/parameters.ts'
import {
  CODE_MOST,
  FormulaCard,
  FormulaChange,
  NAMED,
  type Code,
  type ParameterFacts,
} from '../formula-card.ts'
import { lineDiff, type DiffLine } from '@qualy/plugin-assessment-formula/line-diff'

// What the assistant can do with a person's formulas: find, read and try
// them, and submit a new draft, a change to one or its publication.
//
// A formula is tried, saved and published through the formula plugin's own
// library. What it is written in is a language of that library's, which brings
// the words to explain itself, so none is spoken of here. When somebody is
// asked, and what comes of it, is the platform's
// (docs/adr/0014-assistant-platform-boundary.md).

const m = messageRefs<typeof M>(import.meta.url)

export const formulas = Assistant.capability({
  code: 'assessment.formula',
  name: text(m.cap_formula),
  icon: 'square-function',
  permission: 'assessment.formula.author',
  purpose: { id: 'assessment.formula.drafting', label: text(m.cap_formulaPurpose) },
  data: [{ id: 'assistant.formulas', label: text(m.cap_formulaData), class: 'tenant_content' }],
  objects: ['formula'],
  operations: {
    create: { label: text(m.op_create), undo: text(m.op_createUndo), reach: 'own' },
    change: { label: text(m.op_change), undo: text(m.op_changeUndo), reach: 'own' },
    publish: { label: text(m.op_publish), undo: null, reach: 'own' },
  },
  guide: `Search the library before writing a new formula, and read a formula before reusing or changing it. When one was pointed out to you, use its id.
A formula computes one recognized entry. Evidence, what a reviewer checks, how entries add up and the cap of a score group lie outside it: name them apart from the formula. Settle what the rule leaves open before you write, and never make up a rule.
Whether an entry counts at all is not computed either. A reviewer looks into that, approves the entry or rejects it, and only what was approved is ever scored. Wherever a rule gives nothing unless something holds, or nothing once something happened - it has to be on a list, to have been passed, not to have been paid for - that is for the reviewer: it becomes neither an input nor a refusal nor a case of its own. Leave it out of the formula and name it in what you say. Ask only for what makes two approved entries come to different amounts. A number that is asked for anyway may still come to 0 where it is too small to give anything.
Its parameters are what has to be known about an entry. Take in only facts that change the score, in the words of the person's own table where there is one. No redundant switches, and none for a unit that never varies. An entry always has a value for every one of them. Titles and labels are for people, in their language; names are for the source.
Read how formulas are written before the first source you write or change, and keep to it. Whatever the language, a source is told the parameters and either comes to one amount or refuses the entry with a reason, which whoever filed it gets to read. What a rule takes away is a negative amount. An amount has at most four decimal places, so round one that could have more, the way the rule says.
A new draft and a change are compiled and run with all their examples before they are submitted, so do not try the same source on its own first. When one is refused, correct it from what is said and never send the same source again. Every example has a name, a value for every parameter and the amount it has to come to. Cover the boundaries, and keep earlier examples that still hold. Never change an expectation only to make it pass: say which one changes and why. Leave source that has nothing to do with the change exactly as it is.
A draft is private, and nothing is scored by it. Only a published version can be used for an item, and it stays as it is for good: a later change is published as another version, and what uses the earlier one goes on using it. Submit a publication when the person asked for one or needs the formula for an item, once its draft is saved. Name the version after what it settles, in the person's language.
Once something is saved, answer briefly, without repeating the source or failed attempts.`,
  terms: { ...assessmentTerms, ...formulaTerms },
  offers: text(m.cap_formulaOffers),
  asks: [asks.write],
})

const revision = S.Int.check(S.isGreaterThan(0))
const language = boundedText(32).annotate({
  description: 'The id of the language the source is written in, as it was read.',
})
const source = boundedText(262_144)
  .check(S.isMinLength(1))
  .annotate({ description: 'The complete source.' })
const parameters = Parameters.annotate({
  description: 'All it has to be told about an entry, in the order people fill it in.',
})
const examples = Examples.annotate({
  description: 'All examples it is to have, not only new ones.',
})

/** the examples that did not come out as expected, as a refusal carries them */
const FAILED = 'examples-failed'
const isFailedList = S.is(S.Array(S.Struct({ passed: S.Boolean })))
const wentWrong = (outcome: Outcome<unknown> | undefined) => {
  if (outcome?.kind !== 'refused') return undefined
  const { code, details } = outcome
  if (code === MOVED) return text(m.step_moved)
  if (code === FAILED && isFailedList(details))
    return text(m.step_failing, { count: details.filter(({ passed }) => !passed).length })
  return NOT_RUN.has(code) ? text(m.step_notRun) : undefined
}
/** what keeps a formula from being tried at all */
const NOT_RUN: ReadonlySet<string> = new Set([
  'does-not-compile',
  'parameters-invalid',
  'no-such-language',
])

const languages = formulas.read({
  name: 'read_formula_languages',
  description:
    'Read what formulas are written in here: the id of each language and all there is to know to write in it.',
  parameters: {},
  result: S.Struct({
    languages: S.Array(S.Struct({ language: S.String, name: S.String, guide: S.String })),
  }),
  say: () => ({ doing: text(m.step_readingLanguages), label: text(m.step_readLanguages) }),
  forming: () => ({ doing: text(m.step_readingLanguages) }),
})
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
    doing: text(query ? m.step_searching : m.step_browsing),
    label: text(query ? m.step_search : m.step_browse),
    by: query || undefined,
    outcome:
      outcome?.kind === 'done'
        ? outcome.result.total
          ? text(m.step_found, { count: outcome.result.total })
          : text(m.step_none)
        : undefined,
  }),
  forming: () => ({ doing: text(m.step_browsing) }),
})
const read = formulas.read({
  name: 'read_formula',
  description:
    'Read one formula of the person: its draft as it was last saved, with the revision a change has to name.',
  parameters: { functionId: uuidInput },
  result: S.Struct({
    functionId: S.String,
    name: S.String,
    archived: S.Boolean,
    revision: S.Int,
    language: S.String,
    source: S.String,
    parameters: S.Array(SaidParameter),
    examples: S.Array(S.Struct({ name: S.String, input: S.Json, expected: S.String })),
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
  forming: () => ({ doing: text(m.step_reading) }),
})
const trial = formulas.read({
  name: 'trial_formula',
  description:
    'Compile a formula and run examples without saving anything. Give either a formula or the functionId of an existing one.',
  parameters: {
    formula: S.optional(S.Struct({ language, source, parameters })),
    functionId: S.optional(uuidInput),
    examples,
  },
  result: S.Struct({
    passed: S.Int,
    /** what the compiler takes, and would rather have otherwise */
    warnings: S.optional(S.Array(S.String)),
  }),
  object: 'formula',
  say: ({ functionId, examples }, outcome) => ({
    doing: text(m.step_trying, { count: examples.length }),
    label: text(m.step_try, { count: examples.length }),
    outcome: outcome?.kind === 'done' ? text(m.step_passed) : wentWrong(outcome),
    object: { id: functionId },
  }),
  forming: ({ formula, functionId }) => ({
    doing: text(m.step_preparingTrial),
    object: { id: functionId },
    text: formula?.source,
  }),
})
const component = 'assessment-assist/formula-card'
const create = formulas.operation('create', {
  name: 'create_formula_draft',
  description:
    'Submit one new private draft, with its complete source, all its parameters and all its examples. Only when the person asked for a new formula.',
  parameters: { name: trimmedName(255), language, source, parameters, examples },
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
  // its name is whole once something has been written after it
  forming: ({ name, language, source }) => ({
    doing: text(m.step_drafting),
    object: { name: language === undefined ? undefined : name },
    text: source,
  }),
})
const change = formulas.operation('change', {
  name: 'change_formula_draft',
  description:
    'Submit a change to the draft of an existing formula, against the revision that was read: the complete new source, in the language it is written in, and all its examples.',
  parameters: {
    functionId: uuidInput,
    baseRevision: revision,
    source,
    parameters: S.optional(
      Parameters.annotate({
        description:
          'All of its parameters as they are to be, not only new ones. Left out: they stay as they are.',
      }),
    ),
    examples,
    // what was submitted before there was one is still to be read
    summary: S.optional(
      boundedText(80).annotate({
        description:
          'What it does to the scoring, as a heading: one short sentence without a full stop, in the language the person writes in. Always given.',
      }),
    ),
  },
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
  forming: ({ functionId, source }) => ({
    doing: text(m.step_revising),
    object: { id: functionId },
    text: source,
  }),
})

const publish = formulas.operation('publish', {
  name: 'publish_formula',
  description:
    'Submit the draft of a formula, at the revision that was read, to be published as a version that can score items. A published version can be neither changed nor taken back.',
  parameters: {
    functionId: uuidInput,
    revision,
    name: trimmedName(100).annotate({ description: 'What to call this version.' }),
    notes: S.optional(
      boundedText(2000).annotate({ description: 'What is different from the one before it.' }),
    ),
  },
  result: S.Struct({ functionId: S.String, version: S.Int }),
  object: 'formula',
  card: FormulaCard,
  component,
  say: ({ functionId }, outcome) => ({
    doing: text(m.step_publishing),
    label: text(m.op_publish),
    outcome: wentWrong(outcome),
    object: { id: functionId },
  }),
  forming: ({ functionId }) => ({
    doing: text(m.step_publishing),
    object: { id: functionId },
  }),
})

type Asked = 'evaluate' | 'readDraft' | 'createDraft' | 'saveDraft' | 'publication'
type Failed<K extends Asked = Asked> = Effect.Error<ReturnType<FormulaCandidates['Service'][K]>>

/** how much a compiler gets to say at a time */
const PROBLEMS_MOST = 12
const WORDS_MOST = 600

/** examples as a refusal tells of them */
const reported = (report: readonly ExampleReport[]) =>
  report.map((one) => ({ ...one, passed: passes(one.expected, one) }))

/**
 * Why the formula plugin would not do it, for a model to correct itself by:
 * what it is that was tried says which line and which parameter are meant.
 */
const refusalOf =
  (tried: { readonly source?: string; readonly parameters?: readonly string[] } = {}) =>
  (failure: Failed) => {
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
      case 'ASSESSMENT_FORMULA_LANGUAGE_MISSING':
        return refused('no-such-language', { details: { language: failure.language } })
      case 'ASSESSMENT_FORMULA_EXAMPLES_TOO_LARGE':
        return refused('examples-too-large', { details: { bytes: failure.limit } })
      case 'ASSESSMENT_FORMULA_SOURCE_TOO_LARGE':
        return refused('source-too-large', { details: { bytes: failure.limit } })
      case 'BAD_REQUEST':
        return refused('unusable-characters')
      case 'ASSESSMENT_FORMULA_PARAMETERS_INVALID':
        return refused('parameters-invalid', {
          details: { parameters: parameterProblems(tried.parameters ?? [], failure.issues) },
        })
      case 'ASSESSMENT_FORMULA_SOURCE_FAULTY': {
        const lines = tried.source?.split('\n')
        return refused('does-not-compile', {
          details: {
            problems: failure.problems
              .filter(({ severity }) => severity === 'error')
              .slice(0, PROBLEMS_MOST)
              .map(({ at, message }) => ({
                ...(at === null ? {} : { line: at.line, text: lines?.[at.line - 1]?.trim() }),
                message: message.slice(0, WORDS_MOST),
              })),
          },
        })
      }
      case 'ASSESSMENT_FORMULA_EXAMPLES_FAILED':
        return refused(FAILED, { details: reported(failure.report) })
      case 'ASSESSMENT_FORMULA_RELEASE_NAME_TAKEN':
        return refused('version-name-taken')
      case 'ASSESSMENT_FORMULA_VERSION_UNCHANGED':
        return refused('published-already', {
          details: { version: failure.versionNo, name: failure.releaseName },
        })
    }
  }

/** what somebody fills in, by the names people know them by, the first of them */
const inputsOf = (parameters: InputSchema) => {
  const inputs = inputOrder(parameters).map((name) =>
    displayTitle(parameters.properties[name]!, name, ''),
  )
  return {
    inputs: inputs.slice(0, 2 * NAMED),
    moreInputs: Math.max(0, inputs.length - 2 * NAMED),
  }
}
const listed = ({ name, expected }: FormulaExample) => ({ name, expected })
const relisted = ({ name, was, now }: AlteredExample) => ({
  name,
  was,
  expected: now?.expected ?? null,
})

/** a line longer than this is read on the formula's page, and the rest of its text with it */
const LINE_MOST = 200
/** what is shown of a source on a card, for as long as that is little enough to be read there */
const codeOf = (language: string, parts: readonly (readonly DiffLine[])[]): { code?: Code } => {
  const lines = parts.flat()
  return lines.length > 0 &&
    lines.length <= CODE_MOST &&
    lines.every(({ text }) => text.length <= LINE_MOST)
    ? { code: { language, parts } }
    : {}
}
/** the lines a change touches, each run of them for itself */
const touched = (lines: readonly DiffLine[]): readonly (readonly DiffLine[])[] => {
  const runs: DiffLine[][] = []
  lines.forEach((line, at) => {
    if (line.kind === 'same') return
    const goesOn = at > 0 && lines[at - 1]!.kind !== 'same'
    if (goesOn) runs.at(-1)!.push(line)
    else runs.push([line])
  })
  return runs
}
const parameterFacts = (parameters: InputSchema, names: readonly string[]): ParameterFacts[] =>
  saidParameters(parameters)
    .filter(({ name }) => names.includes(name))
    .map(({ name, title, type, least, most, options }) => ({
      name: title ?? name,
      type,
      ...(least === undefined ? {} : { least }),
      ...(most === undefined ? {} : { most }),
      ...(options ? { options: options.map(({ label }) => label) } : {}),
    }))

/** as much as a card holds, with something to spare for what is said around it */
const ROOM = 7 * 1024
const bytesOf = (value: unknown) => Buffer.byteLength(JSON.stringify(value))
/** as many of them as the rest of the card leaves room for */
const fitting = <One>(all: readonly One[], ...rest: readonly unknown[]): readonly One[] => {
  let room = ROOM - bytesOf(rest)
  const end = all.findIndex((one) => (room -= bytesOf(one) + 1) < 0)
  return end < 0 ? all : all.slice(0, end)
}
/** how many are not shown, where that is not all of them */
const moreThan = (shown: number, all: number) => (all > shown ? { more: all - shown } : {})
/** a formula for somebody who does not read its source: what it takes in, and what every example comes to */
const inFull = (
  parameters: InputSchema,
  examples: readonly FormulaExample[],
  altered: readonly AlteredExample[] = [],
  ...rest: readonly unknown[]
) => {
  const inputs = inputsOf(parameters)
  const first = altered.map(({ now }) => now)
  const all = [
    ...altered.map(relisted),
    ...examples.filter((example) => !first.includes(example)).map(listed),
  ]
  const shown = fitting(all, inputs, ...rest)
  return {
    ...inputs,
    passed: examples.length,
    examples: shown,
    ...moreThan(shown.length, all.length),
  }
}

const isSubmitted = S.is(S.Struct({ status: S.Literal('pending') }))
const isFailing = S.is(
  S.Struct({ error: S.Literal(FAILED), details: S.Array(S.Struct({ passed: S.Boolean })) }),
)
const isTry = S.is(
  S.Struct({
    examples: S.Array(
      S.Struct({ name: S.String, input: S.Record(S.String, S.Json), expected: S.String }),
    ),
  }),
)
/** the tries that examples failed in, since the last time something was submitted */
const failedTries = ({ earlier }: ToolContext): readonly FailedTry[] => {
  const calls = earlier()
  return calls
    .slice(calls.findLastIndex(({ result }) => isSubmitted(result)) + 1)
    .flatMap(({ parameters, result }) =>
      isFailing(result) && isTry(parameters)
        ? [{ examples: parameters.examples, report: result.details }]
        : [],
    )
}

/** a schema the library has read, as the json it is */
/** a formula as it travels to the page it is read over on; the library has read all of it */
const whole = ({
  source,
  parameters,
  examples,
}: {
  readonly source: string
  readonly parameters: InputSchema
  readonly examples: readonly FormulaExample[]
}): FormulaChange['base'] => ({
  source,
  parameters: parameters as unknown as Record<string, S.Json>,
  examples: examples.map(({ name, input, expected }) => ({
    name,
    input: input as Record<string, S.Json>,
    expected,
  })),
})

const versionOf = (revision: number) => String(revision)

export const formulaTools = Assistant.tools(
  formulas,
  { languages, search, read, trial, create, change, publish },
  Effect.gen(function* () {
    const library = yield* FormulaCandidates
    const draftOf = (functionId: string, as: Principal) =>
      library.readDraft(functionId.toLowerCase(), as).pipe(Effect.mapError(refusalOf()))
    /** what was given, as the library takes it; what of it cannot be is said at once */
    const given = (
      parameters: typeof Parameters.Type,
      before?: InputSchema,
    ): Effect.Effect<InputSchema, ReturnType<typeof refused>> => {
      const { parameters: made, problems } = parametersFrom(parameters, before)
      return problems.length > 0
        ? Effect.fail(refused('parameters-invalid', { details: { parameters: problems } }))
        : Effect.succeed(made)
    }
    /** compiled and run, and every example came out as it says */
    const proven = Effect.fn('Formulas.proven')(function* (
      formula: {
        readonly language: string
        readonly source: string
        readonly parameters: InputSchema
        readonly examples: readonly FormulaExample[]
      },
      as: Principal,
    ) {
      const { source, examples } = formula
      const parameters = Object.keys(formula.parameters.properties)
      const tried = yield* library
        .evaluate(formula, as)
        .pipe(Effect.mapError(refusalOf({ source, parameters })))
      const report = reported(
        examples.map(({ name, expected }, at) => ({ name, expected, ...tried.outcomes[at]! })),
      )
      if (report.every(({ passed }) => passed)) return tried
      return yield* refused(FAILED, { details: report })
    })
    const target = ({ functionId, name }: SavedDraft, revision: number) => ({
      id: functionId,
      name,
      version: versionOf(revision),
    })
    const movedFrom = ({ archived, draftRevision }: SavedDraft, base: number) =>
      archived || draftRevision !== base

    return {
      languages: () =>
        Effect.succeed({
          languages: library.languages.map(({ id, name, guide }) => ({
            language: id,
            name,
            guide,
          })),
        }),
      search: ({ query, page = 1 }, { principal }) =>
        library.search(query, page, principal).pipe(
          Effect.mapError(refusalOf()),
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
            language: draft.language,
            source: draft.source,
            parameters: saidParameters(draft.parameters),
            examples: draft.examples.map(({ name, input, expected }) => ({
              name,
              input: input as S.Json,
              expected,
            })),
            latestVersion: draft.latestVersion?.versionNo ?? null,
          })),
        ),
      trial: Effect.fn('Formulas.trial')(function* (
        { formula, functionId, examples },
        { principal },
      ) {
        if ((formula === undefined) === (functionId === undefined))
          return yield* refused('one-formula-required')
        const { language, source, parameters } = formula
          ? { ...formula, parameters: yield* given(formula.parameters) }
          : yield* draftOf(functionId!, principal)
        const { problems } = yield* proven(
          { language, source, parameters, examples: examplesFrom(parameters, examples) },
          principal,
        )
        const warnings = problems
          .slice(0, PROBLEMS_MOST)
          .map(({ message }) => message.slice(0, WORDS_MOST))
        return { passed: examples.length, ...(warnings.length ? { warnings } : {}) }
      }),
      create: {
        prepare: Effect.fn('Formulas.create')(function* (
          { name, language, source, ...said },
          context,
        ) {
          const { principal } = context
          const parameters = yield* given(said.parameters)
          const examples = examplesFrom(parameters, said.examples)
          const formula = { language, source, parameters, examples }
          const tried = yield* proven(formula, principal)
          const altered = alteredExamples(failedTries(context), examples)
          const code = codeOf(language, [
            source
              .replace(/\n$/, '')
              .split('\n')
              .map((line) => ({ kind: 'same', text: line })),
          ])
          return {
            object: { name },
            card: { kind: 'create', ...code, ...inFull(tried.parameters, examples, altered, code) },
            commit: library.createDraft({ name, ...formula }, principal).pipe(
              Effect.mapError(refusalOf()),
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
          { functionId, baseRevision, source, summary, ...said },
          context,
        ) {
          const { principal } = context
          const draft = yield* draftOf(functionId, principal)
          if (movedFrom(draft, baseRevision))
            return yield* refused(MOVED, {
              details: { revision: draft.draftRevision, archived: draft.archived },
            })
          const parameters = said.parameters
            ? yield* given(said.parameters, draft.parameters)
            : draft.parameters
          const examples = examplesFrom(parameters, said.examples)
          const changes = exampleChanges(draft.examples, examples)
          const { language } = draft
          const tried = yield* proven({ language, source, parameters, examples }, principal)
          const same =
            source === draft.source &&
            changes.length === 0 &&
            isDeepStrictEqual(tried.parameters, draft.parameters)
          if (same) return 'unchanged' as const
          const lines = lineDiff(draft.source, source)
          const count = (kind: ExampleChange['kind']) =>
            changes.filter((change) => change.kind === kind).length
          const told = parameterChanges(draft.parameters, tried.parameters)
          // one that is again what it was in the draft was nobody's to look at
          const altered = alteredExamples(failedTries(context), examples)
            .filter(({ name, now }) => !now || changes.some((change) => change.name === name))
            .map(relisted)
          const others = changes
            .filter(({ name }) => !altered.some((one) => one.name === name))
            .map(({ name, was, now }) => ({ name, was, now }))
          const code = codeOf(language, touched(lines ?? []))
          const named = {
            changed: parameterFacts(tried.parameters, told.changed),
            added: parameterFacts(tried.parameters, told.added),
            removed: parameterFacts(draft.parameters, told.removed),
          }
          const first = fitting(altered, code, named)
          const shown = fitting(others, first, code, named)
          return {
            object: target(draft, baseRevision),
            card: {
              kind: 'change',
              lines: lines && {
                added: lines.filter(({ kind }) => kind === 'added').length,
                removed: lines.filter(({ kind }) => kind === 'removed').length,
              },
              ...code,
              parameters: {
                changed: told.changed.length,
                added: told.added.length,
                removed: told.removed.length,
              },
              named,
              passed: examples.length,
              examples: {
                changed: count('changed'),
                added: count('added'),
                removed: count('removed'),
              },
              shown,
              ...(first.length ? { altered: first } : {}),
              ...moreThan(first.length + shown.length, altered.length + others.length),
            },
            detail: {
              ...(summary === undefined ? {} : { summary }),
              baseRevision,
              base: whole(draft),
              formula: whole({ source, parameters: tried.parameters, examples }),
            },
            commit: library
              .saveDraft(
                {
                  functionId: draft.functionId,
                  baseRevision,
                  source,
                  parameters,
                  examples,
                },
                principal,
              )
              .pipe(
                Effect.mapError(refusalOf()),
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
        // The author may review it in the editor instead, and save it there.
        // Nothing says of a save where it came from, so it is told by what it
        // holds: this text over that revision, or some of these examples where
        // the text stays as it was.
        standing: Effect.fn('Formulas.standing')(function* (
          { functionId, baseRevision, source, parameters, examples },
          { principal },
        ) {
          const draft = yield* draftOf(functionId, principal)
          const saved = yield* library.savedOver(
            draft.functionId,
            baseRevision,
            { source, parameters: parameters && parametersFrom(parameters).parameters },
            principal,
          )
          if (saved) {
            const wanted = examplesFrom(saved.parameters, examples)
            const settled = exampleChanges(saved.examples, wanted).length
            const { before } = saved
            const taken =
              before === null ||
              !before.same ||
              exampleChanges(before.examples, wanted).length > settled
            if (settled === 0 || taken)
              return {
                object: target(draft, baseRevision + 1),
                result: {
                  functionId: draft.functionId,
                  revision: baseRevision + 1,
                  examples: settled === 0 ? ('as-submitted' as const) : ('settled' as const),
                },
              }
          }
          return movedFrom(draft, baseRevision) ? 'moved' : 'applies'
        }),
      },
      publish: {
        prepare: Effect.fn('Formulas.publish')(function* (
          { functionId, revision, name, notes },
          { principal },
        ) {
          const draft = yield* draftOf(functionId, principal)
          if (movedFrom(draft, revision))
            return yield* refused(MOVED, {
              details: { revision: draft.draftRevision, archived: draft.archived },
            })
          const asked = { functionId: draft.functionId, revision, name, notes: notes || null }
          const tried = {
            source: draft.source,
            parameters: Object.keys(draft.parameters.properties),
          }
          const made = yield* library
            .publication(asked, principal)
            .pipe(Effect.mapError(refusalOf(tried)))
          if (made.made) return 'unchanged' as const
          return {
            object: target(draft, revision),
            card: {
              kind: 'publish',
              version: made.versionNo,
              name: made.releaseName,
              notes: made.releaseNotes,
              ...inFull(made.parameters, draft.examples, [], made.releaseName, made.releaseNotes),
            },
            commit: made.write.pipe(
              Effect.mapError(refusalOf()),
              Effect.map(({ versionNo }) => ({
                object: target(draft, revision),
                result: { functionId: draft.functionId, version: versionNo },
              })),
            ),
          } as const
        }),
      },
    }
  }),
)
