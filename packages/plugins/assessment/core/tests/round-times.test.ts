import { describe, expect, it } from 'vitest'
import type { FlowStage } from '../src/client/batch/flow.ts'
import { actsOf, kindOfLeft, standingOf, windowsOf } from '../src/client/times/acts.ts'
import { placed, scaleOf } from '../src/client/times/scale.ts'
import type { PhaseGatedCode } from '../src/permission-codes.ts'

const DAY = 86_400_000
const at = (day: number) => Date.UTC(2026, 11, day)

const CREATE = 'assessment.entry.create'
const SUBMIT = 'assessment.entry.submit'
const ABANDON = 'assessment.entry.abandon'
const APPEAL = 'assessment.entry.appeal'

const round = (
  now: number,
  stages: readonly {
    from: number | null
    opens: readonly PhaseGatedCode[]
    only?: readonly string[]
    people?: boolean
  }[],
): readonly FlowStage[] => {
  const current = stages.findLastIndex((one) => one.from !== null && one.from <= now)
  return stages.map((one, index) => ({
    id: String(index),
    name: `阶段${String(index + 1)}`,
    status: index < current ? 'ended' : index === current ? 'current' : 'future',
    description: '',
    note: '',
    operations: one.opens,
    at: one.from,
    until: stages[index + 1]?.from ?? null,
    onlyItems: one.only ?? null,
    somePeople: one.people !== undefined,
    forReader: one.people ?? null,
  }))
}

/** claims written first, handed in later, and both once more for a few items */
const apart = (now: number) =>
  round(now, [
    { from: at(1), opens: [CREATE, SUBMIT, ABANDON] },
    { from: at(8), opens: [SUBMIT, ABANDON] },
    { from: at(12), opens: [ABANDON] },
    { from: at(16), opens: [CREATE, SUBMIT, ABANDON], only: ['学科竞赛'] },
    { from: at(18), opens: [APPEAL] },
    { from: at(20), opens: [] },
  ])

describe('when an act may be done', () => {
  it('runs on through the stages that open it one after another, and stops where one does not', () => {
    expect(windowsOf(SUBMIT, apart(at(3)))).toEqual([
      { first: 0, last: 1, from: at(1), until: at(12), only: null },
      { first: 3, last: 3, from: at(16), until: at(18), only: ['学科竞赛'] },
    ])
  })

  it('is told apart where a stage opens it for less than the one before', () => {
    expect(windowsOf(ABANDON, apart(at(3))).map(({ first, last }) => [first, last])).toEqual([
      [0, 2],
      [3, 3],
    ])
  })

  it('is open, shut with another stretch to come, or still ahead', () => {
    const stages = apart(at(9))
    expect(standingOf(SUBMIT, stages, at(9))).toMatchObject({ kind: 'open', left: 3 * DAY })
    expect(standingOf(CREATE, stages, at(9))).toMatchObject({
      kind: 'shut',
      here: undefined,
      past: { until: at(8) },
      next: { from: at(16) },
    })
    expect(standingOf(APPEAL, stages, at(9))).toMatchObject({ kind: 'ahead', next: { first: 4 } })
  })

  it('says how near the end is, and nothing of an end nobody has set', () => {
    expect([2 * DAY, DAY - 1, 599_000].map(kindOfLeft)).toEqual(['open', 'soon', 'last'])
    const open = round(at(3), [
      { from: at(1), opens: [CREATE] },
      { from: null, opens: [] },
    ])
    expect(standingOf(CREATE, open, at(3))).toMatchObject({ kind: 'endless', left: null })
  })

  it('leaves out a stage that admits some people and not the reader', () => {
    const stages = round(at(3), [
      { from: at(1), opens: [APPEAL], people: false },
      { from: at(8), opens: [APPEAL], people: true },
    ])
    expect(windowsOf(APPEAL, stages)).toMatchObject([{ first: 1, last: 1 }])
  })

  it('puts acts open at the very same times into one, and only those', () => {
    const codes = [CREATE, SUBMIT, ABANDON, APPEAL] as const
    const usual = round(at(3), [
      { from: at(1), opens: [CREATE, SUBMIT, ABANDON] },
      { from: at(8), opens: [APPEAL] },
    ])
    expect(actsOf(codes, usual, true)).toEqual([[CREATE, SUBMIT, ABANDON], [APPEAL]])
    expect(actsOf(codes, usual, false)).toHaveLength(4)
    expect(actsOf(codes, apart(at(3)), true)).toHaveLength(4)
    // what no stage opens is no row
    expect(actsOf(['assessment.review.view-reviewers'], usual, true)).toEqual([])
  })
})

describe('a round as a strip', () => {
  it('says what is behind, what is left of the stage in force and what comes', () => {
    const scale = scaleOf(apart(at(9)), at(9), 40)!
    const tones = scale.pieces.map(({ tone }) => tone)
    expect(tones[0]).toBe('past')
    expect(tones[scale.today]).toBe('now')
    expect(tones[scale.seat(at(12)) - 1]).toBe('now')
    expect(tones[scale.seat(at(12))]).toBe('ahead')
    expect(tones.at(-1)).toBe('ahead')
  })

  it('gives an afternoon beside half a year pieces of its own', () => {
    const stages = round(at(1), [
      { from: at(1), opens: [] },
      { from: at(1) + 180 * DAY, opens: [] },
      { from: at(1) + 180.2 * DAY, opens: [] },
    ])
    const [, short, after] = scaleOf(stages, at(1), 60)!.stages
    expect(after!.seat - short!.seat).toBeGreaterThanOrEqual(3)
  })

  it('has nothing to draw while no stage has a time', () => {
    expect(scaleOf(round(at(1), [{ from: null, opens: [] }]), at(1), 40)).toBeNull()
  })

  it('names the stage in force whatever the width, and the others where there is room', () => {
    const scale = scaleOf(apart(at(9)), at(9), 40)!
    expect([...placed(scale, 1, 60)]).toEqual([1])
    expect(placed(scale, 1, 900).size).toBe(6)
  })
})
