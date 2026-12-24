import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { patternWeightIssues } from '@qualy/value-schema/regex'
import type { MaterialRange } from '../batch/detail.ts'
import { ItemConfigInvalid } from '../errors.ts'
import { type RuntimeRef, ScoringAuthoringPolicyCatalog, ScoringRuntimeCatalog } from '../plugin.ts'
import { policyModeOf } from '../review/policy.ts'
import { compileScoringPlan, type PlanIssue, recognitionSourceOf } from '../scoring/compile-plan.ts'
import type { ScoringPlan } from '../scoring/plan.ts'
import { readScoringPlan } from '../scoring/read-plan.ts'
import { type ItemConfigInput, validateItemConfig } from './config.ts'
import {
  insertItemRevision,
  type ItemRevisionRow,
  type ItemRow,
  nextRevisionNo,
  setCurrentRevision,
} from './db.ts'
import { itemHasEntries } from './standing-db.ts'
import type { ItemDeps } from './deps.ts'

// What a question says, checked and compiled, and written down as its next
// version.

// jsonb hands objects back with keys re-sorted, so equality has to be
// order-blind: stringify with keys canonically sorted at every level
const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>
    const keys = Object.keys(record).sort()
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

export const sameJson = (left: unknown, right: unknown) =>
  canonical(left ?? null) === canonical(right ?? null)

/** whether a submitted configuration differs from the stored current one */
export const configChanged = (current: ItemRevisionRow, config: ItemConfigInput) =>
  !sameJson([...current.entryChannels], [...config.entryChannels]) ||
  !sameJson(current.formConfig, config.formConfig) ||
  !sameJson(current.scoringConfig, config.scoringConfig) ||
  !sameJson(current.reviewPolicy, config.reviewPolicy) ||
  !sameJson(current.displayConfig, config.displayConfig ?? {})

/** the compiler's path into a submitted configuration, as the preview's
 *  payload spells it - a preview is asked about a candidate, not about a
 *  question's stored scoring */
export const payloadPath = (path: string) => path.replace(/^scoringConfig\./, '')

/** the calculator a submitted configuration names, without decoding it */
export const submittedRef = (scoringConfig: unknown): string | undefined => {
  const ref =
    scoringConfig !== null && typeof scoringConfig === 'object' && !Array.isArray(scoringConfig)
      ? (scoringConfig as { calculator?: { ref?: unknown } }).calculator?.ref
      : undefined
  return typeof ref === 'string' ? ref : undefined
}

/** the runtime identity a question's current plan froze, when the SAME
 *  calculator is being recompiled - the one discriminator both the compile
 *  and the authoring seam read */
export const continuationOf = (previous: ItemRevisionRow | null, ref: string | undefined) =>
  Effect.gen(function* () {
    if (previous === null) return undefined
    // fail closed, never option: a current revision whose plan cannot be
    // read is an operational invariant failure, and reading it as "no
    // previous runtime" would quietly turn a broken continuation into a
    // brand-new binding
    const plan = yield* readScoringPlan(previous).pipe(Effect.orDie)
    return plan.calculator.ref === ref ? plan.calculator.runtimeRef : undefined
  })

export const makeItemDefinition = (deps: ItemDeps) => {
  const { catalogs } = deps

  /**
   * The §6.3 gauntlet for one configuration: everything it cites, the window
   * it has to fit inside, and every live entry it would have to read.
   *
   * Runs inside the caller's transaction, after the batch row is locked.
   *
   * Every road to a live question goes through here - writing a configuration,
   * and putting one on the round by publishing or restoring the question that
   * holds it - because the window a form has to fit can move while a question
   * that is not live is not being looked at.
   *
   * What it no longer does is refuse a configuration because a live entry
   * could not be read under it. That was a hard gate whose only way forward
   * was void-and-replace; it is now an impact report the administrator
   * answers (§32.62, and `impactUnder` below).
   */
  const issuesOf = (input: {
    tenantId: string
    item: ItemRow
    current: ItemRevisionRow | null
    materialRange: MaterialRange
    config: ItemConfigInput
  }) =>
    Effect.gen(function* () {
      const issues = [...(yield* validateItemConfig(catalogs, input.item.itemType, input.config))]
      // a configuration too large to keep is not read any further
      if (issues.some((issue) => issue.reason === 'config-too-large')) return issues
      // once anything has been filed against the item, a door it came in
      // through may not be shut: the resource policy reads the doors from
      // the current revision, and closing one would strand every entry that
      // used it on a path that no longer exists. Opening another door is
      // harmless. Void and replace is the way to change what kind of
      // question this is.
      if (
        input.current !== null &&
        input.current.entryChannels.some(
          (channel) => !input.config.entryChannels.includes(channel),
        ) &&
        (yield* itemHasEntries(input.tenantId, input.item.id))
      ) {
        issues.push({ path: 'entryChannels', reason: 'entry-channels-frozen' })
      }
      const driver = catalogs.itemTypes.get(input.item.itemType)
      if (driver?.configIssues !== undefined) {
        issues.push(
          ...driver
            .configIssues(input.config.formConfig, { materialRange: input.materialRange })
            .map((issue) => ({ path: issue.path, reason: issue.reason })),
        )
      }
      // The patterns a new form carries, together, held to what a new
      // contract's patterns may weigh: every one of them is compiled when an
      // answer is read. Only a form being written is weighed - one already
      // stored keeps meaning what it meant, so publishing or restoring the
      // question, or saving its form again unchanged, weighs nothing.
      const formWritten =
        input.current === null || !sameJson(input.current.formConfig, input.config.formConfig)
      if (issues.length === 0 && formWritten && driver?.bindableFields !== undefined) {
        const fields = driver.bindableFields(input.config.formConfig, {
          materialRange: input.materialRange,
        })
        const heavy = patternWeightIssues({
          properties: Object.fromEntries(fields.map((one) => [one.payloadKey, one.schema])),
        })[0]
        if (heavy !== undefined) {
          const key = /^properties\.(.+)\.pattern$/.exec(heavy.path)?.[1]
          issues.push({
            path: key === undefined ? 'formConfig' : `formConfig.fields.${key}`,
            reason: 'pattern-too-complex',
          })
        }
      }
      // the browser mints a fresh identity on retype; this is the server
      // holding the same rule against whoever speaks the api directly
      if (input.current !== null && driver?.transitionIssues !== undefined) {
        issues.push(
          ...driver
            .transitionIssues(input.current.formConfig, input.config.formConfig, {
              materialRange: input.materialRange,
            })
            .map((issue) => ({ path: issue.path, reason: issue.reason })),
        )
      }
      return issues
    })

  /**
   * What this configuration would disturb, counted from the state under the
   * batch lock (§32.62).
   *
   * Every live answer is read through the form it was written under before
   * being offered to the new one, so a deletion or a reordering is the no-op
   * it actually is; only what still fails is work this change would strand.
   */
  /**
   * The candidate configuration's plan, compiled exactly once per save.
   *
   * With a service-backed calculator, compiling is reading runtime facts;
   * doing it twice in one save is reading them at two moments that may
   * disagree about what was frozen. The impact trial and the appended
   * revision are both fed THIS result.
   */
  /**
   * Whether this principal may point the question at this configuration.
   *
   * Asked of whoever owns the calculator, before anything is compiled and
   * under the same batch lock the write holds - so a screen's preview and
   * the save it leads to give one answer. A continuation is never asked
   * about: the question already runs this exact program, and a rule about
   * who may START a binding must not become a rule about who may keep a
   * question working.
   */
  const vetBinding = (input: {
    tenantId: string
    batchId: string
    ref: string
    config: unknown
    previousRuntimeRef: RuntimeRef | undefined
    as: Principal
  }) =>
    Effect.gen(function* () {
      const policies = yield* ScoringAuthoringPolicyCatalog
      return yield* policies.authorize(input.ref, {
        tenantId: input.tenantId,
        batchId: input.batchId,
        principal: input.as,
        config: input.config,
        ...(input.previousRuntimeRef === undefined
          ? {}
          : { previousRuntimeRef: input.previousRuntimeRef }),
      })
    })

  const compiledCandidate = (input: {
    tenantId: string
    item: ItemRow
    materialRange: MaterialRange
    config: ItemConfigInput
    /** the revision being replaced; its frozen plan carries the previous
     *  runtime identity when the same calculator is recompiled */
    previous: ItemRevisionRow | null
    /** who is saving: the authoring seam's question, never the compiler's */
    as: Principal
  }) =>
    Effect.gen(function* () {
      const runtime = yield* ScoringRuntimeCatalog
      const ref = submittedRef(input.config.scoringConfig)
      const previousRuntimeRef = yield* continuationOf(input.previous, ref)
      // whoever owns the arithmetic gets asked BEFORE it is compiled: a
      // refusal here is about who is asking, and it must not be reachable
      // only through a calculator that has already read a program
      if (ref !== undefined) {
        yield* vetBinding({
          tenantId: input.tenantId,
          batchId: input.item.batchId,
          ref,
          config: (input.config.scoringConfig as { calculator?: { config?: unknown } } | null)
            ?.calculator?.config,
          previousRuntimeRef,
          as: input.as,
        }).pipe(Effect.catch((issue) => new ItemConfigInvalid({ issues: [issue] })))
      }
      return yield* compileScoringPlan({
        definitions: { calculators: catalogs.calculators, aggregators: catalogs.aggregators },
        compile: runtime.compile,
        host: {
          tenantId: input.tenantId,
          batchId: input.item.batchId,
          ...(previousRuntimeRef === undefined ? {} : { previousRuntimeRef }),
        },
        itemType: deps.catalogs.itemTypes.get(input.item.itemType),
        formConfig: input.config.formConfig,
        scoringConfig: input.config.scoringConfig,
        batch: { materialRange: input.materialRange },
        recognitionSource: recognitionSourceOf({
          interaction: deps.catalogs.itemTypes.get(input.item.itemType)?.interaction,
          entryChannels: input.config.entryChannels,
          reviewMode: policyModeOf(input.config.reviewPolicy),
        }),
      })
    })

  /**
   * One configuration through the gauntlet, ending in the next revision.
   * Nothing is ever updated in place: fixing a configuration is appending the
   * next one.
   */
  const appendRevision = (input: {
    tenantId: string
    item: ItemRow
    current: ItemRevisionRow | null
    materialRange: MaterialRange
    config: ItemConfigInput
    /** the one compilation of this save; never recompiled here */
    compiled: { readonly plan: ScoringPlan } | { readonly issues: readonly PlanIssue[] }
    actorId: string
    reason: string | null
  }) =>
    Effect.gen(function* () {
      const issues = yield* issuesOf(input)
      if (issues.length > 0) return yield* new ItemConfigInvalid({ issues })

      // a byte-identical configuration is not a new version of anything:
      // appending it would move current_revision_id and the audit counter to
      // say that nothing happened
      if (input.current !== null && !configChanged(input.current, input.config)) {
        return { revisionId: input.current.id, changed: false as const }
      }

      // the arithmetic was compiled once, by the caller, and is frozen onto
      // the revision here: what an entry gets scored by is then a stored
      // fact rather than a decision the scorer re-derives per reading
      const compiled = input.compiled
      if ('issues' in compiled) return yield* new ItemConfigInvalid({ issues: compiled.issues })

      const revisionNo = yield* nextRevisionNo(input.tenantId, input.item.id)
      const revisionId = yield* insertItemRevision({
        tenantId: input.tenantId,
        itemId: input.item.id,
        revisionNo,
        entryChannels: input.config.entryChannels,
        formConfig: input.config.formConfig,
        scoringConfig: input.config.scoringConfig,
        scoringPlan: compiled.plan,
        reviewPolicy: input.config.reviewPolicy,
        displayConfig: input.config.displayConfig ?? {},
        createdBy: input.actorId,
        reason: input.reason,
      })
      yield* setCurrentRevision(input.tenantId, input.item.id, revisionId)
      return { revisionId, changed: true as const }
    })

  return {
    issuesOf,
    vetBinding,
    compiledCandidate,
    appendRevision,
  }
}

export type ItemDefinition = ReturnType<typeof makeItemDefinition>
