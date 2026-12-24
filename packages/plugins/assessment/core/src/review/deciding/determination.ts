import { Effect } from 'effect'
import { EntryPayloadInvalid, ReviewConflict } from '../../errors.ts'
import { itemOf, revisionOf } from '../../item/db.ts'
import { probeIdentity, ProbeNeeded } from '../../scoring/failure-boundary.ts'
import type { ScoringPlan } from '../../scoring/plan.ts'
import { readScoringPlan } from '../../scoring/read-plan.ts'
import { currentRecognitionOf } from '../../scoring/recognition-db.ts'
import {
  canonicalRecognition,
  contradicted,
  judgeRecognition,
  recognitionHash,
  type RecognitionValues,
} from '../../scoring/recognition.ts'
import { refuse, type ReviewDeps } from '../deps.ts'
import type { ReviewDetail } from '../detail.ts'
import type { ReviewDecisionInput } from '../views.ts'
import type { DecisionSite } from './site.ts'

// What a word determines, under what, and the proof that the question can
// still count it.

/** what a claim was determined as, by one judge or by a sitting */
export interface Determined {
  readonly values: RecognitionValues
  readonly hash: string
  /** why it is not what was determined before, or what was filed */
  readonly reason: string | null
}

export interface Determining {
  /** the version of the question the round determines under */
  readonly contract: NonNullable<Effect.Success<ReturnType<typeof revisionOf>>>
  readonly plan: ScoringPlan
  /** what the round is standing on: what its judge was shown */
  readonly seed: RecognitionValues
  /** what this word determines; null for one that determines nothing */
  readonly determined: Determined | null
}

/** where a determination is wrong, in the words of the form it was made on */
export const determinationIssues = (judged: ReturnType<typeof judgeRecognition>) =>
  judged.map((issue) => ({
    field: issue.recognitionId === '' ? 'recognition' : `recognition.${issue.recognitionId}`,
    reason: issue.reason,
  }))

export const makeDetermining =
  (deps: ReviewDeps, { recognitionSeed }: ReviewDetail) =>
  ({ tenantId, instanceId, action, row }: DecisionSite, input: ReviewDecisionInput) =>
    Effect.gen(function* () {
      // What this round determines under, and what it is standing on
      // now. The contract is the one frozen when the round opened -
      // not today's - so an administrator saving the question
      // mid-round cannot change what a reviewer is being asked.
      const contract = yield* revisionOf(tenantId, row.recognitionRevisionId)
      if (contract === null) return yield* refuse(action, 'chain-unreadable')
      const plan = yield* Effect.orDie(readScoringPlan(contract))
      const seed = yield* recognitionSeed(tenantId, instanceId, plan, row)

      // a refusal or a referral determines nothing: "I cannot tell"
      // is a legitimate thing for a reviewer to say, and forcing a
      // determination out of it would put words in their mouth
      if (action !== 'approve' && input.recognition !== undefined) {
        return yield* new EntryPayloadInvalid({
          issues: [{ field: 'recognition', reason: 'not-allowed' }],
        })
      }
      let determined: Determined | null = null
      if (action === 'approve') {
        // A determination is made, never assumed. The seed is what
        // the reviewer was SHOWN - a pre-fill and the baseline for
        // "did they change anything" - and a request that says only
        // "approve" has not confirmed it: an old client or a screen
        // that failed to render the form would otherwise have the
        // system record the filing's defaults as words this reviewer
        // never said, against their name, into the score. Only a
        // contract that asks for nothing may be answered by omission,
        // because {} is its complete answer rather than anybody's
        // guess.
        if (input.recognition === undefined && Object.keys(plan.recognitionSchemas).length > 0) {
          return yield* new EntryPayloadInvalid({
            issues: [{ field: 'recognition', reason: 'required' }],
          })
        }
        // Judged raw, canonicalized after. The wire hands over an
        // unknown - the judge is what earns it the right to be treated
        // as a determination at all, and canonicalizing first would
        // hand `null` and friends to code that assumes an object,
        // turning a malformed request into a defect instead of the
        // refusal already written for it.
        const offered: unknown = input.recognition === undefined ? {} : input.recognition.values
        const wrong = judgeRecognition(
          plan.recognitionSchemas,
          offered,
          deps.parseRange(row.batchMaterialRange),
        )
        if (wrong.length > 0) {
          return yield* new EntryPayloadInvalid({
            issues: determinationIssues(wrong),
          })
        }
        const candidate = canonicalRecognition(
          plan.recognitionSchemas,
          offered as RecognitionValues,
        )
        // Contradicting what was already determined is a decision of
        // its own, and one the next reader is owed an explanation for.
        // Filling in a fact that had none is not: a reviewer-only
        // field reaches the first reader empty by design, and asking
        // them to justify writing it would be asking them to justify
        // doing their job.
        const changed = contradicted(seed, candidate).length > 0
        const given = input.recognition?.reason?.trim() ?? ''
        if (changed && given === '') {
          return yield* new EntryPayloadInvalid({
            issues: [{ field: 'recognition.reason', reason: 'required' }],
          })
        }
        determined = {
          values: candidate,
          hash: recognitionHash(candidate),
          reason: given === '' ? null : given,
        }
      }
      return { contract, plan, seed, determined } satisfies Determining
    })

/**
 * Asks for the proof a determination needs before it is written, unless this
 * run already carries it.
 *
 * Scored by the question as it stands TODAY, not by the contract the round
 * opened under: an approved claim is counted by the current plan, so that is
 * the arithmetic that has to accept it. The identity names every fact the
 * proof rests on; a second run whose facts have moved asks again, and the
 * caller reads that as the round having moved.
 */
export const proving =
  (
    deps: ReviewDeps,
    { tenantId, row }: DecisionSite,
    { contract, plan }: Determining,
    /** the identity this run carries a proof for */
    proven: string | null,
  ) =>
  (
    point: 'terminal' | 'first-ballot' | 'resolution',
    values: RecognitionValues,
    extra: Record<string, unknown> = {},
  ) =>
    Effect.gen(function* () {
      const question = yield* itemOf(tenantId, row.itemId)
      const current =
        question === null || question.currentRevisionId === null
          ? null
          : yield* revisionOf(tenantId, question.currentRevisionId)
      if (current === null) return yield* new ReviewConflict()
      const livePlan =
        current.id === contract.id ? plan : yield* Effect.orDie(readScoringPlan(current))
      // The contract says what this round may be asked; today's
      // question says what it still admits (§32.84 ⑤). A value
      // narrowed away since the round opened - an option switched
      // off, a bound pulled in - is refused here, where it would
      // become a fact: the arithmetic may well still read it,
      // because a narrowing leaves the calculator alone.
      if (current.id !== contract.id) {
        const narrowed = judgeRecognition(
          livePlan.recognitionSchemas,
          values,
          deps.parseRange(row.batchMaterialRange),
        )
        if (narrowed.length > 0) {
          return yield* new EntryPayloadInvalid({
            issues: determinationIssues(narrowed),
          })
        }
      }
      const standing = yield* currentRecognitionOf(tenantId, row.entryId)
      const identity = probeIdentity({
        point,
        revisionId: current.id,
        planHash: livePlan.planHash,
        state: row.state,
        route: row.currentRoute,
        stageId: row.currentStageId,
        standing: standing?.id ?? null,
        recognition: recognitionHash(values),
        ...extra,
      })
      if (proven === identity) return
      return yield* new ProbeNeeded({
        probe: {
          identity,
          revisionId: current.id,
          tenantId,
          batchId: row.batchId,
          itemId: row.itemId,
          plan: livePlan,
          recognition: values,
        },
      })
    })
