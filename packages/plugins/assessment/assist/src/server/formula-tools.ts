import { randomUUID } from 'node:crypto'
import { Effect, Schema as S } from 'effect'
import { Tool } from 'effect/ai'
import { trimmedName, uuidInput, boundedText } from '@qualy/api-kit/schema'
import { AssistantTools, type ToolResult } from '@qualy/plugin-assistant/plugin'
import {
  FormulaCandidates,
  MAX_EVALUATION_CASES,
  type SavedDraft,
} from '@qualy/plugin-assessment-formula/plugin'
import type { FormulaEditorProposal } from '@qualy/plugin-assessment-formula/surfaces'
import type { Principal } from '@qualy/rbac-contract'
import {
  FORMULA_INPUT_RULES,
  FORMULA_WRITING_RULES,
  proposalExamples,
  type CandidateCase,
} from '../formula-edit.ts'
import { refusalView } from '../formula-candidate.ts'

const instructions = `查找本人的公式库后再决定复用、新建或修改。先用 ask_user 问清会影响计分的歧义，等作者回答。
${FORMULA_WRITING_RULES}
${FORMULA_INPUT_RULES}资格不明确时先提问。只在用户要求新建时创建草稿。已有公式使用 read_formula 读取最新草稿，再按修订号提出建议。
tests 提供完整示例列表，保留仍适用的原示例名称，expected 用十进制字符串。工具报错后修正再试，不得声称已经应用或发布。`
const source = boundedText(262144).check(S.isMinLength(1))
const tests = S.Array(
  S.Struct({
    name: trimmedName(100),
    input: S.Record(S.String, S.Union([S.String, S.Boolean, S.Finite])),
    expected: boundedText(63).check(S.isMinLength(1)),
  }),
).check(S.isMinLength(1), S.isMaxLength(MAX_EVALUATION_CASES))
const revision = S.Int.check(S.isGreaterThan(0))
const summary = trimmedName(1000)
const reject = (error: string, details?: unknown): ToolResult => ({
  failure: true,
  value: { error, details: details ?? null },
})
const resolve = <A, E extends { _tag: string }>(
  task: Effect.Effect<A, E>,
  success: (value: A) => ToolResult,
) => task.pipe(Effect.match({ onFailure: (e) => reject(e._tag), onSuccess: success }))
const value = (data: unknown): ToolResult => ({ value: data })
const ref = (id: string, version: number, name: string) => ({
  type: 'formula',
  id,
  name,
  version: String(version),
})
const moved = (draft: SavedDraft, base: number) => draft.archived || draft.draftRevision !== base

// Keep a stable index for each occurrence, including duplicate names.
// The workbench owns whether each proposed change will actually be applied.
const exampleChanges = (draft: SavedDraft, next: typeof tests.Type, reason: string) => {
  const base = draft.draftTests.map((t) => ({
    ...t,
    input: S.decodeUnknownSync(S.JsonObject)(t.input),
  }))
  const previous = base.map((t, root) => ({ ...t, root, origin: 'author' as const }))
  const available = new Set(previous.map((p) => p.root))
  const cases = next.map((t): CandidateCase => {
    const old = previous.find((p) => available.has(p.root) && p.name === t.name)
    if (old) available.delete(old.root)
    return {
      ...t,
      origin: 'model',
      from: old?.root ?? null,
      reason,
      change: old ? 'migrate' : 'new',
      problem: null,
    }
  })
  const examples = proposalExamples(base, previous, {
    cases,
    removed: Array.from(available, (from) => ({ from, name: base[from]!.name, reason })),
  })
  return { base: { source: draft.draftSourceTs, tests: base }, examples }
}
export const formulaTools = Effect.gen(function* () {
  const library = yield* FormulaCandidates
  const evaluate = (code: string, cases: typeof tests.Type, as: Principal) =>
    library.evaluate(code, cases, as).pipe(
      Effect.match({
        onFailure: (e) => reject(e._tag, refusalView(e)),
        onSuccess: ({ results }) =>
          results.every((r) => r.passed === true) && results.length === cases.length
            ? value({ passed: results.length, results })
            : reject('tests-failed', results),
      }),
    )
  return [
    AssistantTools.define(
      Tool.make('search_formulas', {
        description:
          'Search my own formula library by name. Use an empty query to browse, starting at page 1.',
        parameters: S.Struct({ query: boundedText(255), page: S.optional(revision) }),
      }),
      'read',
      ({ query, page }, ctx) => resolve(library.search(query, page ?? 1, ctx.principal), value),
      { instructions },
    ),
    AssistantTools.define(
      Tool.make('read_formula', {
        description:
          'Read one of my formulas, its draft, tests, revision and latest release contract.',
        parameters: S.Struct({ functionId: uuidInput }),
      }),
      'read',
      ({ functionId }, ctx) => resolve(library.readDraft(functionId, ctx.principal), value),
    ),
    AssistantTools.define(
      Tool.make('trial_formula', {
        description:
          'Compile and run examples without saving. Supply source or an existing functionId, not both.',
        parameters: S.Struct({
          source: S.optional(source),
          functionId: S.optional(uuidInput),
          tests,
        }),
      }),
      'read',
      Effect.fn('FormulaTools.trial')(function* ({ source, functionId, tests }, ctx) {
        if (source && !functionId) return yield* evaluate(source, tests, ctx.principal)
        if (!functionId || source) return reject('one-source-required')
        const read = yield* Effect.result(library.readDraft(functionId, ctx.principal))
        if (read._tag === 'Failure') return reject(read.failure._tag)
        return yield* evaluate(read.success.draftSourceTs, tests, ctx.principal)
      }),
    ),
    AssistantTools.define(
      Tool.make('create_formula_draft', {
        description:
          '仅在用户要求新建时使用。新建一份本人的私有公式草稿，不发布。提供完整源码和至少一个示例。',
        parameters: S.Struct({ name: trimmedName(255), source, tests }),
      }),
      'draft',
      Effect.fn('FormulaTools.create')(function* (input, ctx) {
        const trial = yield* evaluate(input.source, input.tests, ctx.principal)
        if (trial.failure) return trial
        return {
          commit: resolve(library.createDraft(input, ctx.principal), (created) => ({
            value: { ...created, passed: input.tests.length },
            summary: created.name,
            object: ref(created.functionId, created.draftRevision, created.name),
            artifact: { ...created, trial: trial.value },
          })),
        }
      }),
    ),
    AssistantTools.define(
      Tool.make('propose_formula_change', {
        description:
          'Save a proposed change against the exact revision read. Include the complete source and all intended tests. The author applies it.',
        parameters: S.Struct({
          functionId: uuidInput,
          baseRevision: revision,
          source,
          tests,
          summary,
        }),
      }),
      'proposal',
      Effect.fn('FormulaTools.propose')(function* (input, ctx) {
        const { functionId, baseRevision, source, tests, summary } = input
        const read = yield* Effect.result(library.readDraft(functionId, ctx.principal))
        if (read._tag === 'Failure') return reject(read.failure._tag)
        if (moved(read.success, baseRevision)) return reject('stale', read.success.draftRevision)
        const trial = yield* evaluate(source, tests, ctx.principal)
        if (trial.failure) return trial
        return {
          commit: resolve(library.readDraft(functionId, ctx.principal), (draft) => {
            if (moved(draft, baseRevision)) return reject('stale', draft.draftRevision)
            if (draft.draftTests.some((t) => !S.is(S.JsonObject)(t.input)))
              return reject('invalid-base-example')
            const { base, examples } = exampleChanges(draft, tests, summary)
            if (!examples || (!examples.length && source === base.source))
              return reject('unchanged')
            const proposal: FormulaEditorProposal = {
              ref: 'assistant:' + randomUUID(),
              title: summary,
              source,
              base,
              examples,
            }
            return {
              value: {
                functionId,
                baseRevision,
                ref: proposal.ref,
                status: 'pending',
                passed: tests.length,
              },
              summary,
              object: ref(functionId, baseRevision, draft.name),
              artifact: {
                functionId,
                baseRevision,
                proposal,
                trial: trial.value,
                unchangedExamples:
                  base.tests.length - examples.filter((e) => e.kind !== 'add').length,
              },
            }
          }),
        }
      }),
      {
        stale: (artifact, as) =>
          library.readDraft(S.decodeUnknownSync(uuidInput)(artifact['functionId']), as).pipe(
            Effect.match({
              onFailure: () => true,
              onSuccess: (draft) =>
                moved(draft, S.decodeUnknownSync(revision)(artifact['baseRevision'])),
            }),
          ),
      },
    ),
  ]
})
