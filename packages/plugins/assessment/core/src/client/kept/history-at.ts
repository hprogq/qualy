import type { HistoryDto } from '../claims/sheet/trail.ts'

// The way of a claim up to a moment: what was written, said and decided by
// then. A round that was still going on is told as it stood, without what
// came of it later.

export const historyAt = (history: HistoryDto, at: number): HistoryDto => {
  const by = (when: string | null) => when !== null && Date.parse(when) <= at
  return {
    ...history,
    revisions: history.revisions.filter(({ createdAt }) => by(createdAt)),
    recognitions: (history.recognitions ?? []).filter(({ createdAt }) => by(createdAt)),
    events: history.events.filter((event) => by(event.at)),
    rounds: history.rounds
      .filter(({ submittedAt }) => by(submittedAt))
      .map((round) => {
        const events = round.events.filter((event) => by(event.at))
        const supplements = round.supplements
          .filter(({ requestedAt }) => by(requestedAt))
          .map((ask) =>
            by(ask.answeredAt) || by(ask.cancelledAt)
              ? ask
              : { ...ask, status: 'open' as const, response: null, answeredAt: null },
          )
        if (by(round.completedAt)) return { ...round, events, supplements }
        let stands = false
        const steps = round.steps.map((step) => {
          if (step.state === 'done' && by(step.at)) return step
          const state = stands ? ('ahead' as const) : ('current' as const)
          stands = true
          return { ...step, state, at: null }
        })
        return {
          ...round,
          state: 'active',
          outcome: null,
          effect: null,
          completedAt: null,
          expectedAt: null,
          waitingSince: steps.findLast(({ state }) => state === 'done')?.at ?? round.submittedAt,
          steps,
          events,
          supplements,
        }
      }),
  }
}
