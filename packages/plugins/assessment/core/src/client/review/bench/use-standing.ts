import { useList } from '@qualy/web-i18n'
import { useWhen } from '@qualy/web-runtime/when'
import type { ReviewWindow } from '../review-window.ts'
import type { ReviewDto } from '../dto.ts'
import { useShutWords } from '../desk/window.ts'
import { standingAt, stageWord } from './route.ts'
import * as m from '#messages'

/** how a claim stands, for a reader who has nothing to decide on it now */
export const useStandingWords = (review: ReviewDto, window: ReviewWindow): string => {
  const when = useWhen()
  const listed = useList()
  const shut = useShutWords(window)
  switch (review.state) {
    case 'awaiting_supplement': {
      const due = review.supplements.find((ask) => ask.status === 'open')?.dueAt ?? null
      return due === null
        ? m.bench_saysAwaiting({ who: review.participantName })
        : m.bench_saysAwaitingUntil({
            who: review.participantName,
            at: when.until(Date.parse(due)),
          })
    }
    case 'completed':
      return review.outcome === 'approved'
        ? m.bench_saysPassed()
        : review.outcome === 'rejected'
          ? m.bench_saysRefused()
          : m.bench_saysOver()
    default: {
      const judging =
        window.kind === 'closes' || window.kind === 'closes-with' || window.kind === 'stays-open'
      const here = standingAt(review)
      return !judging
        ? shut
        : here === undefined
          ? m.bench_stateReview()
          : m.bench_saysElsewhere({ step: stageWord(here, listed) })
    }
  }
}
