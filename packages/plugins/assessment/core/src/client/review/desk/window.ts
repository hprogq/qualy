import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../../api.ts'
import { useWhen } from '../../batch/when.ts'
import { spanWord } from '../../claims/words.ts'
import { type ReviewWindow, reviewWindowOf } from '../review-window.ts'
import * as m from '#messages'

/** the round's plan, as far as judging goes by it */
export const useTimetable = (
  batchId: string,
): {
  /** how long judging stays open, or when it opens */
  readonly window: ReviewWindow
  /** whether everybody may hand in a claim on a question now */
  readonly takes: (itemId: string) => boolean
} => {
  const query = useApiQuery(assessmentApi)
  const { data } = useQuery({
    ...query.assessment.getTimeline.queryOptions({ params: { batchId } }),
    staleTime: 30_000,
  })
  const here = data?.timeline.find((stage) => stage.status === 'current')
  return {
    window: data === undefined ? { kind: 'none' } : reviewWindowOf(data.timeline),
    takes: (itemId) =>
      here?.submitting === true &&
      !here.scope.participantsLimited &&
      (here.scope.items === null || here.scope.items.some((item) => item.id === itemId)),
  }
}

export const useReviewWindow = (batchId: string): ReviewWindow => useTimetable(batchId).window

/** the end of it beside the name of the page, and how long that is off */
export const useWindowNote = (window: ReviewWindow, now: number): string | undefined => {
  const when = useWhen()
  switch (window.kind) {
    case 'closes':
      return window.at <= now
        ? undefined
        : m.queue_closes({ at: when.until(window.at), left: spanWord(window.at - now) })
    case 'closes-with':
      return m.queue_closesWith({ phase: window.endStage })
    default:
      return undefined
  }
}

/** why nothing waits while judging is shut, and when it opens */
export const useShutWords = (window: ReviewWindow): string => {
  const when = useWhen()
  switch (window.kind) {
    case 'opens':
      return m.queue_opens({ at: when.moment(window.at) })
    case 'opens-with':
      return m.queue_opensWith({ phase: window.opener })
    case 'none':
      return m.queue_neverOpens()
    default:
      return m.queue_ended()
  }
}
