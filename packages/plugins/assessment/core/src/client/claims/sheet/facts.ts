import type { SupportedLocale } from '@qualy/i18n-contract'
import type { When } from '@qualy/web-runtime/when'
import { recordedOnly } from '../../entry/model.ts'
import { requiredOf } from '../../../entry/required.ts'
import { byOffice, type Claim, dueOf } from '../model.ts'
import { points, spanWord, stepWord } from '../words.ts'
import type { SheetFact } from './ClaimSheet.tsx'
import type { HistoryDto } from './trail.ts'
import { latestRoundOf } from './trail.ts'
import * as m from '#messages'

// The few figures at the head of a claim: what it counts for and when that
// was decided, how long it has waited and may still wait, or how long its
// owner has left.

const HOUR = 3_600_000
/** less than this left is said louder */
export const SOON = 24 * HOUR

export const factsOf = (
  claim: Claim,
  history: HistoryDto | undefined,
  read: {
    readonly now: number
    readonly when: When
    readonly locale: SupportedLocale
    /** until when a draft may be handed in; null where nobody has said, undefined where it no longer can be */
    readonly closesAt: number | null | undefined
  },
): readonly SheetFact[] => {
  const { entry, item, state } = claim
  const { now, when } = read
  const round = history === undefined ? undefined : latestRoundOf(history)
  const fact = (name: string, value: string | null, tone?: SheetFact['tone']): SheetFact[] =>
    value === null ? [] : [{ name, value, ...(tone === undefined ? {} : { tone }) }]
  switch (state) {
    case 'todo': {
      const due = dueOf(entry)
      if (due === null) {
        const asked = entry.supplement?.requestedAt ?? entry.refusal?.at ?? null
        return fact(m.claims_factAsked(), asked === null ? null : when.moment(Date.parse(asked)))
      }
      return [
        ...fact(m.claims_factLeft(), spanWord(due - now), due - now < SOON ? 'due' : undefined),
        ...fact(m.claims_factDue(), when.until(due)),
      ]
    }
    case 'draft': {
      const { total, missing } = requiredOf(item.currentRevision?.formConfig, {
        formConfig:
          history?.revisions.find((one) => one.id === entry.currentRevision?.id)?.formConfig ??
          item.currentRevision?.formConfig,
        payload: entry.currentRevision?.payload,
      })
      return [
        ...fact(
          m.claims_factRequired(),
          total === 0 ? null : m.claims_place({ at: total - missing.length, of: total }),
        ),
        ...fact(
          m.claims_factCloses(),
          read.closesAt == null ? null : when.until(read.closesAt),
          read.closesAt != null && read.closesAt - now < SOON ? 'due' : undefined,
        ),
      ]
    }
    case 'review': {
      const waiting = round?.waitingSince ?? claim.course?.waitingSince ?? null
      const expected = round?.expectedAt ?? claim.course?.expectedAt ?? null
      return [
        ...fact(
          m.claims_factWaited(),
          waiting === null ? null : spanWord(now - Date.parse(waiting)),
        ),
        ...fact(m.claims_factExpected(), expected === null ? null : when.day(Date.parse(expected))),
      ]
    }
    case 'refused':
      return [
        ...fact(m.claims_factScore(), m.claims_countsNot()),
        ...settledFacts(claim, round, when),
      ]
    case 'settled': {
      const worth = claim.worth
      const score = fact(
        m.claims_factScore(),
        worth === null ? m.claims_countsNot() : points(worth),
        worth !== null && Number(worth) < 0 ? 'less' : undefined,
      )
      return byOffice(entry) || recordedOnly(item)
        ? [
            ...score,
            ...fact(
              m.claims_factDetermined(),
              entry.recognition === null
                ? null
                : when.moment(Date.parse(entry.recognition.createdAt)),
            ),
          ]
        : [...score, ...settledFacts(claim, round, when)]
    }
    default:
      return []
  }
}

/** when it was decided, and how long that took */
const settledFacts = (
  claim: Claim,
  round: HistoryDto['rounds'][number] | undefined,
  when: When,
): readonly SheetFact[] => {
  const ended = round?.completedAt ?? claim.entry.recognition?.createdAt ?? claim.entry.refusal?.at
  if (ended == null) return []
  const at = Date.parse(ended)
  return [
    { name: m.claims_factEnded(), value: when.moment(at) },
    ...(round?.completedAt == null
      ? []
      : [
          {
            name: m.claims_factTook(),
            value: spanWord(at - Date.parse(round.submittedAt)),
          },
        ]),
  ]
}

/** how a claim stands, in the words its owner and the office both read */
export const stateWordOf = (
  claim: Claim,
  history: HistoryDto | undefined,
  listed: (items: readonly string[]) => string,
): string => {
  const { entry, item, state } = claim
  switch (state) {
    case 'todo':
      return (entry.supplement !== null ? m.claims_stateAsked : m.claims_stateReturned)()
    case 'draft':
      return m.claims_stateDraft()
    case 'review': {
      const round = history === undefined ? undefined : latestRoundOf(history)
      const step = round?.steps.find((one) => one.state === 'current') ?? claim.course?.step ?? null
      if (step === null) return m.claims_stateReview()
      const at = m.claims_stateAt({ step: stepWord(step, listed) })
      const origin = entry.openRound?.origin
      return origin === 'appeal'
        ? m.claims_stateContested({ at })
        : origin === 'reopen'
          ? m.claims_stateReopened({ at })
          : at
    }
    case 'refused':
      return m.claims_stateRefused()
    case 'settled':
      return (byOffice(entry) ? m.claims_stateRecorded : m.claims_statePassed)()
    default:
      return (
        byOffice(entry)
          ? m.claims_actRevoked
          : item.status === 'voided'
            ? m.claims_actItemVoided
            : m.claims_stateGivenUp
      )()
  }
}
