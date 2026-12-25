import { describe, expect, it } from 'vitest'
import type { HistoryDto } from '../src/client/claims/sheet/trail.ts'
import { historyAt } from '../src/client/kept/history-at.ts'

// The way of a claim up to a moment: whatever came later is not in it, and a
// round that ended later is told as it stood.

const at = (day: number) => new Date(Date.UTC(2026, 2, day)).toISOString()
const MOMENT = Date.UTC(2026, 2, 10)

const history = (over: Partial<HistoryDto>): HistoryDto =>
  ({
    rounds: [],
    events: [],
    revisions: [],
    recognitions: [],
    reviewersShown: false,
    ...over,
  }) as unknown as HistoryDto

const step = (id: string, state: string, when: string | null) => ({
  id,
  label: id,
  state,
  at: when,
  route: 'normal',
})

const round = (over: Record<string, unknown>) => ({
  id: 'round-1',
  roundNo: 1,
  origin: 'initial',
  state: 'completed',
  outcome: 'approved',
  effect: 'approved',
  submittedAt: at(2),
  completedAt: at(12),
  expectedAt: at(13),
  waitingSince: null,
  steps: [step('one', 'done', at(4)), step('two', 'done', at(12))],
  events: [
    { id: 'e1', kind: 'submitted', at: at(2) },
    { id: 'e2', kind: 'approved', at: at(4) },
    { id: 'e3', kind: 'approved', at: at(12) },
  ],
  supplements: [],
  ...over,
})

describe('the way of a claim up to a moment', () => {
  it('leaves out what was written, said and decided after it', () => {
    const kept = historyAt(
      history({
        revisions: [
          { id: 'v1', createdAt: at(2) },
          { id: 'v2', createdAt: at(11) },
        ] as never,
        recognitions: [
          { id: 'r1', createdAt: at(5) },
          { id: 'r2', createdAt: at(12) },
        ] as never,
        events: [
          { id: 'a', kind: 'administrative-record', at: at(3) },
          { id: 'b', kind: 'voided', at: at(20) },
        ] as never,
        rounds: [
          round({ id: 'before', completedAt: at(4) }),
          round({ id: 'after', roundNo: 2, submittedAt: at(15) }),
        ] as never,
      }),
      MOMENT,
    )
    expect(kept.revisions.map(({ id }) => id)).toEqual(['v1'])
    expect(kept.recognitions?.map(({ id }) => id)).toEqual(['r1'])
    expect(kept.events.map(({ kind }) => kind)).toEqual(['administrative-record'])
    expect(kept.rounds.map(({ id }) => id)).toEqual(['before'])
  })

  it('tells a round that ended later as it stood: one step done, the next at it', () => {
    const [kept] = historyAt(
      history({
        rounds: [
          round({
            steps: [
              step('one', 'done', at(4)),
              step('two', 'done', at(12)),
              step('three', 'done', at(12)),
            ],
          }),
        ] as never,
      }),
      MOMENT,
    ).rounds
    expect(kept).toMatchObject({
      state: 'active',
      outcome: null,
      completedAt: null,
      expectedAt: null,
      // it has waited since the step before it was done
      waitingSince: at(4),
    })
    expect(kept!.steps.map(({ state }) => state)).toEqual(['done', 'current', 'ahead'])
    expect(kept!.events.map(({ id }) => id)).toEqual(['e1', 'e2'])
  })

  it('has it waiting since it was handed in where no step was done by then', () => {
    const [kept] = historyAt(
      history({ rounds: [round({ steps: [step('one', 'done', at(12))] })] as never }),
      MOMENT,
    ).rounds
    expect(kept!.waitingSince).toBe(at(2))
    expect(kept!.steps.map(({ state }) => state)).toEqual(['current'])
  })

  it('shows what was asked for as still open where the answer came later', () => {
    const asked = (id: string, over: Record<string, unknown>) => ({
      id,
      status: 'answered',
      requestedAt: at(3),
      answeredAt: at(4),
      cancelledAt: null,
      response: { payload: {}, attachments: [], respondedAt: at(4) },
      ...over,
    })
    const [kept] = historyAt(
      history({
        rounds: [
          round({
            supplements: [
              asked('in-time', {}),
              asked('later', { answeredAt: at(11) }),
              asked('not-yet', { requestedAt: at(11) }),
            ],
          }),
        ] as never,
      }),
      MOMENT,
    ).rounds
    expect(
      kept!.supplements.map(({ id, status, response }) => [id, status, response === null]),
    ).toEqual([
      ['in-time', 'answered', false],
      ['later', 'open', true],
    ])
  })
})
