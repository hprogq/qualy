/**
 * A question tried out before anybody is asked it.
 *
 * Whoever composes a question fills in a few records the way a participant
 * and a reviewer would, and is told what each would come to and what they
 * would add up to together. The same decoder, the same determination
 * contract, the same arithmetic and the same fold an account is computed
 * by, over a plan compiled for the occasion: nothing here is a second,
 * kinder reading, and nothing is written.
 */

import { Effect } from 'effect'
import { ScoringUnavailable } from '../errors.ts'
import type { ItemPayloadInvalid, ScoringRuntimeCatalog } from '../plugin.ts'
import { formatAmount } from '../scoring/builtins.ts'
import { calcParticipant, type ScoringCatalogs } from '../scoring/calc.ts'
import { evaluateRecognition } from '../scoring/evaluate.ts'
import {
  countEvaluation,
  defectAt,
  mapRuntimeFailure,
  type FailureSite,
} from '../scoring/failure-boundary.ts'
import { frozenCalculatorOf } from '../scoring/plan.ts'
import {
  canonicalRecognition,
  judgeRecognition,
  seedFromEvidence,
  type RecognitionIssue,
  type RecognitionValues,
} from '../scoring/recognition.ts'

/** one record made up for the trial */
export interface TrialRecord {
  /** what a participant would file */
  readonly payload: unknown
  /**
   * What a reviewer would determine, where it differs from what the filing
   * pre-fills. A null says the pre-filled value was cleared.
   */
  readonly recognition: RecognitionValues
}

export interface TriedRecord {
  /** what the form would send back; the score is still worked out */
  readonly issues: readonly { readonly field: string; readonly reason: string }[]
  /** the determination in force: pre-filled from the filing, then what was given */
  readonly recognition: RecognitionValues
  /** what keeps the determination from being complete */
  readonly unresolved: readonly RecognitionIssue[]
  /** what this record is worth by itself; null until it is determined, or refused */
  readonly amount: string | null
  /** what it adds once the records are taken together */
  readonly counted: string | null
  /** the rule's own words, where the rule refuses these values */
  readonly refusal: string | null
  /** the rule could not compute an amount for these values */
  readonly failed: boolean
}

export interface Trial {
  readonly records: readonly TriedRecord[]
  /** the records together, before the limits of the section they count in */
  readonly total: string | null
}

/** what one determination comes to, scaled the way the arithmetic holds amounts */
interface Worth {
  readonly amount: bigint | null
  readonly refusal: string | null
  readonly failed: boolean
}

const NOTHING: Worth = { amount: null, refusal: null, failed: false }

const TRIAL = 'trial'

export const tryRecords = (
  runtime: ScoringRuntimeCatalog['Service'],
  input: {
    readonly site: FailureSite
    readonly catalogs: ScoringCatalogs
    readonly materialRange: { readonly start: string; readonly end: string }
    /** whether the question is granted to everybody, with nothing to file */
    readonly granted: boolean
    readonly decode: (payload: unknown) => Effect.Effect<unknown, ItemPayloadInvalid>
    readonly records: readonly TrialRecord[]
  },
): Effect.Effect<Trial, ScoringUnavailable> =>
  Effect.gen(function* () {
    const { site, granted } = input
    const { plan } = site
    const prepared = yield* runtime
      .prepare(plan.calculator.ref, frozenCalculatorOf(plan), {
        tenantId: site.tenantId,
        batchId: site.batchId,
      })
      .pipe(Effect.catch((error) => mapRuntimeFailure('impact-candidate', site, error)))

    const worth = (recognition: RecognitionValues): Effect.Effect<Worth, ScoringUnavailable> =>
      evaluateRecognition(prepared, { itemId: site.itemId, plan, recognition }).pipe(
        countEvaluation('trial'),
        Effect.map(({ amount }): Worth => ({ ...NOTHING, amount })),
        Effect.catch((error): Effect.Effect<Worth, ScoringUnavailable> => {
          switch (error.kind) {
            case 'refusal':
              return Effect.succeed({ ...NOTHING, refusal: error.reason })
            case 'execution':
              return Effect.succeed({ ...NOTHING, failed: true })
            case 'unavailable':
              return Effect.fail(new ScoringUnavailable())
            default:
              return defectAt(site, error)
          }
        }),
      )

    const tryOne = (record: TrialRecord) =>
      Effect.gen(function* () {
        const issues = granted
          ? []
          : yield* Effect.match(input.decode(record.payload), {
              onSuccess: (): ItemPayloadInvalid['issues'] => [],
              onFailure: (error) => error.issues,
            })
        const recognition: Record<string, unknown> = {
          ...seedFromEvidence(plan, record.payload),
          ...record.recognition,
        }
        for (const [id, value] of Object.entries(recognition)) {
          if (value === null) delete recognition[id]
        }
        const unresolved = judgeRecognition(
          plan.recognitionSchemas,
          recognition,
          input.materialRange,
        )
        const outcome =
          unresolved.length > 0
            ? NOTHING
            : yield* worth(canonicalRecognition(plan.recognitionSchemas, recognition))
        return { issues, recognition, unresolved, ...outcome }
      })

    const tried = yield* Effect.forEach(
      granted ? [{ payload: {}, recognition: {} }] : input.records,
      tryOne,
      { concurrency: 4 },
    )

    // the ledger's own fold, over a section with no limits of its own
    const worked = tried.flatMap((one, index) =>
      one.amount === null ? [] : [{ index, amount: one.amount }],
    )
    const base = {
      id: site.itemId,
      title: '',
      scoreGroupId: TRIAL,
      sortOrder: 0,
      createdAt: 0,
      calculatorRef: plan.calculator.ref,
      aggregator: plan.aggregator,
    }
    const account = calcParticipant(input.catalogs, {
      groups: [{ id: TRIAL, parentGroupId: null, name: '', cap: null, floor: null, sortOrder: 0 }],
      items: granted
        ? worked.map(({ amount }) => ({ ...base, standing: 'granted', derivedAmount: amount }))
        : [{ ...base, standing: 'scored' }],
      entries: granted
        ? []
        : worked.map(({ index, amount }) => ({
            id: String(index),
            itemId: site.itemId,
            revisionId: null,
            createdAt: index,
            standing: 'counted',
            amount,
            recognitionId: String(index),
          })),
    })
    const counted = new Map(
      account.lines.map((line) => [granted ? '0' : line.provenance?.entryId, line.value]),
    )
    return {
      records: tried.map((one, index) => ({
        ...one,
        amount: one.amount === null ? null : formatAmount(one.amount),
        counted: one.amount === null ? null : (counted.get(String(index)) ?? null),
      })),
      total: worked.length === 0 ? null : account.total,
    }
  })
