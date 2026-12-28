import { describe, expect, it } from 'vitest'
import type { StageWindow } from '@qualy/plugin-assessment/plugin'
import { type Decided, standingsOf, type Timing, timingRefusal } from '../src/standing.ts'

// Where a publication stands is worked out from the clock alone, so the
// clock can be put anywhere here.

const stage = (id: string, startsAt: number | null, endsAt: number | null): StageWindow => ({
  id,
  name: id,
  startsAt,
  endsAt,
  filing: false,
  appeals: false,
})
const publication = (
  id: string,
  timing: Timing,
  confirmedAt: number | null,
  endedAt: number | null = null,
): Decided => ({ id, timing, confirmedAt, endedAt })
const times = (opensAt: number | null, closesAt: number | null = null): Timing => ({
  kind: 'times',
  opensAt,
  closesAt,
})
const follows = (stageId: string): Timing => ({ kind: 'stage', stageId })

/** what each of them says at each of these times */
const over = (
  publications: readonly Decided[],
  stages: readonly StageWindow[],
  clock: readonly number[],
) =>
  Object.fromEntries(
    publications.map(({ id }) => [
      id,
      clock.map((now) => standingsOf(publications, stages, now).get(id)!.state),
    ]),
  )

describe('when a publication is open', () => {
  it('follows its stage, from its beginning to its end', () => {
    const one = publication('a', follows('show'), 100)
    const plan = [stage('fill', 0, 1000), stage('show', 1000, 2000)]
    expect(over([one], plan, [500, 999, 1000, 1999, 2000])).toEqual({
      a: ['scheduled', 'scheduled', 'open', 'open', 'ended'],
    })
    // moved with the stage, and nothing had to be told
    expect(over([one], [stage('show', 1500, 2500)], [1000, 1500, 2000, 2500])).toEqual({
      a: ['scheduled', 'open', 'open', 'ended'],
    })
    // a stage without a time yet, and one that is no longer there
    expect(standingsOf([one], [stage('show', null, null)], 5000).get('a')).toMatchObject({
      state: 'scheduled',
      opensAt: null,
      stage: { id: 'show' },
    })
    expect(standingsOf([one], [], 5000).get('a')).toMatchObject({
      state: 'scheduled',
      opensAt: null,
      stage: null,
    })
  })

  it('never before it was confirmed, however long its time has come', () => {
    const late = publication('a', follows('show'), 1500)
    expect(standingsOf([late], [stage('show', 1000, 2000)], 1600).get('a')).toMatchObject({
      state: 'open',
      opensAt: 1500,
      closesAt: 2000,
      closedBy: 'stage',
    })
    const draft = publication('b', times(1000, 2000), null)
    expect(over([draft], [], [500, 1500, 2500])).toEqual({ b: ['draft', 'draft', 'draft'] })
  })

  it('until its own time, or until it is ended before that', () => {
    expect(over([publication('a', times(1000, 2000), 100)], [], [999, 1000, 1999, 2000])).toEqual({
      a: ['scheduled', 'open', 'open', 'ended'],
    })
    // without a closing it stays
    expect(over([publication('a', times(1000), 100)], [], [1000, 9_999_999])).toEqual({
      a: ['open', 'open'],
    })
    expect(
      standingsOf([publication('a', times(1000, 2000), 100, 1200)], [], 1300).get('a'),
    ).toMatchObject({ state: 'ended', closesAt: 1200, closedBy: 'hand' })
    // ended after its time had passed changes nothing about when it closed
    expect(
      standingsOf([publication('a', times(1000, 2000), 100, 2500)], [], 3000).get('a'),
    ).toMatchObject({ closesAt: 2000, closedBy: 'time' })
  })

  it('one at a time: the next one opening ends the one before it, without a gap', () => {
    const first = publication('a', times(1000, 5000), 100)
    const second = publication('b', times(3000), 200)
    const waiting = publication('c', follows('later'), 300)
    const stages = [stage('later', null, null)]
    expect(over([first, second, waiting], stages, [2999, 3000])).toEqual({
      a: ['open', 'ended'],
      b: ['scheduled', 'open'],
      c: ['scheduled', 'scheduled'],
    })
    expect(standingsOf([first, second, waiting], stages, 4000).get('a')).toMatchObject({
      closesAt: 3000,
      closedBy: 'next',
    })
    // one that closed by itself first was not ended by the next
    expect(
      standingsOf([publication('a', times(1000, 2000), 100), second], stages, 4000).get('a'),
    ).toMatchObject({ closesAt: 2000, closedBy: 'time' })
    // drafts end nothing
    expect(over([first, publication('d', times(3000), null)], [], [3500])).toMatchObject({
      a: ['open'],
    })
  })

  it('and of two that open at once, the one confirmed later is the one on show', () => {
    const first = publication('a', follows('show'), 100)
    const second = publication('b', follows('show'), 200)
    expect(over([second, first], [stage('show', 1000, 2000)], [1000, 1999, 2000])).toEqual({
      a: ['ended', 'ended', 'ended'],
      b: ['open', 'open', 'ended'],
    })
  })
})

describe('which times can be given', () => {
  const stages = [stage('past', 0, 1000), stage('now', 1000, 2000), stage('last', 2000, null)]
  it.each([
    [follows('past'), 'stage-over'],
    [follows('now'), null],
    [follows('last'), null],
    [follows('gone'), 'stage-gone'],
    [times(null), null],
    [times(null, 1400), 'closes-in-the-past'],
    [times(null, 1500), 'closes-in-the-past'],
    [times(3000, 2500), 'closes-before-opening'],
    [times(2500, 2500), 'closes-before-opening'],
    [times(1200, 1600), null],
  ] as const)('%j', (timing, refusal) => {
    expect(timingRefusal(timing, stages, 1500)).toBe(refusal)
  })
})
