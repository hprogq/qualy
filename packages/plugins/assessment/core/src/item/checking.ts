import { Effect, Schema } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import type { QuestionAsked } from '../advice/claim.ts'
import { asksFor, groupNames } from '../advice/reading.ts'
import { lockBatch, oneBatch } from '../batch/db.ts'
import { BatchNotFound, ItemConfigInvalid, ScoringUnavailable } from '../errors.ts'
import { ScoringAuthoringPolicyCatalog, ScoringRuntimeCatalog } from '../plugin.ts'
import { normalizeScoringAuthoring } from '../scoring/authoring.ts'
import { contractOf } from '../scoring/compile-plan.ts'
import type { RecognitionValues } from '../scoring/recognition.ts'
import { type ItemConfigInput, weightIssues } from './config.ts'
import { groupsOf } from './group-db.ts'
import { itemHasEntries, liveEntryPayloads, openRoundsOfItem } from './standing-db.ts'
import { itemOf, type ItemRow, revisionOf } from './db.ts'
import { continuationOf, type ItemDefinition, payloadPath } from './definition.ts'
import type { ItemDeps } from './deps.ts'
import type { StrandingReading } from './stranding.ts'
import { type TrialRecord, type TriedRecord, tryRecords } from './trial.ts'

// Trying a question out before it is saved: what is wrong with it, what it
// would score, and what it would leave behind.

/**
 * A whole candidate question, asked what a save would say about it.
 *
 * The same fields a save carries, and nothing a save would not: `itemId`
 * names the question being edited, so that what is frozen on it - the doors
 * entries came in through, the kind it has been since somebody filed - is
 * judged against the candidate the way a save would judge it.
 */
export interface ItemCheckInput {
  readonly itemId?: string
  readonly itemType: string
  readonly scoreGroupId: string
  readonly config: ItemConfigInput
}

/** the parts of a composition a score is made of; its route and its doors are not */
const READ_BY_A_SCORE = /^(?:item|itemType|config|formConfig|scoringConfig)(?:[.:]|$)/

/** one reason a composition cannot stand, and the path into it */
export interface CheckIssue {
  readonly path: string
  readonly reason: string
  readonly handle?: string
  /** how many claims the issue is about, when it is about claims */
  readonly count?: number
  /** the values it is about, where there are any to name */
  readonly values?: readonly string[]
}

/** a composition and the records to try against it; determinations go by handle */
export interface ItemTrialInput {
  readonly itemId?: string
  readonly itemType: string
  readonly config: ItemConfigInput
  readonly records: readonly TrialRecord[]
}

export interface ItemTrialView {
  /** what keeps the composition from being scored at all; no records then */
  readonly issues: readonly CheckIssue[]
  readonly records: readonly (Omit<TriedRecord, 'unresolved'> & {
    readonly unresolved: readonly { readonly handle: string; readonly reason: string }[]
  })[]
  readonly total: string | null
}

export interface ItemCheckView {
  readonly issues: readonly CheckIssue[]
  /**
   * What the question may not let go of, per determination it already has:
   * the editor holds these shut rather than letting them be narrowed away
   * and refusing afterwards.
   */
  readonly standing: readonly {
    readonly recognitionId: string
    /** claims that stand determined under it */
    readonly records: number
    /** rounds still open, which may settle on anything their contract admits */
    readonly openRounds: number
    /** values somebody has determined */
    readonly determined: readonly string[]
  }[]
}

/**
 * A candidate configuration, asked what its calculator would need.
 *
 * `itemId` is the question being edited, when there is one. It is not a
 * claim about history - the server reads that question's own frozen plan -
 * and one that is not in this batch simply is not this question.
 */
export interface ScoringPreviewInput {
  readonly itemType: string
  readonly formConfig: unknown
  readonly calculator: { readonly ref: string; readonly config: unknown }
  readonly itemId?: string
}

/**
 * The contract a screen binds parameters against, and what it may bind them to.
 *
 * The two halves are answered independently on purpose. What a calculator
 * needs is a fact about the calculator, and a screen has to know it BEFORE
 * the form exists - a question is now composed by choosing the arithmetic,
 * seeing its parameters, and letting the parameters that are filled in from
 * a form say which fields the form must have. So a form this driver cannot
 * yet read is reported as `form.valid: false` with nothing to bind, not as
 * a refusal of the whole request.
 *
 * Saving is unaffected: `validateItemConfig` still judges the form strictly,
 * and a question whose form never became legal cannot be written.
 */
export interface ScoringPreviewView {
  readonly calculator: { readonly ref: string; readonly contractHash: string }
  readonly inputSchema: unknown
  /** how the form stands right now, and why it does not stand */
  readonly form: {
    readonly valid: boolean
    readonly issues: readonly { readonly path: string; readonly reason: string }[]
  }
  readonly bindableFields: readonly {
    readonly fieldId: string
    readonly payloadKey: string
    readonly schema: unknown
    readonly always: boolean
  }[]
}

export interface ItemChecking {
  /**
   * A candidate as its claims would be judged by it, for whoever is asked
   * about a question that is still being written. What it does not say yet is
   * left out, and nothing is refused for that.
   */
  readonly describeItem: (
    tenantId: string,
    batchId: string,
    input: Omit<ItemCheckInput, 'scoreGroupId'> & {
      readonly title: string
      /** missing while nobody has said where it counts */
      readonly scoreGroupId?: string | undefined
    },
    as: Principal,
  ) => Effect.Effect<
    QuestionAsked,
    BatchNotFound | AccessDenied,
    ScoringRuntimeCatalog | ScoringAuthoringPolicyCatalog
  >
  readonly checkItem: (
    tenantId: string,
    batchId: string,
    input: ItemCheckInput,
    as: Principal,
  ) => Effect.Effect<
    ItemCheckView,
    BatchNotFound | AccessDenied,
    ScoringRuntimeCatalog | ScoringAuthoringPolicyCatalog
  >
  readonly tryItem: (
    tenantId: string,
    batchId: string,
    input: ItemTrialInput,
    as: Principal,
  ) => Effect.Effect<
    ItemTrialView,
    BatchNotFound | AccessDenied | ScoringUnavailable,
    ScoringRuntimeCatalog | ScoringAuthoringPolicyCatalog
  >
  readonly previewScoring: (
    tenantId: string,
    batchId: string,
    input: ScoringPreviewInput,
    as: Principal,
  ) => Effect.Effect<
    ScoringPreviewView,
    BatchNotFound | AccessDenied | ItemConfigInvalid,
    ScoringRuntimeCatalog | ScoringAuthoringPolicyCatalog
  >
}

export const makeItemChecking = (
  deps: ItemDeps,
  { issuesOf, vetBinding, compiledCandidate }: ItemDefinition,
  { strandingUnder, standingUnder, strandingIssues }: StrandingReading,
): ItemChecking => {
  const { withDb, catalogs } = deps

  /**
   * A composition read the way a save would read it, under the batch lock:
   * which question it is about, what kind it says it is, and its scoring
   * normalized against what is stored. The identities a save would mint for
   * new determinations are placeholders that never leave the call.
   *
   * `read` is null when there is nothing to go on with; beside it, `issues`
   * is what has been found so far.
   */
  const readCandidate = (
    tenantId: string,
    batchId: string,
    input: Omit<ItemCheckInput, 'scoreGroupId'> & { readonly scoreGroupId?: string },
    as: Principal,
  ) =>
    Effect.gen(function* () {
      const locked = yield* lockBatch(tenantId, batchId, as)
      if (!locked) return yield* new BatchNotFound()
      yield* deps.requireRosterReach(as, tenantId, batchId)
      const batch = yield* oneBatch(tenantId, batchId)
      const materialRange = deps.parseRange(String(batch!.materialRange))
      const issues: CheckIssue[] = []

      if (input.scoreGroupId !== undefined) {
        const groups = yield* groupsOf(tenantId, batchId)
        if (!groups.some((group) => group.id === input.scoreGroupId)) {
          issues.push({ path: 'scoreGroupId', reason: 'group-not-in-batch' })
        }
      }

      const stored = input.itemId === undefined ? null : yield* itemOf(tenantId, input.itemId)
      const existing = stored !== null && stored.batchId === batchId ? stored : null
      const stopped = (...reasons: readonly CheckIssue[]) => ({ issues: reasons, read: null })
      if (existing?.status === 'voided') {
        return stopped({ path: 'item', reason: 'item-voided' })
      }
      const heavy = weightIssues(input.config)
      if (heavy.length > 0) return stopped(...heavy)
      if (!catalogs.itemTypes.has(input.itemType)) {
        return stopped(...issues, { path: 'itemType', reason: 'item-type-not-installed' })
      }
      if (
        existing !== null &&
        input.itemType !== existing.itemType &&
        (existing.status !== 'draft' || (yield* itemHasEntries(tenantId, existing.id)))
      ) {
        issues.push({ path: 'itemType', reason: 'item-type-frozen' })
      }
      // a question nobody has saved yet is judged as the draft it
      // would be created as; nothing reads this row but the gauntlet
      const item: ItemRow =
        existing !== null
          ? { ...existing, itemType: input.itemType }
          : {
              id: '00000000-0000-7000-8000-000000000000',
              batchId,
              itemType: input.itemType,
              title: '',
              scoreGroupId: input.scoreGroupId ?? '',
              maxEntries: null,
              sortOrder: 0,
              status: 'draft',
              voidReason: null,
              currentRevisionId: null,
              createdAt: 0,
            }
      const current =
        existing === null || existing.currentRevisionId === null
          ? null
          : yield* revisionOf(tenantId, existing.currentRevisionId)

      // placeholders in ordinal order, exactly as a save would mint
      // them, so that an issue about one can be handed back under the
      // handle the screen composed it with
      const placeholder = (index: number) =>
        `00000000-0000-7000-8000-${String(index + 1).padStart(12, '0')}`
      const normalized = yield* normalizeScoringAuthoring({
        current: current?.scoringConfig ?? null,
        submitted: input.config.scoringConfig,
        mint: (count) =>
          Effect.succeed(Array.from({ length: count }, (_unused, index) => placeholder(index))),
      })
      const handleOf = new Map<string, string>()
      const submitted = (input.config.scoringConfig as { recognitions?: unknown } | null)
        ?.recognitions
      if (Array.isArray(submitted)) {
        let minted = 0
        for (const one of submitted as { handle?: unknown; id?: unknown }[]) {
          if (typeof one?.handle !== 'string') continue
          handleOf.set(typeof one.id === 'string' ? one.id : placeholder(minted++), one.handle)
        }
      }
      return { issues, read: { existing, item, current, materialRange, normalized, handleOf } }
    })

  /** the candidate's plan, or every reason it cannot have one */
  const planOfCandidate = (input: Parameters<typeof compiledCandidate>[0]) =>
    compiledCandidate(input).pipe(
      // whoever owns the arithmetic refusing this principal is one
      // more reason, not a different kind of answer
      Effect.catchTag('ASSESSMENT_ITEM_CONFIG_INVALID', (refused) =>
        Effect.succeed({ issues: refused.issues }),
      ),
    )

  /** each reason once, a determination named by the handle it was composed under */
  const namedIssues = (
    issues: readonly CheckIssue[],
    handleOf: ReadonlyMap<string, string>,
  ): CheckIssue[] => {
    const seen = new Set<string>()
    return issues.flatMap((issue) => {
      const key = `${issue.path}\u0000${issue.reason}`
      if (seen.has(key)) return []
      seen.add(key)
      const at = /^scoringConfig\.recognitions\.([^.]+)$/.exec(issue.path)
      const handle = at === null ? undefined : handleOf.get(at[1]!)
      return [handle === undefined ? issue : { ...issue, handle }]
    })
  }

  /**
   * What a save would say about this candidate, without saving it.
   *
   * The same gauntlet a save runs, in the same order, under the same batch
   * lock: the group, the kind, the authored scoring normalized against the
   * stored one, the driver's reading of the form, the policy, the doors, and
   * the one real compile. Nothing is written, and every reason is gathered
   * rather than the first one raised, because a screen that is told one
   * thing at a time is corrected one press at a time.
   *
   * What it does not ask is what only a save can be asked: whether somebody
   * else saved first, and why a running round's arithmetic is being moved.
   */
  const checkItem: ItemChecking['checkItem'] = Effect.fn('Assessment.checkItem')(
    function* (tenantId, batchId, input, as) {
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            const { issues: found, read } = yield* readCandidate(tenantId, batchId, input, as)
            if (read === null) return { issues: found, standing: [] }
            const { existing, item, current, materialRange, normalized, handleOf } = read
            // what stands under the question is a fact about the question,
            // whatever is being composed over it
            const live = existing === null ? [] : yield* liveEntryPayloads(tenantId, existing.id)
            const rounds = existing === null ? [] : yield* openRoundsOfItem(tenantId, existing.id)
            const standing =
              existing === null
                ? []
                : yield* standingUnder({ tenantId, itemId: existing.id, live, rounds })
            if ('issues' in normalized) {
              return { issues: [...found, ...normalized.issues], standing }
            }
            const config = { ...input.config, scoringConfig: normalized.config }
            const issues: CheckIssue[] = [
              ...found,
              ...(yield* issuesOf({ tenantId, item, current, materialRange, config })),
            ]
            const compiled = yield* planOfCandidate({
              tenantId,
              item,
              materialRange,
              config,
              previous: current,
              as,
            })
            if ('issues' in compiled) issues.push(...compiled.issues)
            // the same judgment a save makes of what already stands, asked
            // while the narrowing is still being composed: the claims
            // themselves are of no use to a screen, the causes are
            else if (existing !== null) {
              const stranding = yield* strandingUnder({
                tenantId,
                itemId: existing.id,
                schemas: compiled.plan.recognitionSchemas,
                live,
                rounds,
              })
              issues.push(
                ...strandingIssues(stranding).filter(
                  (issue) => issue.reason !== 'strands-existing-recognition',
                ),
              )
            }
            return { standing, issues: namedIssues(issues, handleOf) }
          }),
        ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
      )
    },
  )

  const describeItem: ItemChecking['describeItem'] = Effect.fn('Assessment.describeItem')(
    function* (tenantId, batchId, { title, scoreGroupId, ...input }, as) {
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            const { read } = yield* readCandidate(tenantId, batchId, input, as)
            const groups =
              scoreGroupId === undefined
                ? []
                : yield* groupNames({ tenantId, batchId, groupId: scoreGroupId })
            const asked = { title: title.trim(), groups }
            const { displayConfig = null, formConfig } = input.config
            if (read === null)
              return { ...asked, ...asksFor({ displayConfig, fields: [], plan: null }) }
            const { item, current, materialRange, normalized } = read
            const driver = catalogs.itemTypes.get(item.itemType)
            const compiled =
              'issues' in normalized
                ? normalized
                : yield* planOfCandidate({
                    tenantId,
                    item,
                    materialRange,
                    config: { ...input.config, scoringConfig: normalized.config },
                    previous: current,
                    as,
                  })
            return {
              ...asked,
              ...asksFor({
                displayConfig,
                // field by field: one without a name yet takes no other with it
                fields:
                  driver?.draftFields?.(formConfig, { materialRange }).bindableFields ??
                  driver?.bindableFields?.(formConfig, { materialRange }) ??
                  [],
                plan: 'issues' in compiled ? null : compiled.plan,
              }),
            }
          }),
        ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
      )
    },
  )

  /**
   * A few records tried against a composition: what each would be worth and
   * what they would come to together.
   *
   * The plan is compiled under the batch lock, as a save compiles it, and
   * let go before the arithmetic runs - a rule may be a program in another
   * process, and nobody's round waits for it. Only what a score is made of
   * has to be in order: a question still without a route can be tried.
   */
  const tryItem: ItemChecking['tryItem'] = Effect.fn('Assessment.tryItem')(
    function* (tenantId, batchId, input, as) {
      const runtime = yield* ScoringRuntimeCatalog
      const composed = yield* withDb(
        transaction(
          Effect.gen(function* () {
            const { issues: found, read } = yield* readCandidate(tenantId, batchId, input, as)
            const refused = (...issues: readonly CheckIssue[]) => ({
              issues: namedIssues([...found, ...issues], read?.handleOf ?? new Map()),
              plan: null,
            })
            if (read === null) return refused()
            const { item, current, materialRange, normalized, handleOf } = read
            if ('issues' in normalized) return refused(...normalized.issues)
            const config = { ...input.config, scoringConfig: normalized.config }
            const wrong = (yield* issuesOf({
              tenantId,
              item,
              current,
              materialRange,
              config,
            })).filter((issue) => READ_BY_A_SCORE.test(issue.path))
            const compiled = yield* planOfCandidate({
              tenantId,
              item,
              materialRange,
              config,
              previous: current,
              as,
            })
            if ('issues' in compiled) return refused(...wrong, ...compiled.issues)
            if (wrong.length > 0) return refused(...wrong)
            return { item, materialRange, handleOf, plan: compiled.plan }
          }),
        ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
      )
      if (composed.plan === null) return { issues: composed.issues, records: [], total: null }
      const { item, materialRange, handleOf, plan } = composed
      const driver = catalogs.itemTypes.get(item.itemType)!
      const idOf = new Map([...handleOf].map(([id, handle]) => [handle, id]))
      const renamed = (values: RecognitionValues, names: ReadonlyMap<string, string>) =>
        Object.fromEntries(
          Object.entries(values).map(([name, value]) => [names.get(name) ?? name, value]),
        )
      const trial = yield* tryRecords(runtime, {
        site: { tenantId, batchId, itemId: item.id, plan },
        catalogs,
        materialRange,
        granted: driver.interaction === 'derived',
        decode: (payload) =>
          driver.decodePayload(input.config.formConfig, payload, { materialRange }),
        records: input.records.map((one) => ({
          payload: one.payload,
          recognition: renamed(one.recognition, idOf),
        })),
      })
      return {
        issues: [],
        total: trial.total,
        records: trial.records.map(({ unresolved, recognition, ...one }) => ({
          ...one,
          recognition: renamed(recognition, handleOf),
          unresolved: unresolved.map(({ recognitionId, reason }) => ({
            handle: handleOf.get(recognitionId) ?? recognitionId,
            reason,
          })),
        })),
      }
    },
  )

  /**
   * What this candidate configuration's calculator would need (§9.8).
   *
   * A real compile, under the batch lock, through the same seam a save
   * uses - so the answer a screen shows is the answer the save will give,
   * and not a second, kinder judgment that lets somebody bind what cannot
   * be bound. Short on purpose: nothing is written, and the lock is held
   * only for as long as the compile takes.
   *
   * The previous runtime identity is derived here, from the named
   * question's own frozen plan and only when the SAME calculator is being
   * recompiled. A caller who names another round's question is previewing
   * a new binding, which is exactly what they would be saving.
   */
  const previewScoring: ItemChecking['previewScoring'] = Effect.fn('Assessment.previewScoring')(
    function* (tenantId, batchId, input, as) {
      const runtime = yield* ScoringRuntimeCatalog
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            const locked = yield* lockBatch(tenantId, batchId, as)
            if (!locked) return yield* new BatchNotFound()
            yield* deps.requireRosterReach(as, tenantId, batchId)
            const batch = yield* oneBatch(tenantId, batchId)
            const materialRange = deps.parseRange(String(batch!.materialRange))

            const driver = catalogs.itemTypes.get(input.itemType)
            if (driver === undefined) {
              return yield* new ItemConfigInvalid({
                issues: [{ path: 'itemType', reason: 'item-type-not-installed' }],
              })
            }
            // The driver's own codec decides what a form IS, and what it
            // produces is what the bindable fields are read from. A form it
            // cannot read yet is reported rather than refused: the screen
            // asks this question while the form is still being built out of
            // the very parameters this call is here to name. A driver that
            // can read a form field by field says which fields it could
            // read and names the others one by one, so one field without a
            // name yet does not make every other field disappear.
            const form = yield* Effect.gen(function* () {
              if (driver.draftFields !== undefined) {
                return driver.draftFields(input.formConfig, { materialRange })
              }
              const formConfig = yield* Effect.match(
                Schema.decodeUnknownEffect(driver.configSchema as Schema.Codec<unknown>)(
                  input.formConfig,
                ),
                { onSuccess: (value: unknown) => ({ value }), onFailure: () => null },
              )
              if (formConfig === null) {
                return {
                  issues: [{ path: 'formConfig', reason: 'form-config-invalid' }],
                  bindableFields: [],
                }
              }
              const issues =
                driver.configIssues?.(formConfig.value, { materialRange })?.map((issue) => ({
                  path: issue.path,
                  reason: issue.reason,
                })) ?? []
              return {
                issues,
                bindableFields:
                  issues.length > 0
                    ? []
                    : (driver.bindableFields?.(formConfig.value, { materialRange }) ?? []),
              }
            })

            const calculator = catalogs.calculators.get(input.calculator.ref)
            if (calculator === undefined) {
              return yield* new ItemConfigInvalid({
                issues: [{ path: 'calculator.ref', reason: 'calculator-not-installed' }],
              })
            }
            // history comes from the question, never from the payload
            const previousRuntimeRef = yield* Effect.gen(function* () {
              if (input.itemId === undefined) return undefined
              const item = yield* itemOf(tenantId, input.itemId)
              if (item === null || item.batchId !== batchId) return undefined
              if (item.currentRevisionId === null) return undefined
              const revision = yield* revisionOf(tenantId, item.currentRevisionId)
              return yield* continuationOf(revision, input.calculator.ref)
            })

            // the same question the save asks, at the moment somebody can
            // still do something about the answer
            yield* vetBinding({
              tenantId,
              batchId,
              ref: input.calculator.ref,
              config: input.calculator.config,
              previousRuntimeRef,
              as,
            }).pipe(
              // the policy speaks the compiler's paths; a preview is asked
              // about a candidate, so the paths are the payload's
              Effect.catch((issue) =>
                Effect.fail(
                  new ItemConfigInvalid({
                    issues: [{ path: payloadPath(issue.path), reason: issue.reason }],
                  }),
                ),
              ),
            )

            const compiled = yield* contractOf({
              calculator,
              compile: runtime.compile,
              host: {
                tenantId,
                batchId,
                ...(previousRuntimeRef === undefined ? {} : { previousRuntimeRef }),
              },
              config: input.calculator.config,
            })
            if ('issues' in compiled) {
              return yield* new ItemConfigInvalid({
                issues: compiled.issues.map((issue) => ({
                  path: payloadPath(issue.path),
                  reason: issue.reason,
                })),
              })
            }
            return {
              calculator: {
                ref: input.calculator.ref,
                contractHash: compiled.contract.contractHash,
              },
              inputSchema: compiled.contract.inputSchema,
              form: {
                valid: form.issues.length === 0,
                issues: form.issues.map((issue) => ({ path: issue.path, reason: issue.reason })),
              },
              // what could be read is offered for binding; the parameters
              // are named either way, which is the point
              bindableFields: form.bindableFields.map((field) => ({
                fieldId: field.fieldId,
                payloadKey: field.payloadKey,
                schema: field.schema,
                always: field.always,
              })),
            }
          }),
        ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
      )
    },
  )

  return {
    describeItem,
    checkItem,

    tryItem,

    previewScoring,
  }
}
