import { describe, expect, it } from 'vitest'
import { type ArrangedPhase, reviewArrangement } from '../src/phase/engine/arrangement.ts'
import { normalizePlan } from '../src/phase/engine/queue.ts'
import { phase, T } from './support/plan.ts'

// Whatever has not begun may stand in any order and at any time, as long as
// what comes of it is a plan: what has begun stays as it is, times go forward,
// and behind a phase without one no other has one either.

const NOW = T('2026-09-05T12:00:00Z')
const on = (day: number) => T(`2026-09-${String(day).padStart(2, '0')}T00:00:00Z`)

/** one running, two with a time, two without */
const plan = normalizePlan([
  phase({ ordinal: 0, actualEntryAt: on(1) }),
  phase({ ordinal: 1, plannedEntryAt: on(10) }),
  phase({ ordinal: 2, plannedEntryAt: on(20) }),
  phase({ ordinal: 3 }),
  phase({ ordinal: 4 }),
])

const at = (id: string, day: number | null): ArrangedPhase => ({
  id,
  plannedEntryAt: day === null ? null : on(day),
})
const refused = (...next: readonly ArrangedPhase[]) =>
  reviewArrangement(plan, NOW, next).refusals.map(({ reason, phaseId }) => [reason, phaseId])

describe('arranging what has not begun', () => {
  it('takes what is already so', () => {
    expect(refused(at('p1', 10), at('p2', 20), at('p3', null), at('p4', null))).toEqual([])
  })

  it('lets phases change places, go away and move in time', () => {
    expect(refused(at('p2', 10), at('p1', 15), at('p3', 18), at('p4', null))).toEqual([])
    expect(refused(at('p2', 6))).toEqual([])
    expect(refused()).toEqual([])
  })

  it('lets one stand between two that have a time', () => {
    const added = {
      add: { displayName: 'Supplement', permissionProfile: ['assessment.entry.create'] },
      plannedEntryAt: on(12),
    }
    expect(refused(at('p1', 10), added, at('p2', 20))).toEqual([])
  })

  it('refuses a time that is over, or not after the phase before', () => {
    expect(refused(at('p1', 4))).toEqual([['planned-not-in-future', 'p1']])
    expect(refused(at('p1', 12), at('p2', 12))).toEqual([['planned-out-of-order', 'p2']])
    // the running phase is before all of them
    expect(refused(at('p1', 1))).toEqual([
      ['planned-not-in-future', 'p1'],
      ['planned-out-of-order', 'p1'],
    ])
  })

  it('refuses a time behind a phase without one', () => {
    expect(refused(at('p1', null), at('p2', 20))).toEqual([['schedule-out-of-order', 'p2']])
    expect(refused(at('p1', 10), at('p3', null), at('p2', 20))).toEqual([
      ['schedule-out-of-order', 'p2'],
    ])
  })

  it('refuses one that has begun, one named twice and one there is not', () => {
    expect(refused(at('p0', 10))).toEqual([['phase-already-entered', 'p0']])
    expect(refused(at('p1', 10), at('p1', 12))).toEqual([['phase-duplicated', 'p1']])
    expect(refused(at('p9', null))).toEqual([['phase-not-found', 'p9']])
  })

  it('holds one the clock let begin for begun, written down or not', () => {
    const late = T('2026-09-10T00:00:01Z')
    expect(
      reviewArrangement(plan, late, [at('p1', 11)]).refusals.map(({ reason }) => reason),
    ).toEqual(['phase-already-entered'])
  })

  it('asks of a new one what is asked of any', () => {
    const nameless = { add: { displayName: '  ' }, plannedEntryAt: null }
    const wide = {
      add: { displayName: 'A', permissionProfile: ['assessment.batch.manage'] },
      plannedEntryAt: null,
    }
    expect(refused(nameless, wide)).toEqual([
      ['display-name-blank', null],
      ['profile-code-not-gated', null],
    ])
    const proxy = reviewArrangement(plan, NOW, [
      {
        add: { displayName: 'A', permissionProfile: ['assessment.entry.proxy'] },
        plannedEntryAt: null,
      },
    ])
    expect(proxy.warnings.map(({ reason }) => reason)).toEqual(['proxy-without-submit'])
  })
})
