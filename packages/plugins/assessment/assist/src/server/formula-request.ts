import { Effect, Schema } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { MAX_EVALUATION_CASES } from '@qualy/plugin-assessment-formula/plugin'
import type { FormulaEditorReviewedExample } from '@qualy/plugin-assessment-formula/surfaces'
import { AssistFormulaInputInvalid } from '../errors.ts'
import { fixedContractOf, schemasOf } from '../formula-candidate.ts'
import { fitsContract, type Intent } from '../formula-edit.ts'
import {
  INSTRUCTION_MOST,
  MAX_REPLIES,
  REPLY_MOST,
  RULE_MOST,
  SOURCE_MOST,
} from '../formula-limits.ts'
import { evaluateWithRetries } from './formula-flow.ts'

// What a formula run works from, settled when it is asked for.
//
// The formula as the author has it in the editor - saved or not - or a
// candidate of an earlier run the author goes on from, with its examples as
// the author settled them: what they took of the candidate's is theirs
// from then on, what they left stays as it was, and what they have not
// decided is carried as the model's, still to be decided. Its cases are
// sorted before anything is sent: those whose input and expectation fit
// the contract they were written for, those that only show what comes out,
// and those that do not fit, which are their author's to fix and no repair
// of the code is spent on. The editor's content the exchange began from is
// kept beside it, with which of its examples each case is, so that a
// candidate is always said, and applied, against what the editor held.

/** how many of an exchange's earlier turns the next one is told */
export const HISTORY_MOST = 10

const Json = Schema.Record(Schema.String, Schema.Unknown)

const EditorTest = Schema.Struct({ name: Schema.String, input: Json, expected: Schema.String })

const StoredCase = Schema.Struct({
  name: Schema.String,
  input: Json,
  expected: Schema.NullOr(Schema.String),
  origin: Schema.Literals(['author', 'model']),
  fits: Schema.Boolean,
  /** which of the editor's examples it is, null for one a model added; absent on rows kept before it was */
  root: Schema.optional(Schema.NullOr(Schema.Number)),
  declined: Schema.optional(Schema.Boolean),
  /** the author's last choice, while the model's next one is still pending */
  authorVersion: Schema.optional(EditorTest),
})

/**
 * What the author said of one question a candidate left: by the question,
 * with what it asked and how the candidate handled it, kept so that the
 * answer reads on its own however long the exchange runs. New answers use
 * the actual option text or a note. Older clients also sent `kept` to
 * accept the current handling without a named option.
 */
const Reply = Schema.Struct({
  /** the round that asked it and where it stood among that round's questions */
  question: Schema.String,
  about: Schema.String,
  detail: Schema.String,
  choice: Schema.NullOr(Schema.String),
  kept: Schema.Boolean,
  note: Schema.String,
})
export type Reply = typeof Reply.Type

/** an answer kept before questions were answered by themselves: a topic and words */
const LegacyReply = Schema.Struct({ about: Schema.String, answer: Schema.String })

/** a reply as it was kept, in either shape, read as one */
export const replyOf = (kept: Reply | typeof LegacyReply.Type): Reply =>
  'question' in kept
    ? kept
    : { question: '', about: kept.about, detail: '', choice: null, kept: false, note: kept.answer }

/** one earlier turn of an exchange: what the author asked, and what they answered */
const Turn = Schema.Struct({
  instruction: Schema.NullOr(Schema.String),
  replies: Schema.Array(Reply),
  assistant: Schema.optional(Schema.String),
})
export type Turn = typeof Turn.Type

/** a run's request, as its temporary input keeps it */
export const StoredEdit = Schema.Struct({
  version: Schema.Literal('edit-1'),
  intent: Schema.Literals(['check', 'change', 'create']),
  instruction: Schema.NullOr(Schema.String),
  /** what was asked earlier in the same exchange, oldest first; kept on rows before turns were */
  earlier: Schema.optional(Schema.Array(Schema.String)),
  /** the exchange's earlier turns, oldest first, the last few of them */
  history: Schema.optional(Schema.Array(Turn)),
  /** what the author decided in the exchange and still holds, this turn's answers included */
  decisions: Schema.optional(Schema.Array(Reply)),
  /** the source the exchange began from, to say what it has changed so far */
  conversationBase: Schema.optional(Schema.NullOr(Schema.String)),
  rule: Schema.NullOr(Schema.String),
  replies: Schema.Array(Schema.Union([Reply, LegacyReply])),
  source: Schema.String,
  cases: Schema.Array(StoredCase),
  /** each case's result on the source, where it compiled */
  before: Schema.Array(Schema.NullOr(Json)),
  /** the contract the source declares, or the newest published one where it does not compile */
  contract: Schema.NullOr(Schema.Struct({ input: Json, output: Json })),
  /** which of the two it is; absent on rows kept before it was said */
  contractFrom: Schema.optional(Schema.NullOr(Schema.Literals(['source', 'published']))),
  /** the contract a check keeps, words and all */
  fixed: Schema.NullOr(Schema.Struct({ contractSha256: Schema.String, schemas: Schema.String })),
  /** what the editor held when the chain of runs began: a candidate goes back only onto that */
  editorBase: Schema.Struct({
    source: Schema.String,
    tests: Schema.Array(EditorTest),
    draftRevision: Schema.Number,
  }),
  /** the round this run goes on from, if it does */
  from: Schema.NullOr(Schema.String),
})
export type StoredEdit = typeof StoredEdit.Type

/** a request kept before this shape: read for its history only */
const LegacyRequest = Schema.Struct({
  mode: Schema.Literals(['review', 'revise', 'propose', 'generate']),
  instruction: Schema.NullOr(Schema.String),
  rule: Schema.NullOr(Schema.String),
  baseSource: Schema.String,
})

export type Legacy = {
  readonly version: 'legacy'
  readonly intent: Intent
  readonly instruction: string | null
  readonly rule: string | null
  readonly source: string
}

const decodeStored = Schema.decodeUnknownOption(Schema.fromJsonString(StoredEdit))
const decodeLegacy = Schema.decodeUnknownOption(Schema.fromJsonString(LegacyRequest))
export const encodeStored = Schema.encodeSync(Schema.fromJsonString(StoredEdit))

/** a kept request, in this shape or as an older one is still read */
export const readRequest = (text: string): StoredEdit | Legacy | undefined => {
  const now = decodeStored(text)
  if (now._tag === 'Some') {
    // a request made from the editor, kept before a case said which example
    // it was: its cases are the editor's examples, in their order
    const kept = now.value
    return kept.from !== null || kept.cases.every((one) => one.root !== undefined)
      ? kept
      : { ...kept, cases: kept.cases.map((one, index) => ({ ...one, root: index })) }
  }
  const old = decodeLegacy(text)
  if (old._tag === 'None') return undefined
  const { mode, instruction, rule, baseSource } = old.value
  return {
    version: 'legacy',
    intent: mode === 'review' ? 'check' : mode === 'revise' ? 'change' : 'create',
    instruction,
    rule,
    source: baseSource,
  }
}

/** what the author said of one question, as a request carries it */
export interface ReplyStart {
  /** the round that asked it, and where it stood among its questions: `roundId:index` */
  readonly question: string
  /** one of the options the question offered */
  readonly choice?: string | undefined
  /** the candidate's handling may stand */
  readonly keep?: boolean | undefined
  readonly note?: string | undefined
}

/** what the author asks for, from where */
export interface EditStart {
  readonly intent: Intent
  readonly instruction?: string | undefined
  readonly rule?: string | undefined
  readonly replies?: readonly ReplyStart[] | undefined
  /** the exchange a request from the editor goes on, where it goes on one */
  readonly conversation?: string | undefined
  readonly base:
    | {
        readonly kind: 'editor'
        readonly source: string
        readonly tests: readonly {
          readonly name: string
          readonly input: Readonly<Record<string, unknown>>
          readonly expected: string
        }[]
        readonly draftRevision: number
      }
    | {
        readonly kind: 'round'
        readonly roundId: string
        /** the candidate's examples as the author settled them; without it, nothing is decided */
        readonly examples?: readonly FormulaEditorReviewedExample[] | undefined
      }
}

/**
 * A later reply replaces only the answer to that same question. Two
 * questions can have the same title. Keep older, unnumbered replies apart.
 */
const decisionsOf = (replies: readonly Reply[]): Reply[] => {
  const held = new Map<string | Reply, Reply>()
  for (const one of replies) {
    const key = one.question || one
    held.delete(key)
    held.set(key, one)
  }
  return [...held.values()]
}

/** Read the retained turns in order once the writer owns the next turn. */
export const inConversation = (
  edit: StoredEdit,
  earlier: readonly { request: StoredEdit; summary: string | null }[],
): StoredEdit => {
  const first = earlier[0]?.request
  const history = [
    ...(first?.earlier ?? []).map((instruction) => ({ instruction, replies: [] })),
    ...earlier.map(({ request, summary }, index) => {
      // Leave room for references to a recent list of options. At most
      // 3,000 characters of assistant text accompany the author's turns.
      const limit = index === earlier.length - 1 ? 1_200 : 200
      const text = Array.from(summary?.trim() ?? '')
      const assistant =
        text.length > limit ? text.slice(0, limit - 1).join('') + '…' : text.join('')
      return {
        instruction: request.instruction,
        replies: request.replies.map(replyOf),
        ...(assistant === '' ? {} : { assistant }),
      }
    }),
  ]
  return {
    ...edit,
    history: history.slice(-HISTORY_MOST),
    decisions: decisionsOf([
      ...history.flatMap((turn) => turn.replies),
      ...edit.replies.map(replyOf),
    ]),
    conversationBase: first?.conversationBase ?? first?.editorBase.source ?? edit.editorBase.source,
    rule: edit.rule ?? earlier.findLast((one) => one.request.rule !== null)?.request.rule ?? null,
  }
}

/** an earlier round a run goes on from, as its own run's owner may read it */
export interface PriorRound {
  readonly source: string
  /** its examples with nothing decided about them */
  readonly undecided: readonly FormulaEditorReviewedExample[]
  readonly request: StoredEdit
  /** the exchange its run goes on */
  readonly conversation: string
}

const invalid = (reason: AssistFormulaInputInvalid['reason']) =>
  Effect.fail(new AssistFormulaInputInvalid({ reason }))

/**
 * The request a start makes: the words checked, the base read, its cases
 * sorted on the base's own contract. A compiler that cannot answer now is
 * not the base's fault, and is said as such.
 */
export const prepareEdit = Effect.fn('FormulaRequest.prepare')(function* (input: {
  readonly as: Principal
  readonly start: EditStart
  readonly latest: { readonly inputSchema: object; readonly outputSchema: object } | null
  readonly prior: PriorRound | null
  /** the author's answers, read against the questions they answer */
  readonly replies: readonly Reply[]
}) {
  const { start } = input
  const instruction = start.instruction?.trim() || null
  const rule = start.rule?.trim() || null
  const replies = input.replies
  const onward = start.base.kind === 'round' || start.conversation !== undefined
  // A freshly attached rule is itself a request, even without a message.
  if (
    (start.intent === 'change' || onward) &&
    instruction === null &&
    rule === null &&
    replies.length === 0
  ) {
    return yield* invalid('instruction-missing')
  }
  // a formula begun from nothing needs something to be written from
  if (!onward && start.intent === 'create' && rule === null && instruction === null) {
    return yield* invalid('rule-missing')
  }
  if (
    (instruction?.length ?? 0) > INSTRUCTION_MOST ||
    (rule?.length ?? 0) > RULE_MOST ||
    replies.length > MAX_REPLIES ||
    replies.some((one) => one.note.length > REPLY_MOST)
  ) {
    return yield* invalid('too-long')
  }

  // what the run works from: a source, its examples, and where they came from
  const from =
    start.base.kind === 'editor'
      ? {
          source: start.base.source,
          examples: start.base.tests.map((test, index): FormulaEditorReviewedExample => ({
            ...test,
            index,
            settled: true,
          })),
          editorBase: {
            source: start.base.source,
            tests: start.base.tests,
            draftRevision: start.base.draftRevision,
          },
          // where the source does not compile, the newest publication says what it takes
          fallback:
            input.latest === null
              ? null
              : { input: input.latest.inputSchema, output: input.latest.outputSchema },
          fallbackFrom: input.latest === null ? null : ('published' as const),
          round: null,
        }
      : {
          source: input.prior!.source,
          examples: start.base.examples ?? input.prior!.undecided,
          editorBase: input.prior!.request.editorBase,
          fallback: input.prior!.request.contract,
          fallbackFrom: input.prior!.request.contractFrom ?? null,
          round: start.base.roundId,
        }
  if (from.source.length > SOURCE_MOST) return yield* invalid('too-long')
  if (start.intent === 'check' && !from.source.trim()) return yield* invalid('source-missing')
  if (from.examples.length > MAX_EVALUATION_CASES) return yield* invalid('too-many-cases')
  // every example of the editor's is named at most once, and is one of them
  const named = from.examples.flatMap((one) => (one.index === null ? [] : [one.index]))
  if (
    new Set(named).size !== named.length ||
    named.some((index) => !Number.isInteger(index) || from.editorBase.tests[index] === undefined)
  ) {
    return yield* invalid('examples-invalid')
  }
  // Pending changes to previously accepted additions refer to the prior
  // request, not to the editor. Only the matching round can supply the old value.
  const additions = new Set(
    input.prior?.undecided.flatMap((one) => (one.addedFrom === undefined ? [] : [one.addedFrom])),
  )
  for (const one of from.examples) {
    if (one.addedFrom === undefined) continue
    if (one.index !== null || one.settled || !additions.delete(one.addedFrom)) {
      return yield* invalid('examples-invalid')
    }
  }
  // A follow-up is not a decision on a pending proposal. Keep the last
  // value the author did settle on, even if it is several turns back.
  const previous = new Map(input.prior?.request.cases.map((one) => [one.root, one]))
  const cases = from.examples.map((one) => {
    const before = one.settled
      ? undefined
      : one.index !== null
        ? previous.get(one.index)
        : one.addedFrom !== undefined
          ? input.prior?.request.cases[one.addedFrom]
          : undefined
    const authorVersion =
      before?.origin === 'author'
        ? { name: before.name, input: before.input, expected: before.expected ?? '' }
        : before?.authorVersion
    return {
      name: one.name,
      input: one.input,
      // a case with no expectation only shows what comes out
      expected: one.expected.trim() === '' ? null : one.expected.trim(),
      origin: one.settled ? ('author' as const) : ('model' as const),
      root: one.index,
      ...(one.declined === true ? { declined: true } : {}),
      ...(authorVersion === undefined ? {} : { authorVersion }),
    }
  })
  const tried =
    from.source.trim() === ''
      ? null
      : yield* evaluateWithRetries(
          from.source,
          cases.map((one) => ({
            input: one.input,
            ...(one.expected === null ? {} : { expected: one.expected }),
          })),
          input.as,
        )
  if (tried?.outcome === 'unavailable') {
    return yield* Effect.fail(new FormulaUnavailableNow({ error: tried.error }))
  }
  const evaluation = tried?.outcome === 'evaluated' ? tried.evaluation : null
  const contract =
    evaluation !== null
      ? { input: evaluation.inputSchema, output: evaluation.outputSchema }
      : from.fallback
  const contractFrom = evaluation !== null ? ('source' as const) : from.fallbackFrom
  return {
    version: 'edit-1' as const,
    intent: start.intent,
    instruction,
    rule,
    replies,
    source: from.source,
    cases: cases.map((one, index) => ({
      ...one,
      // where the source does not compile, nothing says a case does not fit;
      // an output out of bounds is the code's, and says nothing about the case
      fits: fitsContract(evaluation?.results[index]),
    })),
    before: cases.map(
      (_, index) => (evaluation?.results[index] ?? null) as Record<string, unknown> | null,
    ),
    contract: contract as StoredEdit['contract'],
    contractFrom: contract === null ? null : contractFrom,
    fixed:
      evaluation !== null
        ? fixedContractOf(evaluation)
        : contract === null
          ? null
          : { contractSha256: '', schemas: schemasOf(contract.input, contract.output) },
    editorBase: from.editorBase,
    from: from.round,
  } satisfies StoredEdit
})

/** the compiler or the sandbox could not take the formula now: asked again later, not refused */
export class FormulaUnavailableNow extends Schema.TaggedError<FormulaUnavailableNow>()(
  'FormulaUnavailableNow',
  { error: Schema.String },
) {}

/**
 * Whether a candidate keeps the contract a check holds it to: words, keys
 * and labels included. Null where there is none to hold it to - the source
 * did not compile and nothing was published - which is not the same as
 * keeping it.
 */
export const keepsContract = (
  fixed: StoredEdit['fixed'],
  candidate: { readonly contractSha256: string; readonly schemas: string },
): boolean | null =>
  fixed === null
    ? null
    : (fixed.contractSha256 === '' || fixed.contractSha256 === candidate.contractSha256) &&
      fixed.schemas === candidate.schemas
