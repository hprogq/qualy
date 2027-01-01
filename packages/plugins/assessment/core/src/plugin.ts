import { Context, Layer } from 'effect'
import type { RoundBeside, RoundNamed } from './roster/beside-db.ts'
import type { Effect, Schema } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type {
  BatchNotFound,
  BatchReadOnly,
  ItemNotFound,
  MomentRefused,
  ReviewNotFound,
  ScoreGroupInvalid,
  ScoringUnavailable,
} from './errors.ts'
import type {
  ClaimChange,
  ClaimVersion,
  Conclusion,
  ItemVersion,
  RoundAsOf,
  RoundCounts,
  RoundFrame,
  RoundMoment,
} from './history/types.ts'
import type {
  CreateItemError,
  CreateItemInput,
  QuestionWriting,
  UpdateItemError,
  UpdateItemInput,
} from './item/editing.ts'
import type { QuestionAsked } from './advice/claim.ts'
import type { ItemCheckInput, ItemCheckView } from './item/checking.ts'
import type { ItemView, ScoreGroupView } from './item/views.ts'
import type { NewScoreGroup } from './item/groups.ts'
import type { AtomicSchema, NormalizedInputSchema } from '@qualy/value-schema'
import { ExtensionPoint, Plugin, type PluginFeature } from '@qualy/plugin-kit'
import { boundIssues } from './issues.ts'

export type {
  ClaimAsOf,
  ClaimChange,
  ClaimVersion,
  Conclusion,
  GroupAsOf,
  ItemAsOf,
  ItemVersion,
  PersonAsOf,
  RoundAsOf,
  RoundCounts,
  RoundFrame,
  RoundMoment,
  StageWindow,
} from './history/types.ts'
export type { CheckIssue } from './item/checking.ts'
export type {
  CreateItemError,
  CreateItemInput,
  QuestionWriting,
  UpdateItemError,
  UpdateItemInput,
} from './item/editing.ts'
export {
  News,
  QuestionNews,
  type QuestionNewsOf,
  type QuestionNewsRegistration,
  type QuestionNewsTeller,
} from './item/news.ts'
export {
  type QuestionAt,
  QuestionPart,
  type QuestionPartKeeper,
  QuestionPartRefused,
  QuestionParts,
  questionPartsChanged,
  type QuestionPartWriter,
  QuestionPartWriters,
} from './item/parts.ts'
export type { NewScoreGroup } from './item/groups.ts'
export type { ItemRevisionView, ItemView, ScoreGroupView } from './item/views.ts'
export type { ItemConfigInput } from './item/config.ts'
// how a stored route is read, whichever version wrote it
export { policyModeOf, readPolicy, type PolicyStage, type ReviewPolicy } from './review/policy.ts'
export { planFingerprintOf, type PlanPhase } from './phase/plan.ts'
export { ownSteps, routesInUse, usualRoute, type RouteInUse } from './review/routes.ts'
export {
  FIXED_REF,
  SCORING_CONFIGURATION_VERSION,
  fixedScoring,
  type ScoringConfiguration,
} from './scoring/configuration.ts'
export type { ScoringConfigurationDraft } from './scoring/authoring.ts'
export { MAX_ISSUES } from './issues.ts'
export {
  Arrivals,
  Material,
  type MaterialArrival,
  type MaterialFollower,
} from './advice/arrivals.ts'
export {
  AssessmentClaims,
  type ClaimAtHand,
  type ClaimBeside,
  type ClaimField,
  type ClaimFile,
  type Determination,
  type EarlierWord,
  type QuestionAsked,
  type UnitAbove,
} from './advice/claim.ts'
export { type Asked, askedOf, fieldsSaid, isCode } from './advice/fields.ts'
export type { RoundBeside, RoundNamed } from './roster/beside-db.ts'
export { closenessOf } from './review/likeness.ts'
export { PROMPT_LOCALE, type PromptWords, promptWords, said } from './advice/words.ts'
export {
  Basis,
  BasisCatalog,
  type BasisChange,
  basisChanged,
  BasisChanges,
  type BasisFinder,
  BasisFinders,
  type BasisFollower,
  type BasisKeeper,
  type BasisText,
} from './advice/basis.ts'
export {
  adviceChanged,
  Advisers,
  Advising,
  type Advice,
  type Adviser,
  type AdviserRegistration,
  type AnswerMark,
  type ConditionMark,
  type FieldMark,
  type Notice,
  type RepeatMark,
  type ProposedValue,
  type Spot,
  type Unread,
} from './advice/advice.ts'
export { HeldBack, HoldBack, type HoldingBack } from './advice/held-back.ts'
export {
  Kept,
  KeptRoundCatalog,
  type KeptAccounts,
  type KeptRound,
  type KeptRounds,
  type KeptRoundsRegistration,
} from './statistics/kept.ts'
import type { AssessmentMethods } from './server/index.ts'

// This domain's two faces in the descriptor model: what a plugin writes to
// say "I am a kind of question" and "I am a way of scoring one".
//
// Both mirror the login-driver shape - the protocol family is a driver
// plugin, the instance is a data row. An item type interprets configuration
// and payloads; core owns the tables and never learns what an evidence field
// is. A scoring driver is a named, versioned reference that item
// configuration cites; the reference is declared here and its arithmetic
// arrives with the scoring engine.

/**
 * How a driver refuses a payload; reasons stay structural, never free text.
 * The list is bounded here, whichever driver raises it (`MAX_ISSUES`).
 */
export class ItemPayloadInvalid extends Error {
  readonly _tag = 'ASSESSMENT_ITEM_PAYLOAD_INVALID'
  // plain fields, not parameter properties: bare node loads this source in
  // strip-only mode when resolution imports descriptors
  readonly issues: readonly { readonly field: string; readonly reason: string }[]
  constructor(issues: readonly { readonly field: string; readonly reason: string }[]) {
    const bounded = boundIssues(issues)
    super(`item payload invalid: ${bounded.map((issue) => issue.field).join(', ')}`)
    this.issues = bounded
  }
}

/**
 * One attachment a payload cites, named so core can enforce the citation.
 *
 * accept and maxFileBytes ride along because core is the one holding the
 * trusted file facts (storage's size, its declared type) and the driver is
 * the one holding the field's rules; neither may read the other's side, so
 * the ref is where they meet.
 */
export interface AttachmentRef {
  readonly field: string
  readonly attachmentId: string
  readonly accept?: readonly string[] | undefined
  readonly maxFileBytes?: number | undefined
}

/** what a payload may know about its batch while being decoded */
export interface BatchContext {
  readonly materialRange: { readonly start: string; readonly end: string }
}

/**
 * A kind of question, as a driver.
 *
 * `decodePayload` is the only place a payload's field structure is
 * understood, and `attachmentRefs` is the one concession the shape makes to
 * core's ownership problem: core owns the attachment relation table but
 * cannot read payloads, so the driver names what the payload cites. Without
 * it, core would have to hard-code every driver's field layout.
 */
/** one field of a question a scoring parameter may be bound to */
export interface BindableField {
  /** the field's identity across revisions of the form */
  readonly fieldId: string
  /**
   * Where this revision's payloads keep the field's answer.
   *
   * Identity and address are different questions - a field keeps its id
   * while its key stays pinned to the slot old payloads already use - and
   * nothing here promises the two are ever equal. The plan freezes the
   * address, because seeding reads payloads; compatibility reasons about
   * the identity.
   */
  readonly payloadKey: string
  readonly schema: AtomicSchema
  /**
   * Whether every filing of this question is guaranteed to carry it.
   *
   * A schema says what the value looks like when it is there, which is a
   * different question from whether it is always there. It matters where
   * nobody will be asked afterwards: a question that approves itself has
   * only its defaults, so seeding one from a field a student may leave
   * blank produces a claim that is approved and cannot be scored.
   */
  readonly always: boolean
}

export interface ItemTypeDriver {
  readonly id: string
  /** validates an item's form configuration when an administrator saves it */
  readonly configSchema: Schema.Top
  /**
   * Batch-aware configuration problems the schema cannot see, if the driver
   * has any: a date field whose window misses the round's material range
   * entirely is well-formed and unusable, and only the driver knows both.
   */
  readonly configIssues?: (
    config: unknown,
    batch: BatchContext,
  ) => readonly { readonly path: string; readonly reason: string }[]
  /**
   * Issues only a TRANSITION can have: the candidate judged beside the
   * previous revision's configuration. A field identity is what ties
   * historical answers to recognition bindings across revisions, so a rule
   * like "the same identity may not change its value domain" needs both
   * sides in hand - the schema sees one revision at a time.
   */
  readonly transitionIssues?: (
    previous: unknown,
    next: unknown,
    batch: BatchContext,
  ) => readonly { readonly path: string; readonly reason: string }[]
  readonly decodePayload: (
    config: unknown,
    payload: unknown,
    batch: BatchContext,
  ) => Effect.Effect<unknown, ItemPayloadInvalid>
  /**
   * One answer, written under an older configuration, read as an answer to a
   * newer one - by whatever the driver treats as a field's identity.
   *
   * Only for asking whether a stored answer would still be acceptable under
   * a configuration it was not written under. Reading it back raw would call
   * a deleted field an unknown one and a reordered form a broken one, which
   * says a safe edit is unsafe. A driver without one gets its payloads read
   * as they were written.
   */
  readonly projectPayload?: (fromConfig: unknown, toConfig: unknown, payload: unknown) => unknown
  readonly attachmentRefs: (config: unknown, payload: unknown) => readonly AttachmentRef[]
  /**
   * The fields of this question a scoring parameter may be bound to, as
   * schemas - core learns `fieldId` and a shape, never what an evidence text
   * field or a choice field is. A driver without one offers no bindable
   * field, which is every driver in this phase.
   */
  readonly bindableFields?: (config: unknown, batch: BatchContext) => readonly BindableField[]
  /**
   * The same fields, read off a form that is still being composed.
   *
   * A configuration under construction is not a configuration: a field
   * without a name yet, or two that collide, makes the whole form
   * undecodable - and the editor asks this question while the form is being
   * built out of the very parameters the answer names. So a driver that can
   * read a form field by field says which fields it could read and what is
   * wrong with each of the others, instead of refusing the lot. Never used
   * for a save; the strict schema still judges what is stored.
   */
  readonly draftFields?: (
    config: unknown,
    batch: BatchContext,
  ) => {
    readonly issues: readonly { readonly path: string; readonly reason: string }[]
    readonly bindableFields: readonly BindableField[]
  }
  /** who acts: students filing, staff working a task, or nobody (derived) */
  readonly interaction: 'entry' | 'task' | 'derived'
  /** the scoring references this kind of question defaults to */
  readonly scoring: { readonly calculator: string; readonly aggregator: string }
}

/** every item-type driver this assembly's plugins declare, in plugin order */
export const ItemTypeDeclarations = ExtensionPoint.make<ItemTypeDriver>(
  '@qualy/plugin-assessment/item-types',
  { phase: 'prepare' },
)

/** the one spelling of a driver id; items.item_type carries the same check */
const ITEM_TYPE_FORMAT = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/

/** the compiled catalog: which drivers exist, before any layer builds */
export class ItemTypeCatalog extends Context.Service<
  ItemTypeCatalog,
  ReadonlyMap<string, ItemTypeDriver>
>()('@qualy/plugin-assessment/ItemTypeCatalog') {}

/**
 * The immutable runtime fact a compiled calculator executes, by exact
 * identity. Core carries it opaquely - kind, id and content hash - and the
 * calculator that minted it is the only party that interprets it. fixed@1
 * has none; a stored-program calculator names its published program here.
 */
export interface RuntimeRef {
  readonly kind: string
  readonly id: string
  readonly sha256: string
}

/**
 * What the host tells a calculator about where it is working - and nothing
 * else. Both values come from the host's own row reads or session, never
 * from a stored configuration; a calculator resolving tenant-owned facts
 * must scope by this tenant, so a leaked UUID alone can never cross one.
 */
export interface CalculatorHostContext {
  readonly tenantId: string
  readonly batchId: string
}

export interface CalculatorCompileContext extends CalculatorHostContext {
  /**
   * The runtime identity the item's previous plan froze, if any. A compile
   * that keeps it is a continuation of an existing binding; one that names
   * a different identity is a NEW binding and may be held to stricter
   * eligibility by the calculator.
   */
  readonly previousRuntimeRef?: RuntimeRef
}

export interface CalculatorContract {
  /** the typed input this calculator needs, under this configuration */
  readonly inputSchema: NormalizedInputSchema
  /** the semantic identity of what it needs - annotations never move it */
  readonly contractHash: string
}

export interface CompiledCalculator extends CalculatorContract {
  /**
   * The configuration as this calculator will actually execute it.
   *
   * The host cannot know what any calculator's configuration means, so it
   * cannot tell that `"3.0"` and `"3.00"` are one amount and `{a,b}` and
   * `{b,a}` are one rule. The calculator can, and says so here once, at
   * compile time. The plan stores THIS; the item revision keeps what the
   * administrator wrote. That is what makes a plan's identity semantic:
   * re-saving a question spelled differently must not look like a different
   * arithmetic to anybody reading hashes.
   */
  readonly config: unknown
  /** the exact runtime fact this compilation is bound to, when there is one */
  readonly runtimeRef?: RuntimeRef
}

/**
 * What KIND of failure a calculator is reporting - the taxonomy every
 * failure carries from 7.3 on, consumed by the failure-handling work later:
 *
 * - `refusal`: the calculator itself said no on a lawful input or
 *   configuration (a formula's own q.fail, an ineligible binding);
 * - `unavailable`: retryable infrastructure - the execution process is
 *   down or was lost mid-call;
 * - `execution`: the program failed to compute on a lawful input
 *   (timeout, memory, an uncaught exception, a malformed answer);
 * - `integrity`: a frozen promise no longer holds - a runtime reference,
 *   hash, contract or persisted profile that storage can no longer honor;
 * - `invariant`: the host already proved this impossible, and it happened
 *   anyway.
 */
export type CalculatorFailureKind =
  | 'refusal'
  | 'unavailable'
  | 'execution'
  | 'integrity'
  | 'invariant'

/** the calculator could not say what it needs, under this configuration */
export class CalculatorContractError extends Error {
  readonly _tag = 'ASSESSMENT_CALCULATOR_CONTRACT_ERROR'
  readonly kind: CalculatorFailureKind
  readonly reason: string
  /** a stable kebab-case code for the plan issue, when the calculator has
   *  one more precise than the generic contract-unavailable */
  readonly code?: string
  constructor(kind: CalculatorFailureKind, reason: string, code?: string) {
    super(`calculator contract unavailable: ${reason}`)
    this.kind = kind
    this.reason = reason
    if (code !== undefined) this.code = code
  }
}

/** the calculator refused, or failed, on an input the host had already proven */
export class CalculatorEvaluationError extends Error {
  readonly _tag = 'ASSESSMENT_CALCULATOR_EVALUATION_ERROR'
  readonly kind: CalculatorFailureKind
  readonly reason: string
  constructor(kind: CalculatorFailureKind, reason: string) {
    super(`calculator evaluation failed: ${reason}`)
    this.kind = kind
    this.reason = reason
  }
}

/** the frozen runtime fact behind a plan cannot be verified or prepared */
export class CalculatorRuntimeError extends Error {
  readonly _tag = 'ASSESSMENT_CALCULATOR_RUNTIME_ERROR'
  readonly kind: CalculatorFailureKind
  readonly reason: string
  constructor(kind: CalculatorFailureKind, reason: string) {
    super(`calculator runtime unavailable: ${reason}`)
    this.kind = kind
    this.reason = reason
  }
}

/**
 * Everything a stored plan froze about its calculator, handed whole to the
 * runtime half. `verify` and `prepare` receive the complete frozen fact -
 * config, contract identity, the exact schemas, the runtime reference and
 * the profile versions the plan was proven under - so a stored-program
 * calculator can prove "the plan's claimed contract IS my program's
 * contract" instead of trusting whoever assembled the call.
 */
export interface FrozenCalculatorContract {
  readonly config: unknown
  readonly contractHash: string
  readonly runtimeRef?: RuntimeRef
  readonly inputSchema: NormalizedInputSchema
  readonly valueSchemaProfileVersion: number
  readonly regexProfileVersion: number
}

/** one already-bound calculator, prepared for one plan: evaluate many times */
export interface PreparedCalculator {
  /** the amount, as an exact decimal string, for one already-validated input */
  readonly evaluate: (
    input: Record<string, unknown>,
  ) => Effect.Effect<string, CalculatorEvaluationError>
  /**
   * What a page needs to do the same arithmetic itself, as JSON, for the half
   * of this calculator that runs there (`./client/calculators`). It only
   * tells whoever is deciding what their values come to while they set them:
   * the amount that counts is always the one `evaluate` gives. Absent where
   * the arithmetic cannot leave the server.
   */
  readonly portable?: unknown
}

/**
 * A calculator with its services already captured, closed over by `bind`.
 *
 * Every method here is `R = never` on purpose: the one seam where a
 * calculator acquires services is its registration's `bind`, and what bind
 * returns must be finished with acquiring. A `prepare` that could still
 * demand services would merely move the old `CalculatorDriver<R>` problem
 * one interface later.
 *
 * `compile` freezes a stored configuration once, when a question is saved -
 * never per entry. `verify` re-proves a frozen plan's runtime fact at boot
 * without contacting any execution process. `prepare` resolves what one
 * plan needs to evaluate - once per plan per request - and hands back the
 * closure that runs per entry.
 */
export interface BoundCalculator {
  readonly ref: string
  readonly compile: (
    config: unknown,
    context: CalculatorCompileContext,
  ) => Effect.Effect<CompiledCalculator, CalculatorContractError>
  readonly verify: (
    frozen: FrozenCalculatorContract,
    context: CalculatorHostContext,
  ) => Effect.Effect<void, CalculatorRuntimeError>
  readonly prepare: (
    frozen: FrozenCalculatorContract,
    context: CalculatorHostContext,
  ) => Effect.Effect<PreparedCalculator, CalculatorRuntimeError>
}

/**
 * One calculator, registered once, contributed to two channels by
 * `Scoring.calculator`: its declaration (ref and config schema, a prepare
 * value) and its runtime binding.
 *
 * `R` lives here and nowhere else. The built-in arithmetic needs nothing;
 * a calculator backed by a stored function reaches its library and sandbox
 * inside `bind`, whose layer builds in the runtime phase - above the
 * complete service graph, wired by the composition root, never through a
 * module global filled in after the fact.
 *
 * The reference format is `name@version` because the promise is replay: a
 * frozen run cites the exact arithmetic it used, and a change that would
 * alter any result is a new version beside the old one, not an edit. Amounts
 * cross this boundary as exact decimal strings and become 1e-4 integers on
 * the host's side; floats never appear.
 */
export interface CalculatorRegistration<R = never> {
  readonly kind: 'calculator'
  readonly ref: string
  /** validates the config an item revision stores under this reference */
  readonly configSchema: Schema.Top
  readonly bind: Effect.Effect<BoundCalculator, never, R>
}

/** the prepare-phase face of a calculator: what exists, what it stores */
export interface CalculatorDefinition {
  readonly kind: 'calculator'
  readonly ref: string
  readonly configSchema: Schema.Top
}

export interface AggregatorDriver {
  readonly kind: 'aggregator'
  readonly ref: string
  /** validates the config an item revision stores under this reference */
  readonly configSchema: Schema.Top
  /**
   * Folds an item's approved amounts into the item's amount - and says, per
   * entry, whether it counted. The account is the product (§8): a rule like
   * "only the highest office counts" must be able to explain every line it
   * left out, so a bare total is not an acceptable answer.
   */
  readonly aggregate: (
    config: unknown,
    entries: readonly { readonly entryId: string; readonly amount: bigint }[],
  ) => AggregationResult
}

export interface AggregatedEntry {
  readonly entryId: string
  readonly included: boolean
  /** what this entry contributed - 0n when it did not count */
  readonly effectiveAmount: bigint
  /** why it did not count, for the line that explains it */
  readonly reason?: 'not-selected'
}

export interface AggregationResult {
  readonly total: bigint
  /**
   * One decision per entry it was given, each naming its own.
   *
   * The ledger matches these by `entryId`, so an aggregator is free to
   * return them in whatever order suits its own algorithm - and an answer
   * that drops, repeats or invents an entry is refused rather than mapped
   * onto whichever claim happened to sit at that index.
   */
  readonly entries: readonly AggregatedEntry[]
}

/**
 * What the prepare phase knows about scoring: calculator declarations and
 * whole aggregators. An aggregator IS its definition - a pure fold with no
 * services to acquire - which is why it has no runtime half and takes no
 * part in the runtime channel's completeness rule.
 */
export type ScoringDefinition = CalculatorDefinition | AggregatorDriver

/** every scoring definition this assembly's plugins declare, in plugin order */
export const ScoringDefinitions = ExtensionPoint.make<ScoringDefinition>(
  '@qualy/plugin-assessment/scoring-definitions',
  { phase: 'prepare' },
)

/**
 * Every calculator's runtime registration, bound in the runtime phase.
 *
 * The `R` each registration's `bind` carries is erased at the contribution -
 * the provider's layer carries the real requirements, and the composition
 * root discharges them with the running services. That is the one declared
 * erasure of this model, re-proven by the boot.
 */
export const ScoringRuntimes = ExtensionPoint.make<CalculatorRegistration<unknown>>(
  '@qualy/plugin-assessment/scoring-runtimes',
  { phase: 'runtime' },
)

/**
 * Why one person may not create a binding another person could.
 *
 * A calculator's contract is a fact about arithmetic and is proven without
 * anybody's identity - that is what makes a frozen plan replayable years
 * later by a scorer with no session at all. But WHO may point a question at
 * a particular program is an authoring question, and authoring questions
 * have an actor.
 *
 * So the actor never reaches the calculator. It reaches this, a seam beside
 * it: the host asks the owning plugin, before it compiles anything, whether
 * this principal may bind this configuration afresh. A continuation - the
 * question already runs this exact program - is not a new binding and is
 * never re-asked, because a rule about who may START something must not
 * quietly become a rule about who may keep a question working.
 */
export interface ScoringAuthoringRefusal {
  /** a path into the submitted configuration, as the compiler spells them */
  readonly path: string
  /** a stable word the contributing plugin owns and translates */
  readonly reason: string
}

export interface ScoringAuthoringInput {
  readonly tenantId: string
  readonly batchId: string
  readonly principal: Principal
  /** the configuration as submitted; the owning plugin reads its own
   *  language, and one it cannot read is not this seam's refusal to make */
  readonly config: unknown
  /** the runtime identity this question's previous plan froze, when the
   *  SAME calculator is being recompiled */
  readonly previousRuntimeRef?: RuntimeRef
}

export interface BoundScoringAuthoringPolicy {
  readonly authorize: (input: ScoringAuthoringInput) => Effect.Effect<void, ScoringAuthoringRefusal>
}

/**
 * One calculator's authoring policy, bound the way its runtime is.
 *
 * The `R` closes at bind, exactly as a calculator's does: what the policy
 * needs from the running graph it acquires once, while its layer builds,
 * and what it hands back asks for nothing. A registration that kept an open
 * requirement would make the seam's own dependencies invisible to the boot.
 */
export interface ScoringAuthoringPolicyRegistration<R = never> {
  readonly ref: string
  readonly bind: Effect.Effect<BoundScoringAuthoringPolicy, never, R>
}

export const ScoringAuthoringPolicies = ExtensionPoint.make<
  ScoringAuthoringPolicyRegistration<unknown>
>('@qualy/plugin-assessment/scoring-authoring-policies', { phase: 'runtime' })

/**
 * The bound policies, by calculator reference. A calculator with none is
 * unrestricted - most arithmetic is nobody's property.
 */
export class ScoringAuthoringPolicyCatalog extends Context.Service<
  ScoringAuthoringPolicyCatalog,
  { readonly authorize: ScoringAuthoringPolicyCatalogShape['authorize'] }
>()('@qualy/plugin-assessment/ScoringAuthoringPolicyCatalog') {}

interface ScoringAuthoringPolicyCatalogShape {
  readonly authorize: (
    ref: string,
    input: ScoringAuthoringInput,
  ) => Effect.Effect<void, ScoringAuthoringRefusal>
}

/**
 * The narrow face assessment offers other plugins about one round's
 * administration - and nothing else.
 *
 * Questions deliberately apart. `requireManage` is the ACTOR gate:
 * whether this principal administers this batch, by the same frozen-anchors
 * + live-roster predicate the batch list projects as `manageable`. `boundary`
 * is a FACT: whether the batch exists and which frozen units it is
 * administered from - no actor involved, because a consumer deciding
 * eligibility (may this formula anchor NEW configuration here?) is not
 * authenticating anybody; its caller already did. An unknown batch answers
 * BatchNotFound from both; a real batch with no anchors answers an empty
 * boundary, which is a different fact and never collapses into not-found.
 *
 * `holdManaged` is the actor gate of a WRITE: asked inside the caller's
 * transaction, and true until it ends.
 */
export class AssessmentConfigurationAccess extends Context.Service<
  AssessmentConfigurationAccess,
  {
    /** `also` names further permissions they have to hold, over all of the round as well */
    readonly requireManage: (
      tenantId: string,
      batchId: string,
      as: Principal,
      also?: readonly string[],
    ) => Effect.Effect<void, BatchNotFound | AccessDenied>
    /**
     * The same for whoever goes on to write about the round. It holds the
     * round and then the tenant, the order every write about a round takes
     * them in, and asks only then: neither the round nor what the caller may
     * do in it changes under what they write.
     */
    readonly holdManaged: (
      tenantId: string,
      batchId: string,
      as: Principal,
      also?: readonly string[],
    ) => Effect.Effect<void, BatchNotFound | AccessDenied>
    readonly boundary: (
      tenantId: string,
      batchId: string,
    ) => Effect.Effect<{ readonly managementAnchors: readonly string[] }, BatchNotFound>
    /**
     * Other rounds that people of this one are in as well, the most of them
     * first, among those whoever asks may see: for saying which rounds have
     * to do with one another.
     */
    readonly roundsBeside: (
      tenantId: string,
      batchId: string,
      as: Principal,
      filter: { readonly search: string; readonly page: number; readonly limit: number },
    ) => Effect.Effect<{ readonly items: readonly RoundBeside[]; readonly total: number }>
    /** those of these rounds whoever asks may see */
    readonly roundsSeen: (
      tenantId: string,
      batchIds: readonly string[],
      as: Principal,
    ) => Effect.Effect<readonly string[]>
    /** what these rounds are called, as far as they are there */
    readonly roundNames: (
      tenantId: string,
      batchIds: readonly string[],
    ) => Effect.Effect<readonly RoundNamed[]>
  }
>()('@qualy/plugin-assessment/ConfigurationAccess') {}

/** where a question belongs, and whether whoever asked runs the round it is of */
export interface QuestionPlace {
  readonly batchId: string
  readonly itemId: string
  readonly manages: boolean
}

/** a question somebody is shown, by the names it and its round have */
export interface ShownQuestion {
  readonly batchId: string
  readonly batchName: string
  readonly itemId: string
  readonly title: string
}

/**
 * Who reads what another plugin keeps of a question or a claim.
 *
 * Told by what the pages of this plugin show: `ofQuestion` admits whoever the
 * question itself is shown to, `ofClaim` whoever may judge the claim now or
 * runs its round - and never the one whose claim it is, who would file to what
 * reviewers note among themselves. To everybody else there is no such thing.
 * `shown` is every question somebody is shown in the rounds that are under
 * way, the newest of them first.
 */
export class AssessmentReaders extends Context.Service<
  AssessmentReaders,
  {
    readonly ofQuestion: (
      tenantId: string,
      itemId: string,
      as: Principal,
    ) => Effect.Effect<QuestionPlace, ItemNotFound>
    readonly ofClaim: (
      tenantId: string,
      instanceId: string,
      as: Principal,
    ) => Effect.Effect<QuestionPlace, ReviewNotFound>
    readonly shown: (tenantId: string, as: Principal) => Effect.Effect<readonly ShownQuestion[]>
  }
>()('@qualy/plugin-assessment/Readers') {}

/** what of a round is read to be told of: everything its pages show, and nothing that changes it */
type RoundReading = Pick<
  AssessmentMethods,
  | 'listRounds'
  | 'getBatch'
  | 'timeline'
  | 'getMyOverview'
  | 'getOwed'
  | 'getMyResult'
  | 'listMyEntries'
  | 'getEntryHistory'
  | 'listVacancies'
  | 'listRoster'
  | 'getParticipantResult'
  | 'listClaims'
  | 'getClaim'
  | 'getStatistics'
  | 'getScoreSpread'
  | 'getGroupStatistics'
  | 'getItemStatistics'
  | 'listUnitStatistics'
  | 'listPeopleNearLine'
  | 'getReviewStatistics'
  | 'getReviewerStatistics'
>

/**
 * A round as its pages tell of it, for a neighbour that tells of it in words.
 *
 * The very methods the pages are answered by, so somebody is told here what
 * they would be shown there and is refused what they would be refused: each
 * of them asks by itself who may have it.
 */
export class AssessmentReading extends Context.Service<AssessmentReading, RoundReading>()(
  '@qualy/plugin-assessment/Reading',
) {}

/**
 * A round being set up, for a neighbour that prepares one for somebody.
 *
 * Again the very methods of the pages: what may be chosen, the round itself,
 * and its stages by what they are and what they open. When a stage begins is
 * not here. The first time one is given a time the round starts running, and
 * that is decided where it can be seen.
 */
export class AssessmentRoundMaking extends Context.Service<
  AssessmentRoundMaking,
  Pick<
    AssessmentMethods,
    'scopeOptions' | 'userTypeOptions' | 'createBatch' | 'getPlan' | 'replacePlan'
  >
>()('@qualy/plugin-assessment/RoundMaking') {}

/**
 * What a question is scored by RIGHT NOW, as its frozen plan says.
 *
 * A second narrow face beside the configuration one, and deliberately not
 * folded into it: that one answers who may administer a round and where it
 * is run from, this one answers a question of fact about one question's
 * arithmetic. A calculator plugin building an authoring screen needs to
 * show what the question is bound to today, and the only truthful source
 * for that is the compiled plan - the authored configuration is what
 * somebody typed, while the plan is what the scorer will actually run, and
 * a plan is where the exact runtime identity lives.
 *
 * The answer is opaque to this plugin: a reference and the frozen contract
 * behind it. Whether `formula@1` means anything, and what a runtime
 * reference of some particular kind implies, is the asking plugin's to
 * interpret and this one's to never learn.
 */
export class AssessmentScoringAuthoringAccess extends Context.Service<
  AssessmentScoringAuthoringAccess,
  {
    readonly currentCalculator: (
      tenantId: string,
      batchId: string,
      itemId: string,
    ) => Effect.Effect<
      {
        readonly revisionId: string
        readonly ref: string
        readonly frozen: FrozenCalculatorContract
      } | null,
      BatchNotFound | ItemNotFound
    >
  }
>()('@qualy/plugin-assessment/ScoringAuthoringAccess') {}

/** a question as its round has it now, and the program it is scored by */
export interface ScoringUse {
  readonly runtimeId: string
  readonly batch: {
    readonly id: string
    readonly name: string
    readonly status: 'draft' | 'active' | 'archived'
  }
  readonly item: { readonly id: string; readonly title: string }
}

/**
 * Where programs of one kind are at work, for the plugin that keeps them.
 *
 * Asked by the identity a plan froze (`RuntimeRef`), never by what somebody
 * typed into a question, and answered for the questions as they stand: one that
 * was withdrawn, or is scored by something else by now, is not among them.
 * Questions of a round the person asking may not open are not named to them and
 * only counted.
 */
export class AssessmentScoringUses extends Context.Service<
  AssessmentScoringUses,
  {
    readonly of: (
      tenantId: string,
      runtime: { readonly kind: string; readonly ids: readonly string[] },
      as: Principal,
    ) => Effect.Effect<{
      /** the newest round first, and its questions in the order it has them */
      readonly named: readonly ScoringUse[]
      /** by the program: how many more there are */
      readonly unnamed: ReadonlyMap<string, number>
    }>
  }
>()('@qualy/plugin-assessment/ScoringUses') {}

/** what a question proposed for a round may be placed on, and made of */
export interface ItemFrame {
  readonly batch: {
    readonly id: string
    readonly name: string
    readonly status: 'draft' | 'active' | 'archived'
  }
  readonly groups: readonly ScoreGroupView[]
  /** the round's questions as they stand, the withdrawn ones among them */
  readonly items: readonly ItemView[]
  readonly itemTypes: readonly string[]
  /** who a step of a route may ask, and at which kind of unit; nothing for a mere reader */
  readonly roles: readonly { readonly id: string; readonly name: string }[]
  readonly orgTypes: readonly { readonly id: string; readonly name: string }[]
  readonly manageable: boolean
}

/**
 * Questions and groups proposed by somebody other than the editor, put
 * through the same gate the editor's own saves go through.
 *
 * `rounds` are the batches somebody can see, by what they are called, for a
 * caller that was only told a name.
 *
 * `frame` says what a candidate may be placed on and made of: the batch's
 * score groups, its questions as they stand, the question kinds installed,
 * and the roles and kinds of unit a step of a route may name. `find` is one
 * question by itself. `check` is the save gauntlet without the write - the
 * same checks, in the same order, under the same batch lock - and answers
 * every reason at once. `create` and `update` are the saves themselves,
 * refused for every reason a save from the editor would be, and `addGroups`
 * puts groups beside the ones there are and touches none of those.
 *
 * Whoever proposes decides nothing about it: authority is asked of the
 * principal passed in, on every call, exactly as the editor's screen would
 * be asked. Publishing a question is not here, and neither is taking one
 * away: those are pressed where the question can be looked at.
 *
 * Every write joins a transaction its caller opened, as every write of this
 * plugin does, so a caller that records its own side of the act - which
 * candidate became which question - can commit both or neither.
 */
export class AssessmentItemCandidates extends Context.Service<
  AssessmentItemCandidates,
  {
    readonly rounds: (
      tenantId: string,
      filter: { readonly q?: string; readonly page: number; readonly limit: number },
      as: Principal,
    ) => Effect.Effect<{
      readonly items: readonly (ItemFrame['batch'] & Pick<ItemFrame, 'manageable'>)[]
      readonly total: number
      readonly page: number
      readonly pageSize: number
    }>
    readonly frame: (
      tenantId: string,
      batchId: string,
      as: Principal,
    ) => Effect.Effect<ItemFrame, BatchNotFound | AccessDenied>
    readonly find: (
      tenantId: string,
      itemId: string,
      as: Principal,
    ) => Effect.Effect<ItemView & { readonly manageable: boolean }, ItemNotFound | AccessDenied>
    readonly check: (
      tenantId: string,
      batchId: string,
      input: ItemCheckInput,
      as: Principal,
    ) => Effect.Effect<
      ItemCheckView,
      BatchNotFound | AccessDenied,
      ScoringRuntimeCatalog | ScoringAuthoringPolicyCatalog
    >
    /** the same candidate as a claim to it would be judged, as far as it says so yet */
    readonly describe: (
      tenantId: string,
      batchId: string,
      input: Omit<ItemCheckInput, 'scoreGroupId'> & {
        readonly title: string
        readonly scoreGroupId?: string | undefined
      },
      as: Principal,
    ) => Effect.Effect<
      QuestionAsked,
      BatchNotFound | AccessDenied,
      ScoringRuntimeCatalog | ScoringAuthoringPolicyCatalog
    >
    readonly create: (
      tenantId: string,
      batchId: string,
      input: CreateItemInput,
      as: Principal,
    ) => Effect.Effect<
      { readonly itemId: string; readonly revisionId: string | null; readonly item: ItemView },
      CreateItemError,
      QuestionWriting
    >
    /**
     * A change to a question nobody stands under yet. One that would move
     * what somebody already has comes back undone, with what it would move:
     * that is decided on the question's own page.
     */
    readonly update: (
      tenantId: string,
      itemId: string,
      input: UpdateItemInput,
      as: Principal,
    ) => Effect.Effect<ItemView, UpdateItemError, QuestionWriting>
    readonly addGroups: (
      tenantId: string,
      batchId: string,
      groups: readonly NewScoreGroup[],
      as: Principal,
    ) => Effect.Effect<
      {
        readonly groups: readonly ScoreGroupView[]
        /** the ids of the new ones, in the order they were given */
        readonly added: readonly string[]
      },
      BatchNotFound | BatchReadOnly | AccessDenied | ScoreGroupInvalid
    >
  }
>()('@qualy/plugin-assessment/ItemCandidates') {}

/**
 * A round as it stood at any moment since it began.
 *
 * For whoever has to say what a round came to then, and to be held to it. The
 * database notes down every change of a round as it is made, and what a
 * version or a determination says is never rewritten, so the same moment
 * answers the same whenever it is asked.
 *
 * `moment` turns a time into a place in those notes - the end of this very
 * second, when none is given - and `read` takes everything up to that place
 * and has every account added up by the arithmetic then in force. Facts only:
 * whoever asks has been through a gate of their own (`requireManage`), or is
 * one of the round's people (`participantOf`).
 */
export class AssessmentRoundHistory extends Context.Service<
  AssessmentRoundHistory,
  {
    readonly round: (tenantId: string, batchId: string) => Effect.Effect<RoundFrame, BatchNotFound>
    /**
     * Who somebody is in the round, on its roster or taken off it since; null
     * for anybody else, and for everybody while it is still being written.
     */
    readonly participantOf: (
      tenantId: string,
      batchId: string,
      userId: string,
    ) => Effect.Effect<string | null, BatchNotFound>
    /** everybody on the roster of a round, by who they are */
    readonly people: (tenantId: string, batchId: string) => Effect.Effect<readonly string[]>
    readonly moment: (
      tenantId: string,
      batchId: string,
      at: number | null,
    ) => Effect.Effect<RoundMoment, BatchNotFound | MomentRefused>
    readonly read: (
      tenantId: string,
      batchId: string,
      position: RoundMoment['position'],
    ) => Effect.Effect<RoundAsOf, ScoringUnavailable, ScoringRuntimeCatalog>
    /**
     * What versions of questions and claims say, by their ids. A version is
     * never changed once it is written, so naming it is as good as keeping it.
     */
    readonly versions: (
      tenantId: string,
      wanted: { readonly items: readonly string[]; readonly claims: readonly string[] },
    ) => Effect.Effect<{
      readonly items: ReadonlyMap<string, ItemVersion>
      readonly claims: ReadonlyMap<string, ClaimVersion>
    }>
    /** the claims of one person that are not what they were then */
    readonly claimsSince: (
      tenantId: string,
      batchId: string,
      participantId: string,
      position: RoundMoment['position'],
    ) => Effect.Effect<readonly ClaimChange[]>
    /** how many claims were being reviewed at each of these moments, given in order */
    readonly reviewing: (
      tenantId: string,
      batchId: string,
      moments: readonly number[],
    ) => Effect.Effect<readonly number[]>
    /** what the round had at a moment, without anybody's account being added up */
    readonly counts: (
      tenantId: string,
      batchId: string,
      position: RoundMoment['position'],
    ) => Effect.Effect<RoundCounts>
    /** how each of these claims was last concluded in a period, where it was; by its id */
    readonly conclusions: (
      tenantId: string,
      claims: readonly string[],
      period: { readonly after: number; readonly until: number },
    ) => Effect.Effect<ReadonlyMap<string, Conclusion>>
    /** how many conclusions somebody contested in a period */
    readonly contested: (
      tenantId: string,
      participantId: string,
      period: { readonly after: number; readonly until: number },
    ) => Effect.Effect<number>
  }
>()('@qualy/plugin-assessment/RoundHistory') {}

export class ScoringDefinitionCatalog extends Context.Service<
  ScoringDefinitionCatalog,
  {
    readonly calculators: ReadonlyMap<string, CalculatorDefinition>
    readonly aggregators: ReadonlyMap<string, AggregatorDriver>
  }
>()('@qualy/plugin-assessment/ScoringDefinitionCatalog') {}

/**
 * The bound calculators, addressed by ref. An unknown ref is a defect, not
 * an error: configurations were proven against the installed catalog when
 * saved, and the boot audit refuses to serve with a stored plan whose
 * driver is gone - a miss here means the assembly itself is broken.
 */
export class ScoringRuntimeCatalog extends Context.Service<
  ScoringRuntimeCatalog,
  {
    readonly compile: (
      ref: string,
      config: unknown,
      context: CalculatorCompileContext,
    ) => Effect.Effect<CompiledCalculator, CalculatorContractError>
    readonly verify: (
      ref: string,
      frozen: FrozenCalculatorContract,
      context: CalculatorHostContext,
    ) => Effect.Effect<void, CalculatorRuntimeError>
    readonly prepare: (
      ref: string,
      frozen: FrozenCalculatorContract,
      context: CalculatorHostContext,
    ) => Effect.Effect<PreparedCalculator, CalculatorRuntimeError>
  }
>()('@qualy/plugin-assessment/ScoringRuntimeCatalog') {}

const REF_FORMAT = /^[a-z0-9]+(?:-[a-z0-9]+)*@[1-9]\d*$/

export const ItemTypes = {
  /** declares that this plugin provides a kind of question */
  driver: (driver: ItemTypeDriver): PluginFeature => {
    if (!ITEM_TYPE_FORMAT.test(driver.id)) {
      // the same rule the item_type column enforces, refused at declaration -
      // a driver that assembles cleanly and dies on the first item created
      // would point everyone at the wrong file
      throw new Error(
        `item type id "${driver.id}" is not lowercase dot-or-dash words (like "evidence" or "appraisal.teacher")`,
      )
    }
    return Plugin.contribute(ItemTypeDeclarations, driver)
  },

  /**
   * The owner's interpretation: the catalog, refused rather than merged on a
   * duplicate id - which driver a stored item_type meant would otherwise be
   * decided by load order, and the rows cannot be asked.
   */
  provider: Plugin.provideExtension(ItemTypeDeclarations, {
    compile: (contributions) => {
      const drivers = new Map<string, ItemTypeDriver>()
      const owners = new Map<string, string>()
      for (const contribution of contributions) {
        const existing = owners.get(contribution.value.id)
        if (existing !== undefined) {
          throw new Error(
            `two plugins provide the item type "${contribution.value.id}": ${existing} and ${contribution.pluginId}`,
          )
        }
        owners.set(contribution.value.id, contribution.pluginId)
        drivers.set(contribution.value.id, contribution.value)
      }
      return Layer.succeed(ItemTypeCatalog, drivers)
    },
  }),
}

const refuseRefFormat = (ref: string) => {
  if (!REF_FORMAT.test(ref)) {
    // refused at declaration, where the plugin author is, rather than at
    // resolve where only the assembler is
    throw new Error(`scoring ref "${ref}" is not in name@version form (like "fixed@1")`)
  }
}

export const Scoring = {
  /**
   * One calculator, two contributions: its definition for the prepare
   * catalog and its registration for the runtime channel. The pair is
   * returned as a tuple the caller spreads explicitly -
   * `Plugin.define(..., ...Scoring.calculator(fixed1), ...)` - because
   * `Plugin.define` deliberately does not flatten nested feature arrays.
   */
  calculator: <R>(
    registration: CalculatorRegistration<R>,
  ): readonly [PluginFeature, PluginFeature] => {
    refuseRefFormat(registration.ref)
    const definition: CalculatorDefinition = {
      kind: 'calculator',
      ref: registration.ref,
      configSchema: registration.configSchema,
    }
    return [
      Plugin.contribute(ScoringDefinitions, definition),
      Plugin.contribute(ScoringRuntimes, registration),
    ] as const
  },

  /** declares an aggregator: a pure fold, whole in its definition */
  aggregator: (driver: AggregatorDriver): PluginFeature => {
    refuseRefFormat(driver.ref)
    return Plugin.contribute(ScoringDefinitions, driver)
  },

  /**
   * Declares who may point a question at one of this calculator's
   * configurations. Optional: a calculator that nobody owns needs none.
   */
  authoringPolicy: <R>(registration: ScoringAuthoringPolicyRegistration<R>): PluginFeature => {
    refuseRefFormat(registration.ref)
    return Plugin.contribute(ScoringAuthoringPolicies, registration)
  },

  definitionProvider: Plugin.provideExtension(ScoringDefinitions, {
    compile: (contributions) => {
      const calculators = new Map<string, CalculatorDefinition>()
      const aggregators = new Map<string, AggregatorDriver>()
      const owners = new Map<string, string>()
      for (const contribution of contributions) {
        const definition = contribution.value
        const key = `${definition.kind}:${definition.ref}`
        const existing = owners.get(key)
        if (existing !== undefined) {
          throw new Error(
            `two plugins provide the ${definition.kind} "${definition.ref}": ${existing} and ${contribution.pluginId}`,
          )
        }
        owners.set(key, contribution.pluginId)
        if (definition.kind === 'calculator') calculators.set(definition.ref, definition)
        else aggregators.set(definition.ref, definition)
      }
      return Layer.succeed(ScoringDefinitionCatalog, { calculators, aggregators })
    },
  }),
}
