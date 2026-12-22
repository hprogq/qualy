import { createHash, randomUUID } from 'node:crypto'
import { Clock, Context, Duration, Effect, Layer, Queue, Schedule, Schema } from 'effect'
import { QueryFailed, transaction, withDatabase, type Orm } from '@qualy/plugin-database/server'
import { translateConstraints } from '@qualy/plugin-database/server/constraints'
import { Llm, type GenerateObjectResult } from '@qualy/plugin-llm/server'
import {
  AssessmentConfigurationAccess,
  AssessmentItemCandidates,
  type CreateItemInput,
  type ItemView,
  type ScoringAuthoringPolicyCatalog,
  type ScoringRuntimeCatalog,
} from '@qualy/plugin-assessment/plugin'
import type {
  BatchNotFound,
  BatchReadOnly,
  ItemConfigInvalid,
} from '@qualy/plugin-assessment/errors'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { Audit } from '@qualy/audit-contract/effect'
import { encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { cursorUnusable, pageSize, type BadRequest } from '@qualy/api-kit/schema'
import { CandidateAdopted } from '../actions.ts'
import {
  AssistCandidateAlreadyAdopted,
  AssistCandidateChanged,
  AssistCandidateNotAdoptable,
  AssistCandidateNotFound,
  AssistIdempotencyKeyReused,
  AssistInputInvalid,
  AssistRunNotFound,
  AssistUnavailable,
} from '../errors.ts'
import {
  ConfirmedItemSummary,
  ConfirmedRevisionPayload,
  ItemProposal,
  ModelItemProposals,
  PROMPT_VERSION,
  PolicyDecision,
  editorBlockersOf,
  groupFor,
  policyQuestionsOf,
  promptFor,
  validatePolicyDecisions,
  type Blocker,
  type Frame,
  type PolicyQuestion,
} from '../proposal.ts'
import { FORMULA_CANDIDATE, ITEM_PROPOSAL } from '../purposes.ts'
import { FormulaAssistService, makeFormulaAssist } from './formula-service.ts'
import {
  abandonExhausted,
  expireUnmarked,
  retireRuns,
  addStep,
  adoptionByItem,
  adoptionByKey,
  candidateRevisionsOf,
  candidatesOf,
  claimRun,
  finishRun,
  inputOf,
  insertAdoption,
  insertCandidate,
  insertInput,
  insertRevision,
  insertRun,
  liveGenerations,
  lockCandidate,
  purgeExpired,
  runOf,
  runsOf,
  shortenGeneration,
  stepsOf,
  type CandidateRow,
  type RunRow,
} from './db.ts'

// Questions proposed from a piece of the rules, from request to adoption.
//
// A request writes a run and the copy of what was sent, and returns at once.
// A worker takes the run under a lease, asks the model outside any
// transaction, and writes what came back only if it still holds the lease
// and the run was not given up meanwhile. What the model proposed is a
// candidate; a person may revise it, and adopts a revision through the item
// editor's own gate, in one transaction with the record of which revision
// became which question, so asking twice finds the first answer.
//
// Nothing here survives the institution turning models off: everything a
// run produced under one switch generation is hidden the moment that
// generation ends, deleted thirty days later at the latest, and never shown
// again under the next one.

/** how long a run stays out of everybody else's hands */
export const LEASE_MS = 5 * 60_000
/** how many times a run may be taken before it is given up */
export const MAX_ATTEMPTS = 3
/** what a draft nobody adopted is kept for after its run ends */
export const RETENTION_DAYS = 30
/** the most one run may spend, in millionths of a yuan */
export const RUN_BUDGET_MICROS = 2_000_000n
const DAY = 86_400_000

export const TEXT_MOST = 20_000
/** an image travels base64 in a request body capped at 2 MiB */
export const IMAGE_BYTES_MOST = 1024 * 1024
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg'])

export type Availability =
  | { readonly state: 'ready'; readonly images: boolean }
  | { readonly state: 'tenant-disabled' | 'needs-confirmation' | 'unconfigured' }

export type Level =
  /** decoded, and something keeps it from becoming a question */
  | 'blocked'
  /** the editor's gate refused it */
  | 'check-failed'
  /** adoptable, with something a person should read first */
  | 'needs-review'
  | 'adoptable'
  | 'adopted'

export type AdoptionItemState = 'openable' | 'deleted' | 'unavailable'

export interface CandidateView {
  readonly id: string
  readonly revision: number
  readonly author: 'model' | 'person'
  readonly proposal: ItemProposal
  readonly scoreGroupId: string | null
  readonly policyItemId: string | null
  readonly level: Level
  readonly blockers: readonly Blocker[]
  readonly policyQuestions: readonly PolicyQuestion[]
  readonly issues: readonly { readonly path: string; readonly reason: string }[]
  readonly adoption: {
    readonly itemId: string
    readonly itemRevisionId: string | null
    readonly baseRevision: number | null
    readonly revision: number
    readonly adoptedAt: string
    readonly itemState: AdoptionItemState
    readonly confirmed: ConfirmedItemSummary | null
  } | null
}

export interface CreatedMeta {
  readonly title: string
  readonly scoreGroupId: string
  readonly maxEntries: number | null
  readonly itemType: string
}

export interface ItemProvenanceView {
  readonly runId: string
  readonly candidateId: string
  readonly baseRevision: number | null
  readonly adoptedRevision: number
  readonly itemRevisionId: string | null
  readonly adoptedAt: string
  readonly createdMeta: CreatedMeta | null
  readonly modelProposal: ItemProposal
  readonly confirmed: ConfirmedItemSummary | null
  readonly policyDecisions: readonly PolicyDecision[]
}

export interface AdoptItemResult {
  readonly itemId: string
  readonly itemRevisionId: string | null
  readonly itemState: AdoptionItemState
  readonly item: ItemView | null
}

export interface RunView {
  readonly id: string
  readonly status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  readonly createdAt: string
  readonly finishedAt: string | null
  readonly errorCode: string | null
  readonly steps: readonly { readonly code: string; readonly at: string }[]
}

/** what a candidate may be placed on: the batch's groups, and the questions whose review route it may take */
export interface Options {
  readonly groups: readonly { readonly id: string; readonly name: string }[]
  readonly policySources: readonly { readonly id: string; readonly title: string }[]
}

const optionsOf = (frame: Frame | null): Options => ({
  groups: frame?.groups ?? [],
  policySources: (frame?.items ?? [])
    .filter((item) => item.status !== 'voided' && item.currentRevision !== null)
    .map((item) => ({ id: item.id, title: item.title })),
})

export interface Overview {
  readonly availability: Availability
  readonly items: readonly RunView[]
  readonly nextCursor: string | null
}

export type ProposalInput =
  | { readonly text: string }
  | { readonly image: { readonly mediaType: string; readonly data: string } }

type Catalogs = ScoringRuntimeCatalog | ScoringAuthoringPolicyCatalog

export class ItemProposalService extends Context.Service<
  ItemProposalService,
  {
    readonly overview: (
      as: Principal,
      batchId: string,
      page: { readonly cursor?: string | undefined; readonly limit?: string | undefined },
    ) => Effect.Effect<Overview, BatchNotFound | AccessDenied | BadRequest>
    readonly start: (
      as: Principal,
      batchId: string,
      input: ProposalInput,
    ) => Effect.Effect<
      RunView,
      BatchNotFound | AccessDenied | AssistUnavailable | AssistInputInvalid
    >
    readonly run: (
      as: Principal,
      runId: string,
    ) => Effect.Effect<
      {
        readonly run: RunView
        readonly candidates: readonly CandidateView[]
        readonly options: Options
      },
      AssistRunNotFound | BatchNotFound | AccessDenied,
      Catalogs
    >
    readonly revise: (
      as: Principal,
      candidateId: string,
      input: {
        readonly expectedRevision: number
        readonly proposal: ItemProposal
        readonly scoreGroupId: string | null
        readonly policyItemId: string | null
      },
    ) => Effect.Effect<
      CandidateView,
      AssistCandidateNotFound | AssistCandidateChanged | BatchNotFound | AccessDenied,
      Catalogs
    >
    readonly candidate: (
      as: Principal,
      candidateId: string,
    ) => Effect.Effect<
      {
        readonly run: RunView
        readonly candidate: CandidateView
        readonly options: Options
      },
      AssistCandidateNotFound | BatchNotFound | AccessDenied,
      Catalogs
    >
    readonly provenance: (
      as: Principal,
      batchId: string,
      itemId: string,
    ) => Effect.Effect<
      { readonly provenance: ItemProvenanceView | null },
      BatchNotFound | AccessDenied
    >
    readonly adopt: (
      as: Principal,
      candidateId: string,
      input: {
        readonly revision: number
        readonly idempotencyKey: string
        readonly item?: CreateItemInput | undefined
        readonly policyDecisions?: readonly PolicyDecision[] | undefined
      },
    ) => Effect.Effect<
      AdoptItemResult,
      | AssistCandidateNotFound
      | AssistCandidateChanged
      | AssistCandidateNotAdoptable
      | AssistCandidateAlreadyAdopted
      | AssistIdempotencyKeyReused
      | AssistUnavailable
      | BatchNotFound
      | BatchReadOnly
      | ItemConfigInvalid
      | AccessDenied,
      Catalogs
    >
  }
>()('@qualy/plugin-assessment-assist/ItemProposalService') {}

const iso = (at: Date) => at.toISOString()

const runView = (row: RunRow, steps: readonly { code: string; at: unknown }[]): RunView => ({
  id: row.id,
  status: row.status as RunView['status'],
  createdAt: iso(row.createdAt),
  finishedAt: row.finishedAt === null ? null : iso(row.finishedAt),
  errorCode: row.errorCode,
  steps: steps.map((step) => ({ code: step.code, at: iso(new Date(step.at as Date)) })),
})

const decodeProposal = Schema.decodeUnknownSync(ItemProposal)
const decodeConfirmedSummary = Schema.decodeUnknownOption(ConfirmedItemSummary)
const decodeConfirmedRevision = Schema.decodeUnknownOption(ConfirmedRevisionPayload)
const decodePolicyDecisions = Schema.decodeUnknownOption(Schema.Array(PolicyDecision))

const extractConfirmedSummary = (
  revisionPayload: unknown,
  createdMeta: Record<string, unknown> | null,
): ConfirmedItemSummary | null => {
  const fromRev = decodeConfirmedRevision(revisionPayload)
  if (fromRev._tag === 'Some') return fromRev.value.confirmed
  if (createdMeta !== null && 'confirmed' in createdMeta) {
    const fromMeta = decodeConfirmedSummary(createdMeta.confirmed)
    if (fromMeta._tag === 'Some') return fromMeta.value
  }
  return null
}

const extractPolicyDecisions = (
  revisionPayload: unknown,
  createdMeta: Record<string, unknown> | null,
): readonly PolicyDecision[] => {
  const fromRev = decodeConfirmedRevision(revisionPayload)
  if (fromRev._tag === 'Some' && fromRev.value.policyDecisions !== undefined) {
    return fromRev.value.policyDecisions
  }
  if (createdMeta !== null && 'policyDecisions' in createdMeta) {
    const fromMeta = decodePolicyDecisions(createdMeta.policyDecisions)
    if (fromMeta._tag === 'Some') return fromMeta.value
  }
  return []
}

const canonicalJson = (value: unknown): string =>
  JSON.stringify(value, (_key, held: unknown) =>
    held !== null && typeof held === 'object' && !Array.isArray(held)
      ? Object.fromEntries(
          Object.entries(held as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : held,
  )

const submissionDigestOf = (
  baseRevision: number,
  item: CreateItemInput,
  policyDecisions: readonly PolicyDecision[],
): string =>
  createHash('sha256')
    .update(
      canonicalJson({
        baseRevision,
        itemType: item.itemType,
        title: item.title.trim(),
        scoreGroupId: item.scoreGroupId,
        maxEntries: item.maxEntries ?? null,
        sortOrder: item.sortOrder ?? null,
        config: item.config,
        policyDecisions: [...policyDecisions].sort((a, b) =>
          a.questionId < b.questionId ? -1 : a.questionId > b.questionId ? 1 : 0,
        ),
      }),
    )
    .digest('hex')

/**
 * Projects the real newly created item revision (and creation metadata) into a
 * lossless human-confirmed summary. Never falls back to model v1 values.
 */
const confirmedSummaryFromCreated = (
  created: ItemView,
  input: CreateItemInput,
): ConfirmedItemSummary => {
  const rev = created.currentRevision
  const entryChannels = (rev?.entryChannels ?? input.config.entryChannels).filter(
    (ch): ch is 'participant' | 'administrative' => ch === 'participant' || ch === 'administrative',
  )
  const rawFields = (
    (rev?.formConfig ?? input.config.formConfig) as { fields?: unknown } | null | undefined
  )?.fields
  const fields = Array.isArray(rawFields)
    ? rawFields.flatMap((raw) => {
        if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return []
        const rec = raw as Record<string, unknown>
        if (typeof rec.key !== 'string' || typeof rec.type !== 'string') return []
        return [
          {
            key: rec.key,
            type: rec.type,
            label: typeof rec.label === 'string' ? rec.label : rec.key,
            required: rec.required === true,
          },
        ]
      })
    : []
  const scoringConfig = (rev?.scoringConfig ?? input.config.scoringConfig) as
    | {
        calculator?: { ref?: unknown; config?: { value?: unknown } }
        aggregator?: { ref?: unknown; config?: { n?: unknown } }
      }
    | null
    | undefined
  const calcRef =
    typeof scoringConfig?.calculator?.ref === 'string' ? scoringConfig.calculator.ref : 'unknown'
  const scoring: ConfirmedItemSummary['scoring'] =
    calcRef === 'fixed@1' && typeof scoringConfig?.calculator?.config?.value === 'string'
      ? { kind: 'fixed', value: scoringConfig.calculator.config.value }
      : { kind: 'other', calculatorRef: calcRef }
  const aggRef =
    typeof scoringConfig?.aggregator?.ref === 'string' ? scoringConfig.aggregator.ref : 'unknown'
  const aggregation: ConfirmedItemSummary['aggregation'] =
    aggRef === 'sum@1'
      ? { kind: 'sum' }
      : aggRef === 'max@1'
        ? { kind: 'max' }
        : aggRef === 'top-n-sum@1' && typeof scoringConfig?.aggregator?.config?.n === 'number'
          ? { kind: 'top-n-sum', n: scoringConfig.aggregator.config.n }
          : { kind: 'other', aggregatorRef: aggRef }
  const rawPolicy = (rev?.reviewPolicy ?? input.config.reviewPolicy) as
    | {
        mode?: unknown
        normal?: { stages?: unknown[] }
        escalation?: { stages?: unknown[] }
        stages?: unknown[]
      }
    | null
    | undefined
  const reviewMode: 'review' | 'none' = rawPolicy?.mode === 'none' ? 'none' : 'review'
  const reviewStageCount =
    reviewMode === 'none'
      ? 0
      : Array.isArray(rawPolicy?.normal?.stages)
        ? rawPolicy.normal.stages.length
        : Array.isArray(rawPolicy?.stages)
          ? rawPolicy.stages.length
          : 0
  const escalationStageCount =
    reviewMode === 'none'
      ? 0
      : Array.isArray(rawPolicy?.escalation?.stages)
        ? rawPolicy.escalation.stages.length
        : 0
  const displayDesc = (
    (rev?.displayConfig ?? input.config.displayConfig) as { description?: unknown } | undefined
  )?.description
  const description =
    typeof displayDesc === 'string' && displayDesc.trim().length > 0 ? displayDesc.trim() : null
  return {
    version: 1,
    title: created.title,
    description,
    scoreGroupId: created.scoreGroupId,
    itemType: created.itemType,
    entryChannels,
    maxEntries: created.maxEntries,
    fields,
    scoring,
    aggregation,
    reviewStageCount,
    escalationStageCount,
    reviewMode,
  }
}

const parseCreatedMeta = (raw: Record<string, unknown> | null): CreatedMeta | null => {
  if (raw === null) return null
  if (
    typeof raw.title !== 'string' ||
    typeof raw.scoreGroupId !== 'string' ||
    typeof raw.itemType !== 'string'
  ) {
    return null
  }
  const maxEntries =
    raw.maxEntries === null || raw.maxEntries === undefined
      ? null
      : typeof raw.maxEntries === 'number'
        ? raw.maxEntries
        : null
  return {
    title: raw.title,
    scoreGroupId: raw.scoreGroupId,
    maxEntries,
    itemType: raw.itemType,
  }
}

const PAGE_QUERY = 'assist-item-proposal-runs'

/** the run reference the gateway's run budget is kept under */
export const runRefOf = (runId: string) => `assist-run:${runId}`

/** a principal for work done on somebody's behalf after their request returned */
const onBehalfOf = (run: RunRow): Principal => ({
  tenantId: run.tenantId,
  userId: run.createdByUserId,
  sessionId: 'assist-worker',
})

export const make = Effect.gen(function* () {
  const withDb = yield* withDatabase
  const llm = yield* Llm
  const access = yield* AssessmentConfigurationAccess
  const items = yield* AssessmentItemCandidates
  const audit = yield* Audit
  const wake = yield* Queue.unbounded<void>()
  const formula = yield* makeFormulaAssist(wake)

  // a database that cannot answer is not a refusal anybody decided
  const usable = <A, E, R>(effect: Effect.Effect<A, E | QueryFailed, R | Orm>) =>
    Effect.catchIf(
      withDb(effect),
      (error): error is QueryFailed => error instanceof QueryFailed,
      Effect.die,
    )

  const availabilityOf = (tenantId: string) =>
    withDb(llm.availability({ tenantId, purpose: ITEM_PROPOSAL, dataClass: 'tenant_content' }))

  /** whether what a run produced may be shown now: models on, under the run's own generation */
  const visible = (tenantId: string, run: RunRow) =>
    Effect.map(
      availabilityOf(tenantId),
      (now) => now.state === 'ready' && now.generation === run.llmGeneration,
    )

  const frameOf = (tenantId: string, batchId: string, as: Principal) =>
    Effect.map(items.frame(tenantId, batchId, as), (frame): Frame => ({
      groups: frame.groups.map((group) => ({ id: group.id, name: group.name })),
      items: frame.items.map((item) => ({
        id: item.id,
        title: item.title,
        status: item.status,
        currentRevision:
          item.currentRevision === null
            ? null
            : {
                entryChannels: item.currentRevision.entryChannels,
                reviewPolicy: item.currentRevision.reviewPolicy,
              },
      })),
    }))

  /** what one candidate is, judged for unified editor handoff on behalf of `as` */
  const judge = (_as: Principal, frame: Frame, row: CandidateRow): Effect.Effect<CandidateView> =>
    Effect.sync(() => {
      const confirmed =
        row.adoptedItemId === null
          ? null
          : extractConfirmedSummary(row.proposal, row.adoptedCreatedMeta)
      const isConfirmedEnvelope = decodeConfirmedRevision(row.proposal)._tag === 'Some'
      const proposal = decodeProposal(
        isConfirmedEnvelope && row.baseProposal !== null ? row.baseProposal : row.proposal,
      )
      const policyQuestions = policyQuestionsOf(proposal)
      const base = {
        id: row.id,
        revision: row.revision,
        author: row.author as CandidateView['author'],
        proposal,
        scoreGroupId: row.scoreGroupId,
        policyItemId: row.policyItemId,
        policyQuestions,
        adoption:
          row.adoptedItemId === null
            ? null
            : {
                itemId: row.adoptedItemId,
                itemRevisionId: row.adoptedItemRevisionId,
                baseRevision: row.adoptedBaseRevision,
                revision: row.adoptedRevision!,
                adoptedAt: iso(row.adoptedAt!),
                itemState: frame.items.some((one) => one.id === row.adoptedItemId)
                  ? ('openable' as const)
                  : ('deleted' as const),
                confirmed,
              },
      }
      if (row.adoptedItemId !== null) {
        return { ...base, level: 'adopted' as const, blockers: [], issues: [] }
      }
      const blockers = editorBlockersOf(proposal)
      if (blockers.length > 0) {
        return { ...base, level: 'blocked' as const, blockers, issues: [] }
      }
      return {
        ...base,
        level: proposal.unresolved.length > 0 ? ('needs-review' as const) : ('adoptable' as const),
        blockers: [],
        issues: [],
      }
    })

  // --- requests ---

  const overview: ItemProposalService['Service']['overview'] = (as, batchId, page) =>
    Effect.gen(function* () {
      yield* access.requireManage(as.tenantId, batchId, as)
      const now = yield* availabilityOf(as.tenantId)
      if (now.state !== 'ready') {
        return { availability: { state: now.state }, items: [], nextCursor: null }
      }
      const size = pageSize(page.limit, 20)
      const after = readQueryCursor(page.cursor, PAGE_QUERY, ['timestamp', 'uuid'])
      if (after === null) return yield* cursorUnusable()
      const rows = yield* usable(
        runsOf({
          tenantId: as.tenantId,
          scope: { batchId },
          generation: now.generation,
          after: after as readonly [string, string] | undefined,
          limit: size,
        }),
      )
      const kept = rows.slice(0, size)
      const steps = yield* usable(stepsOf(kept.map((row) => row.id)))
      const views = kept.map((row) =>
        runView(
          row,
          steps.filter((step) => step.runId === row.id),
        ),
      )
      const last = views.at(-1)
      return {
        availability: { state: 'ready', images: now.images },
        items: views,
        nextCursor:
          rows.length > size && last !== undefined
            ? encodeQueryCursor(PAGE_QUERY, [last.createdAt, last.id])
            : null,
      }
    })

  const start: ItemProposalService['Service']['start'] = (as, batchId, input) =>
    Effect.gen(function* () {
      yield* access.requireManage(as.tenantId, batchId, as)
      const now = yield* availabilityOf(as.tenantId)
      if (now.state !== 'ready') return yield* new AssistUnavailable({ state: now.state })
      let copy: {
        kind: 'text' | 'image'
        text: string | null
        mediaType: string | null
        bytes: Uint8Array | null
      }
      if ('text' in input) {
        const text = input.text.trim()
        if (text === '') return yield* new AssistInputInvalid({ reason: 'empty' })
        if (text.length > TEXT_MOST) return yield* new AssistInputInvalid({ reason: 'too-long' })
        copy = { kind: 'text', text, mediaType: null, bytes: null }
      } else {
        if (!now.images) return yield* new AssistInputInvalid({ reason: 'images-unsupported' })
        if (!IMAGE_TYPES.has(input.image.mediaType)) {
          return yield* new AssistInputInvalid({ reason: 'image-type' })
        }
        const bytes = Uint8Array.from(Buffer.from(input.image.data, 'base64'))
        if (bytes.byteLength === 0 || bytes.byteLength > IMAGE_BYTES_MOST) {
          return yield* new AssistInputInvalid({ reason: 'image-size' })
        }
        copy = { kind: 'image', text: null, mediaType: input.image.mediaType, bytes }
      }
      const at = new Date(yield* Clock.currentTimeMillis)
      const run = yield* usable(
        transaction(
          Effect.gen(function* () {
            const row = yield* insertRun({
              tenantId: as.tenantId,
              scope: { batchId },
              purpose: ITEM_PROPOSAL,
              promptVersion: PROMPT_VERSION,
              llmGeneration: now.generation,
              createdByUserId: as.userId,
              at,
            })
            const sent = copy.text ?? copy.bytes!
            yield* insertInput({
              runId: row.id,
              tenantId: as.tenantId,
              ...copy,
              digest: createHash('sha256').update(sent).digest('hex'),
              size: typeof sent === 'string' ? sent.length : sent.byteLength,
            })
            yield* addStep({ tenantId: as.tenantId, runId: row.id, code: 'queued', at })
            return row
          }),
        ),
      )
      yield* Queue.offer(wake, undefined)
      return runView(run, [{ code: 'queued', at }])
    })

  const runDetail: ItemProposalService['Service']['run'] = (as, runId) =>
    Effect.gen(function* () {
      const row = yield* usable(runOf(as.tenantId, runId))
      // a run of another purpose is not a question-drafting run at all
      const batchId = row?.purpose === ITEM_PROPOSAL ? row.batchId : null
      if (row === undefined || batchId === null) return yield* new AssistRunNotFound()
      yield* access.requireManage(as.tenantId, batchId, as)
      // hidden is gone, as far as anybody reading is concerned
      if (!(yield* visible(as.tenantId, row))) return yield* new AssistRunNotFound()
      const steps = yield* usable(stepsOf([row.id]))
      const rows = yield* usable(candidatesOf(as.tenantId, { runId }))
      const frame = rows.length === 0 ? null : yield* frameOf(as.tenantId, batchId, as)
      const candidates =
        frame === null ? [] : yield* Effect.forEach(rows, (one) => judge(as, frame, one))
      return { run: runView(row, steps), candidates, options: optionsOf(frame) }
    })

  /** the candidate, visible to `as` and in a batch they manage */
  const candidateFor = (as: Principal, candidateId: string, lock = false) =>
    Effect.gen(function* () {
      if (lock && !(yield* lockCandidate(as.tenantId, candidateId))) {
        return yield* new AssistCandidateNotFound()
      }
      const [row] = yield* candidatesOf(as.tenantId, { candidateId })
      if (row === undefined) return yield* new AssistCandidateNotFound()
      const run = yield* runOf(as.tenantId, row.runId)
      if (run === undefined || !(yield* visible(as.tenantId, run))) {
        return yield* new AssistCandidateNotFound()
      }
      yield* access.requireManage(as.tenantId, row.batchId, as)
      return { row, run }
    })

  const revise: ItemProposalService['Service']['revise'] = (as, candidateId, input) =>
    Effect.gen(function* () {
      const at = new Date(yield* Clock.currentTimeMillis)
      const row = yield* usable(
        transaction(
          Effect.gen(function* () {
            const { row } = yield* candidateFor(as, candidateId, true)
            if (row.adoptedItemId !== null || row.revision !== input.expectedRevision) {
              return yield* new AssistCandidateChanged({ revision: row.revision })
            }
            yield* insertRevision({
              tenantId: as.tenantId,
              candidateId,
              revision: row.revision + 1,
              proposal: Schema.encodeSync(ItemProposal)(input.proposal),
              scoreGroupId: input.scoreGroupId,
              policyItemId: input.policyItemId,
              author: 'person',
              createdByUserId: as.userId,
              at,
            })
            const [next] = yield* candidatesOf(as.tenantId, { candidateId })
            return next!
          }),
        ),
      )
      const frame = yield* frameOf(as.tenantId, row.batchId, as)
      return yield* judge(as, frame, row)
    })

  const candidateDetail: ItemProposalService['Service']['candidate'] = (as, candidateId) =>
    Effect.gen(function* () {
      const { row, run } = yield* usable(candidateFor(as, candidateId))
      const steps = yield* usable(stepsOf([run.id]))
      const frame = yield* frameOf(as.tenantId, row.batchId, as)
      const judged = yield* judge(as, frame, row)
      return {
        run: runView(run, steps),
        candidate: judged,
        options: optionsOf(frame),
      }
    })

  const itemProvenance: ItemProposalService['Service']['provenance'] = (as, batchId, itemId) =>
    Effect.gen(function* () {
      yield* access.requireManage(as.tenantId, batchId, as)
      const found = yield* usable(adoptionByItem(as.tenantId, itemId))
      if (found === undefined || String(found.batchId) !== batchId) return { provenance: null }
      const run = yield* usable(runOf(as.tenantId, String(found.runId)))
      if (run === undefined || !(yield* visible(as.tenantId, run))) {
        return { provenance: null }
      }
      const revisions = yield* usable(candidateRevisionsOf(as.tenantId, String(found.candidateId)))
      const modelRow = revisions.find((r) => Number(r.revision) === 1) ?? revisions[0]
      const confirmedRow =
        revisions.find((r) => Number(r.revision) === Number(found.adoptedRevision)) ??
        revisions.at(-1)
      if (modelRow === undefined) {
        return { provenance: null }
      }
      const createdMetaRaw = found.createdMeta ?? null
      const confirmed = extractConfirmedSummary(confirmedRow?.proposal ?? null, createdMetaRaw)
      const policyDecisions = extractPolicyDecisions(confirmedRow?.proposal ?? null, createdMetaRaw)
      return {
        provenance: {
          runId: String(found.runId),
          candidateId: String(found.candidateId),
          baseRevision: found.baseRevision == null ? null : Number(found.baseRevision),
          adoptedRevision: Number(found.adoptedRevision),
          itemRevisionId: found.itemRevisionId ?? null,
          adoptedAt: iso(new Date(found.adoptedAt)),
          createdMeta: parseCreatedMeta(createdMetaRaw),
          modelProposal: decodeProposal(modelRow.proposal),
          confirmed,
          policyDecisions,
        },
      }
    })

  const adopt: ItemProposalService['Service']['adopt'] = (as, candidateId, input) =>
    Effect.gen(function* () {
      const at = new Date(yield* Clock.currentTimeMillis)
      return yield* usable(
        transaction(
          Effect.gen(function* () {
            const now = yield* availabilityOf(as.tenantId)
            if (now.state !== 'ready') return yield* new AssistUnavailable({ state: now.state })
            const { row } = yield* candidateFor(as, candidateId, true)
            // foreign key bound to another candidate always conflicts, even if this candidate was adopted
            const reused = yield* adoptionByKey(as.tenantId, input.idempotencyKey)
            if (reused !== undefined && String(reused.candidateId) !== String(row.id)) {
              return yield* new AssistIdempotencyKeyReused()
            }
            const policyDecisions = input.policyDecisions ?? []
            const incomingDigest =
              input.item === undefined
                ? null
                : submissionDigestOf(input.revision, input.item, policyDecisions)

            // Already adopted: distinguish equivalent retries from conflicting submissions
            if (row.adoptedItemId !== null) {
              const rawFrame = yield* items.frame(as.tenantId, row.batchId, as)
              const existingItem =
                rawFrame.items.find((one) => one.id === row.adoptedItemId) ?? null
              const itemState: AdoptionItemState = existingItem !== null ? 'openable' : 'deleted'

              const isLegacyReplay =
                input.item === undefined &&
                (row.adoptedSubmissionDigest === null ||
                  (reused !== undefined && String(reused.candidateId) === String(row.id)))
              const isEquivalentEditorRetry =
                input.item !== undefined &&
                row.adoptedSubmissionDigest !== null &&
                incomingDigest === row.adoptedSubmissionDigest

              if (isLegacyReplay || isEquivalentEditorRetry) {
                return {
                  itemId: row.adoptedItemId,
                  itemRevisionId: row.adoptedItemRevisionId,
                  itemState,
                  item: existingItem,
                }
              }
              return yield* new AssistCandidateAlreadyAdopted({
                itemId: row.adoptedItemId,
                itemState,
                adoptedRevision: row.adoptedRevision!,
              })
            }

            if (row.revision !== input.revision) {
              return yield* new AssistCandidateChanged({ revision: row.revision })
            }
            // Unadopted candidates must be adopted with an explicit final item configuration from the item editor.
            if (input.item === undefined) {
              return yield* new AssistCandidateNotAdoptable({ blockers: ['editor-required'] })
            }
            const baseProposal = decodeProposal(row.proposal)
            const blockers = editorBlockersOf(baseProposal)
            if (blockers.length > 0) {
              return yield* new AssistCandidateNotAdoptable({ blockers: [...blockers] })
            }
            const policyCheck = validatePolicyDecisions(baseProposal, input.item, policyDecisions)
            if (!policyCheck.ok) {
              return yield* new AssistCandidateNotAdoptable({ blockers: ['unresolved-blocking'] })
            }

            const created = yield* items.create(as.tenantId, row.batchId, input.item, as)
            const confirmed = confirmedSummaryFromCreated(created.item, input.item)
            const finalRevision = row.revision + 1
            const encodedDecisions = Schema.encodeSync(Schema.Array(PolicyDecision))(
              policyDecisions,
            )
            yield* insertRevision({
              tenantId: as.tenantId,
              candidateId: row.id,
              revision: finalRevision,
              proposal: Schema.encodeSync(ConfirmedRevisionPayload)({
                _format: 'confirmed-v1',
                confirmed,
                policyDecisions: encodedDecisions,
              }),
              scoreGroupId: created.item.scoreGroupId,
              policyItemId: null,
              author: 'person',
              createdByUserId: as.userId,
              at,
            })

            const createdMeta = {
              title: created.item.title,
              scoreGroupId: created.item.scoreGroupId,
              maxEntries: created.item.maxEntries,
              itemType: created.item.itemType,
              confirmed: Schema.encodeSync(ConfirmedItemSummary)(confirmed),
              policyDecisions: encodedDecisions,
            }
            yield* insertAdoption({
              tenantId: as.tenantId,
              candidateId: row.id,
              revision: finalRevision,
              baseRevision: row.revision,
              idempotencyKey: input.idempotencyKey,
              itemId: created.itemId,
              itemRevisionId: created.revisionId,
              submissionDigest: incomingDigest,
              createdMeta,
              adoptedByUserId: as.userId,
              at,
            }).pipe(
              translateConstraints({
                uq_assist_adoptions_key: () => new AssistIdempotencyKeyReused(),
              }),
            )
            yield* audit.record(CandidateAdopted, {
              tenantId: as.tenantId,
              actor: { kind: 'user', userId: as.userId },
              target: { id: row.id },
              details: {
                itemId: created.itemId,
                itemRevisionId: created.revisionId,
                revision: finalRevision,
                baseRevision: row.revision,
                runId: row.runId,
              },
            })
            return {
              itemId: created.itemId,
              itemRevisionId: created.revisionId,
              itemState: 'openable' as const,
              item: created.item,
            }
          }),
        ),
      )
    })

  // --- the worker ---

  const owner = `assist-${randomUUID()}`

  /** one claimed run, from its input to its candidates or the reason it has none */
  const process = (run: RunRow) =>
    Effect.gen(function* () {
      const batchId = run.batchId
      // claimed for this purpose, and the schema ties the purpose to a batch
      if (batchId === null) return yield* Effect.die(new Error(`run ${run.id} has no batch`))
      const step = (code: string) =>
        Effect.flatMap(Clock.currentTimeMillis, (now) =>
          usable(addStep({ tenantId: run.tenantId, runId: run.id, code, at: new Date(now) })),
        )
      const finish = (status: 'succeeded' | 'failed' | 'cancelled', errorCode: string | null) =>
        Effect.flatMap(Clock.currentTimeMillis, (now) =>
          usable(
            finishRun({
              runId: run.id,
              leaseGeneration: run.leaseGeneration,
              now: new Date(now),
              status,
              errorCode,
              expiresAt: new Date(now + RETENTION_DAYS * DAY),
            }),
          ),
        )
      yield* step('reading')
      const input = yield* usable(inputOf(run.id))
      // the requester's authority, asked again before anything is sent
      const as = onBehalfOf(run)
      const frame = yield* frameOf(run.tenantId, batchId, as).pipe(Effect.result)
      if (input === undefined || frame._tag === 'Failure') {
        yield* finish('cancelled', input === undefined ? 'input-missing' : 'access-lost')
        return
      }
      const prompt = (repair?: string) =>
        promptFor(
          {
            text: input.text ?? null,
            image:
              input.bytes == null
                ? null
                : { mediaType: input.mediaType!, data: new Uint8Array(input.bytes as Buffer) },
            groupNames: frame.success.groups.map((group) => group.name),
          },
          repair,
        )
      const ask = (repair?: string) =>
        llm.generateForPurpose({
          tenantId: run.tenantId,
          purpose: ITEM_PROPOSAL,
          dataClass: 'tenant_content',
          generation: run.llmGeneration,
          schema: ModelItemProposals,
          objectName: 'item_proposals',
          prompt: prompt(repair),
          maxOutputTokens: 8000,
          run: { ref: runRefOf(run.id), budgetMicros: RUN_BUDGET_MICROS },
        })
      yield* step('generating')
      // one repair, with what the decoder said, and no more
      const answered = yield* withDb(
        ask().pipe(
          Effect.catchTag('LLM_OUTPUT_INVALID', (invalid) =>
            Effect.andThen(step('repairing'), ask(invalid.issue)),
          ),
        ),
      ).pipe(Effect.result)
      if (answered._tag === 'Failure') {
        const failure = answered.failure
        const cancelled =
          failure._tag === 'LLM_RESULT_DISCARDED' ||
          (failure._tag === 'LLM_REFUSED' &&
            ['tenant-disabled', 'superseded', 'needs-confirmation'].includes(failure.reason))
        const code =
          failure._tag === 'LLM_REFUSED'
            ? failure.reason
            : failure._tag === 'LLM_PROVIDER_FAILED'
              ? failure.kind
              : failure._tag === 'LLM_OUTPUT_INVALID'
                ? 'output-invalid'
                : 'discarded'
        yield* step(cancelled ? 'cancelled' : 'failed')
        yield* finish(cancelled ? 'cancelled' : 'failed', code)
        return
      }
      const result: GenerateObjectResult<typeof ModelItemProposals.Type> = answered.success
      const now = new Date(yield* Clock.currentTimeMillis)
      // written only while the lease is still ours; a late answer is
      // charged by the gateway and left out of the business data
      yield* usable(
        transaction(
          Effect.gen(function* () {
            const held = yield* finishRun({
              runId: run.id,
              leaseGeneration: run.leaseGeneration,
              now,
              status: 'succeeded',
              errorCode: null,
              expiresAt: new Date(now.getTime() + RETENTION_DAYS * DAY),
            })
            if (!held) return
            for (const [position, proposal] of result.value.items.entries()) {
              const candidateId = yield* insertCandidate({
                tenantId: run.tenantId,
                batchId,
                runId: run.id,
                position,
                at: now,
              })
              yield* insertRevision({
                tenantId: run.tenantId,
                candidateId,
                revision: 1,
                proposal: Schema.encodeSync(ItemProposal)(proposal),
                scoreGroupId: groupFor(proposal, frame.success),
                policyItemId: null,
                author: 'model',
                createdByUserId: null,
                at: now,
              })
            }
            yield* addStep({ tenantId: run.tenantId, runId: run.id, code: 'done', at: now })
          }),
        ),
      )
    })

  /** takes and works through runs until none is waiting */
  const drain = Effect.gen(function* () {
    for (;;) {
      const now = new Date(yield* Clock.currentTimeMillis)
      yield* usable(
        abandonExhausted({
          now,
          maxAttempts: MAX_ATTEMPTS,
          expiresAt: new Date(now.getTime() + RETENTION_DAYS * DAY),
        }),
      )
      const run = yield* usable(
        claimRun({
          owner,
          now,
          leaseMs: LEASE_MS,
          maxAttempts: MAX_ATTEMPTS,
          // the purposes this worker knows: a run of any other waits for one that does
          purposes: [ITEM_PROPOSAL, FORMULA_CANDIDATE],
        }),
      )
      if (run === undefined) return
      yield* (run.purpose === FORMULA_CANDIDATE ? formula.process(run) : process(run)).pipe(
        Effect.catchCause((cause) => Effect.logWarning(`assist run ${run.id} failed`, cause)),
      )
    }
  })

  /** what an ended generation produced goes sooner, and what expired goes now */
  const sweep = Effect.gen(function* () {
    const now = new Date(yield* Clock.currentTimeMillis)
    yield* usable(expireUnmarked({ now, retentionDays: RETENTION_DAYS }))
    for (const live of yield* usable(liveGenerations())) {
      const ended = yield* withDb(
        llm.generationEndedAt({
          tenantId: String(live.tenantId),
          generation: Number(live.llmGeneration),
        }),
      )
      if (ended === null) continue
      yield* usable(
        shortenGeneration({
          tenantId: String(live.tenantId),
          generation: Number(live.llmGeneration),
          deadline: new Date(ended.getTime() + RETENTION_DAYS * DAY),
          now,
        }),
      )
    }
    let purged = 0
    for (let round = 0; round < 50; round++) {
      const count = yield* usable(transaction(purgeExpired({ now, limit: 100 })))
      purged += count
      if (count < 100) break
    }
    return purged
  })

  return {
    service: ItemProposalService.of({
      overview,
      start,
      run: runDetail,
      candidate: candidateDetail,
      provenance: itemProvenance,
      revise,
      adopt,
    }),
    formula: formula.service,
    drain,
    sweep,
    wake,
  }
})

export class ItemProposalWorker extends Context.Service<
  ItemProposalWorker,
  {
    /** works through every waiting run, then returns */
    readonly drain: Effect.Effect<void>
    /** shortens and purges what retention says must go; how many runs it visited */
    readonly sweep: Effect.Effect<number>
  }
>()('@qualy/plugin-assessment-assist/ItemProposalWorker') {}

type Built = Effect.Success<typeof make>

/** what one build of the service makes: the service, and the worker's work */
export class ItemProposalBuilt extends Context.Service<ItemProposalBuilt, Built>()(
  '@qualy/plugin-assessment-assist/ItemProposalBuilt',
) {}

const built = Layer.effect(ItemProposalBuilt, make)

/** the service, and the worker's two loops as a service tests can drive by hand */
export const serviceLayer = Layer.mergeAll(
  Layer.effect(
    ItemProposalService,
    Effect.gen(function* () {
      return (yield* ItemProposalBuilt).service
    }),
  ),
  Layer.effect(
    FormulaAssistService,
    Effect.gen(function* () {
      return (yield* ItemProposalBuilt).formula
    }),
  ),
  Layer.effect(
    ItemProposalWorker,
    Effect.gen(function* () {
      const one = yield* ItemProposalBuilt
      return ItemProposalWorker.of({ drain: one.drain, sweep: one.sweep })
    }),
  ),
).pipe(Layer.provide(built))

// The product has no legacy admission or worker. Tests of retained data and
// legacy transactions can still exercise the original isolated service layer.
const retired = () => Effect.fail(new AssistUnavailable({ state: 'unconfigured' }))
export const historyLayer = Layer.mergeAll(
  Layer.effect(
    ItemProposalService,
    Effect.map(ItemProposalBuilt, (b) => ItemProposalService.of({ ...b.service, start: retired })),
  ),
  Layer.effect(
    FormulaAssistService,
    Effect.map(ItemProposalBuilt, (b) => FormulaAssistService.of({ ...b.formula, start: retired })),
  ),
  Layer.effectDiscard(
    Effect.gen(function* () {
      const one = yield* ItemProposalBuilt
      const withDb = yield* withDatabase
      const cancel = Effect.flatMap(Clock.currentTimeMillis, (at) =>
        withDb(retireRuns(new Date(at))).pipe(Effect.orDie),
      )
      yield* cancel
      yield* one.sweep.pipe(
        Effect.catchCause((cause) => Effect.logWarning('assist retention failed', cause)),
        Effect.repeat(Schedule.spaced(Duration.minutes(10))),
        Effect.forkScoped,
      )
    }),
  ),
).pipe(Layer.provide(built))
