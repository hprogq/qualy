import { assessmentTerms } from '@qualy/plugin-assessment/terms'
import { formulaTerms } from '@qualy/plugin-assessment-formula/terms'
import { randomUUID } from 'node:crypto'
import { Effect, Schema as S } from 'effect'
import { Tool } from 'effect/ai'
import { trimmedName, uuidInput, boundedText } from '@qualy/api-kit/schema'
import { AssistantTools, type ToolResult, type WriteReceipt } from '@qualy/plugin-assistant/plugin'
import {
  FormulaCandidates,
  MAX_EVALUATION_CASES,
  type SavedDraft,
} from '@qualy/plugin-assessment-formula/plugin'
import type { FormulaEditorProposal } from '@qualy/plugin-assessment-formula/surfaces'
import type { Principal } from '@qualy/rbac-contract'
import { proposalExamples, type CandidateCase } from '../formula-edit.ts'
import { FORMULA_IMPORT } from '../formula-contract.ts'
import { refusalView } from '../formula-candidate.ts'

const instructions = `For scoring requests, search the user's formula library first. Read a relevant draft before deciding whether to reuse or change it. When given an explicit reference, use its ID. Resolve scoring ambiguities with ask_user BEFORE creating or proposing anything. Ask distinct questions together, with mutually exclusive choices and room for a custom answer. Answers to ask_user are recorded automatically. Never call record_decision for them. Keep questions short. Never invent policy. Do not ask the user to reconfirm explicit rules.
Each formula computes one recognized entry. Explain evidence, reviewer checks, aggregation and group caps separately. Collect only facts that affect the score. Prefer the user's spreadsheet columns. Avoid redundant switches and fixed input units. All inputs are required.
Supply one complete TypeScript module:
${FORMULA_IMPORT}
export default defineFormula({
 input: Schema.input({count: Schema.integer({minimum: 1, title: 'Count'})}),
 output: Schema.scoreAmount({maxScale: 2}),
 run: (input,q) => q.decimal.mulInteger(q.decimal.fromString('0.2'),input.count),
})
Inputs: Schema.choice({school:'School',college:'College'}, {title:'Level'}) (returns the key string, e.g. input.level === 'school', never an object; pass a string map, not an array), integer({minimum,maximum,title}), decimal({minimum:'0',maximum:'10',maxScale:2,title}), boolean({title}), text({minLength,maxLength,pattern,title}) and date({title}) on Schema. Use the user's language for titles and labels. Patterns use RE2 without lookaround or backreferences. Inside run, Schema.decimal inputs are ALREADY Decimal: use input.hours directly, never fromString(input.hours). Only test JSON represents decimals as strings. Integer inputs are numbers. Compare decimals via q.decimal.compare(a,b) returning -1/0/1. Use q.decimal.fromString with exact decimal strings for constants, fromInteger, add, sub, mul, mulInteger, compare, min, max, abs, negate and quantize. Use q.fail('reason') for rejected inputs. No external imports, type escapes or assertions except as const. Preserve unrelated source exactly.
Both write tools compile and run tests before saving. Use them directly for requested writes. Do not call a separate trial for the same source. Never retry identical rejected code. Supply complete tests with name, input object and expected decimal string. Include boundaries and unchanged prior examples. Do not change expectations to mask failures. Fix errors using the structured diagnostics. Only create if asked. For edits use propose_formula_change with the read revision, explain changes and example impacts, and check the result. Only a pending change needs author review. An auto-applied change is already saved as a draft, never published. Once successful, answer briefly without repeating code or internal attempts.`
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

// A matching candidate ref alone is insufficient: an editor save can carry
// the same ref. Require a local tool receipt for every revision through base.
function ownsChain(writes: readonly WriteReceipt[], id: string, base: number) {
  let revision = 0
  for (const { object, kind, tool } of writes) {
    if (object.type !== 'formula' || object.id !== id) continue
    if (
      revision === 0
        ? kind !== 'created' || tool !== 'create_formula_draft'
        : kind !== 'auto-applied' || tool !== 'propose_formula_change'
    )
      return false
    revision++
    if (object.version !== String(revision)) return false
  }
  return revision === base
}

// Why a change waits for its author rather than being saved, for the card to
// say. What this conversation did not make comes first: it is the case an
// author meets most, and true whatever else has happened to the draft.
const heldBecause = (writes: readonly WriteReceipt[], draft: SavedDraft, id: string) =>
  !writes.some(({ object, kind }) => object.id === id && kind === 'created')
    ? 'elsewhere'
    : draft.latestVersion !== null
      ? 'published'
      : 'edited'

// Keep a stable index for each occurrence, including duplicate names.
// For changes that require review the workbench owns each example decision.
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
export const FORMULA_CAPABILITY = 'assessment.formula'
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
      { instructions, terms: { ...assessmentTerms, ...formulaTerms } },
    ),
    AssistantTools.define(
      Tool.make('read_formula', {
        description:
          'Read one of my formulas, its draft, tests, revision and latest release contract.',
        parameters: S.Struct({ functionId: uuidInput }),
      }),
      'read',
      ({ functionId }, ctx) =>
        resolve(library.readDraft(functionId, ctx.principal), (draft) => ({
          ...value(draft),
          subject: { type: 'formula', name: draft.name },
        })),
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
        return {
          ...(yield* evaluate(read.success.draftSourceTs, tests, ctx.principal)),
          subject: { type: 'formula', name: read.success.name },
        }
      }),
    ),
    AssistantTools.define(
      Tool.make('create_formula_draft', {
        description:
          'Use only when the user requests creation. Preview one private unpublished draft with complete source and examples. Only the user can authorize creation after successful trials.',
        parameters: S.Struct({ name: trimmedName(255), source, tests }),
      }),
      'draft',
      Effect.fn('FormulaTools.create')(function* (input, ctx) {
        const trial = yield* evaluate(input.source, input.tests, ctx.principal)
        if (trial.failure) return trial
        return {
          confirmation: {
            type: 'formula',
            name: input.name,
            passed: input.tests.length,
            failed: 0,
          },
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
          'Save a proposed change against the exact revision read. Include the complete source and all intended tests. Untouched drafts created in this conversation can update automatically. Other edits require review.',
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
        const subject = { type: 'formula', name: read.success.name }
        if (moved(read.success, baseRevision))
          return { ...reject('stale', read.success.draftRevision), subject }
        const trial = yield* evaluate(source, tests, ctx.principal)
        if (trial.failure) return { ...trial, subject }
        return {
          commit: (writes: readonly WriteReceipt[]) =>
            Effect.gen(function* () {
              const current = yield* Effect.result(library.readDraft(functionId, ctx.principal))
              if (current._tag === 'Failure') return reject(current.failure._tag)
              const draft = current.success
              if (moved(draft, baseRevision)) return reject('stale', draft.draftRevision)
              if (draft.draftTests.some((t) => !S.is(S.JsonObject)(t.input)))
                return reject('invalid-base-example')
              const { base, examples } = exampleChanges(draft, tests, summary)
              if (!examples || (!examples.length && source === base.source))
                return reject('unchanged')
              if (
                draft.latestVersion === null &&
                ownsChain(writes, functionId.toLowerCase(), draft.draftRevision)
              ) {
                const advanced = yield* Effect.result(
                  library.advanceDraft(
                    {
                      functionId,
                      baseRevision,
                      source,
                      tests,
                      ref: 'assistant:' + ctx.conversationId.toLowerCase(),
                    },
                    ctx.principal,
                  ),
                )
                if (advanced._tag === 'Failure') {
                  const error = advanced.failure
                  if (error._tag === 'ASSESSMENT_FORMULA_DRAFT_CONFLICT')
                    return reject('stale', error.draftRevision)
                  if (error._tag === 'ASSESSMENT_FORMULA_FUNCTION_ARCHIVED')
                    return reject('stale', baseRevision)
                  return reject(error._tag)
                }
                if (advanced.success) {
                  const saved = advanced.success
                  return {
                    autoApplied: true as const,
                    value: { ...saved, baseRevision, status: 'auto-applied', passed: tests.length },
                    summary,
                    object: ref(saved.functionId, saved.draftRevision, saved.name),
                    artifact: { ...saved, baseRevision, trial: trial.value },
                  }
                }
              }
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
                  heldBecause: heldBecause(writes, draft, functionId.toLowerCase()),
                  trial: trial.value,
                  unchangedExamples:
                    base.tests.length - examples.filter((e) => e.kind !== 'add').length,
                },
              }
            }),
        }
      }),
      {
        saved: (artifact, as, id) => {
          const { functionId, baseRevision, proposal } = S.decodeUnknownSync(
            S.Struct({
              functionId: uuidInput,
              baseRevision: revision,
              proposal: S.Struct({ source }),
            }),
          )(artifact)
          return library
            .savedFrom(functionId, baseRevision + 1, 'assistant:' + id, proposal.source, as)
            .pipe(Effect.map((ok) => (ok ? String(baseRevision + 1) : null)))
        },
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
  ].map((tool) => ({ ...tool, capability: FORMULA_CAPABILITY, objectType: 'formula' }))
})
