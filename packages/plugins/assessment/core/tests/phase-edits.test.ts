import { describe, expect, it } from 'vitest'
import {
  applyToPlan,
  reviewInsertion,
  reviewPlan,
  reviewPlanEdit,
} from '../src/phase/engine/edits.ts'
import { normalizePlan } from '../src/phase/engine/queue.ts'
import { phase, T } from './support/plan.ts'

// What a phase is may be edited, and the part of a plan that has promised
// nothing yet; when phases run is arranged (phase-arrangement.test.ts).

const NOW = T('2026-09-05T12:00:00Z')

/** entered · scheduled · unscheduled, one of each */
const plan = () =>
  normalizePlan([
    phase({ ordinal: 0, displayName: 'Entry', actualEntryAt: T('2026-09-01T00:00:00Z') }),
    phase({ ordinal: 1, displayName: 'Review', plannedEntryAt: T('2026-09-20T00:00:00Z') }),
    phase({ ordinal: 2, displayName: 'Publication' }),
    phase({ ordinal: 3, displayName: 'Appeal' }),
  ])

const reasons = (review: { refusals: readonly { reason: string }[] }) =>
  review.refusals.map((refusal) => refusal.reason)

describe('what a phase is', () => {
  it('needs a name, and takes prose at any time', () => {
    expect(
      reasons(reviewPlanEdit(plan(), NOW, { kind: 'rename', phaseId: 'p2', displayName: '  ' })),
    ).toEqual(['display-name-blank'])
    expect(
      reasons(
        reviewPlanEdit(plan(), NOW, { kind: 'describe', phaseId: 'p0', description: 'ran first' }),
      ),
    ).toEqual([])
  })

  it('opens only codes the gate governs, and warns about a door with no exit', () => {
    expect(
      reasons(
        reviewPlanEdit(plan(), NOW, {
          kind: 'set-profile',
          phaseId: 'p2',
          permissionProfile: ['assessment.batch.manage'],
        }),
      ),
    ).toEqual(['profile-code-not-gated'])
    const proxy = reviewPlanEdit(plan(), NOW, {
      kind: 'set-profile',
      phaseId: 'p2',
      permissionProfile: ['assessment.entry.proxy'],
    })
    expect(proxy.warnings.map((warning) => warning.reason)).toEqual(['proxy-without-submit'])
  })

  it('leaves an ended phase profile alone: it records what that phase allowed', () => {
    expect(
      reasons(
        reviewPlanEdit(plan(), NOW, {
          kind: 'set-profile',
          phaseId: 'p0',
          permissionProfile: [],
        }),
      ),
    ).toEqual([])
  })
})

describe('changing the structure', () => {
  const spec = { phaseKey: 'supplementary', displayName: 'Supplementary entry' }

  it('inserts only where nothing has been promised', () => {
    expect(reasons(reviewInsertion(plan(), NOW, 2, spec))).toEqual([])
    expect(reasons(reviewInsertion(plan(), NOW, 4, spec))).toEqual([])
    // p1 already carries a time; the queue behind it has been announced
    expect(reasons(reviewInsertion(plan(), NOW, 1, spec))).toEqual(['scheduled-phase-immutable'])
    // and nothing goes in front of what is already running
    expect(reasons(reviewInsertion(plan(), NOW, 0, spec))).toEqual([
      'insert-not-after-current',
      'scheduled-phase-immutable',
    ])
  })

  it('reviews a whole submitted plan as structure alone', () => {
    const review = reviewPlan([
      { phaseKey: 'a', displayName: 'A' },
      { phaseKey: 'b', displayName: '  ' },
    ])
    expect(review.refusals).toEqual([{ reason: 'display-name-blank', phaseId: null, index: 1 }])
  })
})

describe('applying an accepted edit', () => {
  it('writes only the phase it names', () => {
    const before = plan()
    const after = applyToPlan(before, { kind: 'describe', phaseId: 'p2', description: 'S1' })
    expect(after[2]!.description).toBe('S1')
    // every other row comes through by identity, not by copy: the assertion
    // here used to compare a value with itself through a ternary whose two
    // branches were the same expression, which no change could have failed
    expect(after[0]).toBe(before[0])
    expect(after[1]).toBe(before[1])
    expect(after.map((row) => row.displayName)).toEqual(before.map((row) => row.displayName))
  })
})
