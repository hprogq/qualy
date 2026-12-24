import { Effect, Result } from 'effect'
import { kindOf, type NormalizedAtomicSchema } from '@qualy/value-schema'
import type { MaterialRange } from '../batch/detail.ts'
import type { PlanIssue } from '../scoring/compile-plan.ts'
import { carriesInto, type ScoringPlan } from '../scoring/plan.ts'
import { readScoringPlan } from '../scoring/read-plan.ts'
import { judgeRecognition, type RecognitionValues } from '../scoring/recognition.ts'
import type { ItemConfigInput } from './config.ts'
import { frozenProposalsOfItem, liveEntryPayloads, openRoundsOfItem } from './standing-db.ts'
import { type ItemRevisionRow, type ItemRow, revisionOf } from './db.ts'
import type { ItemDeps } from './deps.ts'
import { impactOf, type Incompatible, type ScoringImpact } from './impact.ts'

// What a change of a question would leave behind: determinations the new rule
// can no longer read.

/**
 * Every reason a save would refuse this candidate, all at once.
 *
 * `handle` is set on an issue about a determination the draft has not saved
 * yet: the path names it by the identity a save would mint, which the screen
 * has never seen, so the handle it composed it under rides along.
 */
/** why a standing determination, or a round still open, does not fit a candidate */
export type StrandingReason =
  // a value somebody determined is outside what the candidate admits
  | 'strands-determined-value'
  // the candidate asks for a determination the standing ones never made
  | 'strands-determination-missing'
  // the candidate no longer has a determination the standing ones carry
  | 'strands-determination-removed'
  // a round is open under the wider contract and may still settle anywhere in it
  | 'strands-open-round'

export interface StrandingCause {
  readonly recognitionId: string
  readonly reason: StrandingReason
  /** how many claims hang on it */
  readonly count: number
  /** the determined values the candidate would not read, where there are any to name */
  readonly values: readonly string[]
}

export interface Stranding {
  readonly entries: readonly string[]
  readonly causes: readonly StrandingCause[]
}

const NO_STRANDING: Stranding = { entries: [], causes: [] }

/** a refusal names values so that they can be put back, not so that it can list a register */
const STRANDED_VALUES_MOST = 20

/** as many determined values as a list of options could plausibly have */
const STANDING_VALUES_MOST = 200

export const makeStranding = (deps: ItemDeps) => {
  const { catalogs } = deps

  /**
   * What already stands determined under this question, and what the
   * candidate would make of it.
   *
   * Scoring reads the question's CURRENT plan against a determination made
   * under an older one, so an administrator renaming a recognition,
   * narrowing its type or dropping it entirely would leave every approved
   * claim approved and unscorable - and nothing would say so until somebody
   * opened a results page. The determinations a sitting has already frozen
   * count too: they are what an open round would settle on if it concluded.
   *
   * The answer names the claims, and - because a list of claims tells an
   * administrator nothing about what to put back - the determination each
   * one hangs on and the way it no longer fits. Read-only, so the editor
   * can ask it while the narrowing is still being composed.
   */
  const strandingUnder = (input: {
    tenantId: string
    itemId: string
    schemas: Readonly<Record<string, NormalizedAtomicSchema>>
    live: readonly { readonly entryId: string; readonly recognition: RecognitionValues | null }[]
    rounds: readonly { readonly entryId: string; readonly recognitionRevisionId: string }[]
  }) =>
    Effect.gen(function* () {
      const entries: string[] = []
      const causes = new Map<
        string,
        {
          recognitionId: string
          reason: StrandingReason
          entries: Set<string>
          values: Set<string>
        }
      >()
      const blame = (
        recognitionId: string,
        reason: StrandingReason,
        entryId: string,
        value?: unknown,
      ) => {
        const key = `${recognitionId}\u0000${reason}`
        const held = causes.get(key) ?? {
          recognitionId,
          reason,
          entries: new Set<string>(),
          values: new Set<string>(),
        }
        held.entries.add(entryId)
        if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
          held.values.add(String(value))
        }
        causes.set(key, held)
      }
      const judge = (entryId: string, values: unknown) => {
        const wrong = judgeRecognition(input.schemas, values)
        if (wrong.length === 0) return
        if (!entries.includes(entryId)) entries.push(entryId)
        for (const issue of wrong) {
          if (issue.recognitionId === '') continue
          if (issue.reason === 'missing')
            blame(issue.recognitionId, 'strands-determination-missing', entryId)
          else if (issue.reason === 'unknown')
            blame(issue.recognitionId, 'strands-determination-removed', entryId)
          // the value is named only where the value is the fault
          else {
            blame(
              issue.recognitionId,
              'strands-determined-value',
              entryId,
              (values as Record<string, unknown>)[issue.recognitionId],
            )
          }
        }
      }
      for (const row of input.live) {
        if (row.recognition !== null) judge(row.entryId, row.recognition)
      }
      for (const proposal of yield* frozenProposalsOfItem(input.tenantId, input.itemId)) {
        judge(proposal.entryId, proposal.values)
      }
      // And the rounds still open, which have determined nothing yet.
      //
      // A round judges by the contract it opened with, whatever the
      // question says today - that is what keeps a reviewer from being
      // asked something different halfway through. So the determination
      // it settles on tomorrow is one THAT contract admits, and if the new
      // plan cannot read every such determination, the round is walking
      // toward a claim that will be approved and unscorable.
      const contracts = new Map<string, string[]>()
      for (const round of input.rounds) {
        const under = contracts.get(round.recognitionRevisionId)
        if (under === undefined) contracts.set(round.recognitionRevisionId, [round.entryId])
        else under.push(round.entryId)
      }
      for (const [revisionId, entryIds] of contracts) {
        const frozen = yield* revisionOf(input.tenantId, revisionId)
        if (frozen === null) continue
        const under = yield* readScoringPlan(frozen).pipe(Effect.option)
        if (under._tag === 'Some' && carriesInto(under.value.recognitionSchemas, input.schemas))
          continue
        const before = under._tag === 'Some' ? under.value.recognitionSchemas : {}
        // What an open round stops is a change of SHAPE: a name taken away,
        // a name added, a kind swapped - its reviewer would be answering a
        // form the new plan cannot read at all. Narrowing the values of a
        // name both sides keep does not stop here. Rounds keep opening for
        // as long as claims are filed, so waiting for none to be open is
        // waiting for ever; and the decision proves every determination
        // against the plan as it stands that day before writing it, so a
        // value narrowed away is refused at the moment it would be settled.
        const reshaped: [string, StrandingReason][] = []
        for (const name of Object.keys(before)) {
          if (!Object.hasOwn(input.schemas, name))
            reshaped.push([name, 'strands-determination-removed'])
          else if (kindOf(before[name]!) !== kindOf(input.schemas[name]!)) {
            reshaped.push([name, 'strands-open-round'])
          }
        }
        for (const name of Object.keys(input.schemas)) {
          if (!Object.hasOwn(before, name)) reshaped.push([name, 'strands-open-round'])
        }
        if (reshaped.length === 0) continue
        for (const entryId of entryIds) {
          if (!entries.includes(entryId)) entries.push(entryId)
          for (const [name, reason] of reshaped) blame(name, reason, entryId)
        }
      }
      return {
        entries: entries,
        causes: [...causes.values()].map((one) => ({
          recognitionId: one.recognitionId,
          reason: one.reason,
          count: one.entries.size,
          values: [...one.values].sort().slice(0, STRANDED_VALUES_MOST),
        })),
      }
    })

  /**
   * What the question's determinations may not let go of.
   *
   * A value somebody has already determined holds the determination open.
   * What a round still open MAY settle on does not: rounds keep opening for
   * as long as claims are filed, and the decision proves each determination
   * against the plan of the day, so a value narrowed away is refused when it
   * would be settled rather than kept on offer for ever.
   */
  const standingUnder = (input: {
    tenantId: string
    itemId: string
    live: readonly { readonly entryId: string; readonly recognition: RecognitionValues | null }[]
    rounds: readonly { readonly entryId: string; readonly recognitionRevisionId: string }[]
  }) =>
    Effect.gen(function* () {
      const held = new Map<
        string,
        { records: Set<string>; rounds: Set<string>; determined: Set<string> }
      >()
      const of = (recognitionId: string) => {
        const known = held.get(recognitionId)
        if (known !== undefined) return known
        const fresh = {
          records: new Set<string>(),
          rounds: new Set<string>(),
          determined: new Set<string>(),
        }
        held.set(recognitionId, fresh)
        return fresh
      }
      const take = (entryId: string, values: unknown) => {
        if (typeof values !== 'object' || values === null || Array.isArray(values)) return
        for (const [recognitionId, value] of Object.entries(values as Record<string, unknown>)) {
          const under = of(recognitionId)
          under.records.add(entryId)
          if (
            typeof value === 'string' ||
            typeof value === 'number' ||
            typeof value === 'boolean'
          ) {
            if (under.determined.size < STANDING_VALUES_MOST) under.determined.add(String(value))
          }
        }
      }
      for (const row of input.live) if (row.recognition !== null) take(row.entryId, row.recognition)
      for (const proposal of yield* frozenProposalsOfItem(input.tenantId, input.itemId)) {
        take(proposal.entryId, proposal.values)
      }
      const contracts = new Map<string, string[]>()
      for (const round of input.rounds) {
        const under = contracts.get(round.recognitionRevisionId)
        if (under === undefined) contracts.set(round.recognitionRevisionId, [round.entryId])
        else under.push(round.entryId)
      }
      for (const [revisionId, entryIds] of contracts) {
        const frozen = yield* revisionOf(input.tenantId, revisionId)
        if (frozen === null) continue
        const plan = yield* readScoringPlan(frozen).pipe(Effect.option)
        if (plan._tag !== 'Some') continue
        for (const recognitionId of Object.keys(plan.value.recognitionSchemas)) {
          const under = of(recognitionId)
          for (const entryId of entryIds) under.rounds.add(entryId)
        }
      }
      return [...held.entries()].map(([recognitionId, under]) => ({
        recognitionId,
        records: under.records.size,
        openRounds: under.rounds.size,
        determined: [...under.determined].sort(),
      }))
    })

  /** the refusal a stranding save is answered with: why, per determination, and then which claims */
  const strandingIssues = (stranding: Stranding) => [
    ...stranding.causes.map((cause) => ({
      path: `scoringConfig.recognitions.${cause.recognitionId}`,
      reason: cause.reason,
      count: cause.count,
      ...(cause.values.length === 0 ? {} : { values: cause.values }),
    })),
    ...stranding.entries.map((entryId) => ({
      path: `scoringConfig.recognitions:${entryId}`,
      reason: 'strands-existing-recognition',
    })),
  ]

  const impactUnder = (input: {
    tenantId: string
    item: ItemRow
    current: ItemRevisionRow | null
    materialRange: MaterialRange
    config: ItemConfigInput
    /** the one compilation of this save, shared with appendRevision */
    nextPlan: { readonly plan: ScoringPlan } | { readonly issues: readonly PlanIssue[] }
    /** which candidate this report is about; see `candidateImpactHashOf` */
    candidateImpactHash: string
    /** what running the candidate over what stands found; unchanged until it ran */
    scoring: (approvedTotal: number) => ScoringImpact
  }) =>
    Effect.gen(function* () {
      const driver = catalogs.itemTypes.get(input.item.itemType)
      const live = yield* liveEntryPayloads(input.tenantId, input.item.id)
      const rounds = yield* openRoundsOfItem(input.tenantId, input.item.id)
      const refusals: Incompatible[] = []
      if (driver !== undefined) {
        for (const row of live) {
          // An administrative fact keeps reading under the form it was
          // recorded with (§32.62). It is never one of the claims a save can
          // send back: nobody could answer it, and it would stop counting
          // until somebody voided it and recorded it again.
          if (row.administrative) continue
          const carried =
            driver.projectPayload === undefined
              ? row.payload
              : driver.projectPayload(row.formConfig, input.config.formConfig, row.payload)
          const decoded = yield* Effect.result(
            driver.decodePayload(input.config.formConfig, carried, {
              materialRange: input.materialRange,
            }),
          )
          if (Result.isFailure(decoded)) refusals.push({ entryId: row.entryId, status: row.status })
        }
      }

      // What the new arithmetic would make of what is already recognised.
      //
      // Scoring reads the question's CURRENT plan against a determination
      // made under an older one, so an administrator renaming a recognition,
      // narrowing its type or dropping it entirely would leave every
      // approved claim approved and unscorable - and nothing would say so
      // until somebody opened a results page. The determinations a sitting
      // has already frozen count too: they are what an open round would
      // settle on if it concluded.
      const stranding =
        'plan' in input.nextPlan
          ? yield* strandingUnder({
              tenantId: input.tenantId,
              itemId: input.item.id,
              schemas: input.nextPlan.plan.recognitionSchemas,
              live,
              rounds,
            })
          : NO_STRANDING
      const stranded = stranding.entries
      return {
        live,
        rounds,
        stranded: stranded,
        stranding,
        incompatible: refusals,
        impact: impactOf({
          candidateImpactHash: input.candidateImpactHash,
          scoring: input.scoring(live.filter((row) => row.status === 'approved').length),
          currentRevisionId: input.current?.id ?? null,
          currentConfig: input.current,
          nextConfig: input.config,
          live,
          rounds,
          incompatible: refusals,
        }),
      }
    })

  return {
    strandingUnder,
    standingUnder,
    strandingIssues,
    impactUnder,
  }
}

export type StrandingReading = ReturnType<typeof makeStranding>
