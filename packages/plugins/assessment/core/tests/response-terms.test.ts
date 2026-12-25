import { describe, expect, it } from 'vitest'
import type { PhaseSnapshot } from '../src/phase/engine/types.ts'
import { reviewEndOf } from '../src/phase/review-end.ts'
import {
  DEFAULT_RESPONSE_TERMS,
  deadlineOf,
  MAX_RESPONSE_DAYS,
  type ResponseRule,
  responseChoices,
  sameTerms,
  termsInOrder,
  termsOfRow,
} from '../src/review/terms.ts'

// How long somebody may be given to answer, worked out on its own: what may
// be chosen, what a choice comes to, and until when a round reviews.

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const NOW = Date.UTC(2026, 11, 25, 8)

const rule = (over: Partial<ResponseRule> = {}): ResponseRule => ({
  terms: { min: 1, max: 7, preset: 3 },
  until: null,
  over: false,
  ...over,
})

describe('what may be chosen', () => {
  it('offers every whole day between the shortest and the longest, and starts on the usual one', () => {
    expect(responseChoices(rule(), NOW)).toEqual({
      days: [1, 2, 3, 4, 5, 6, 7],
      preset: 3,
      reviewEnd: null,
    })
    expect(responseChoices(rule({ terms: { min: 2, max: 2, preset: 2 } }), NOW).days).toEqual([2])
  })

  it('stops where reviewing does, and offers that end in place of the days it cuts off', () => {
    const until = NOW + 4 * DAY + 6 * HOUR
    expect(responseChoices(rule({ until }), NOW)).toEqual({
      days: [1, 2, 3, 4],
      preset: 3,
      reviewEnd: until,
    })
    // the usual one is past the end: a form starts on the longest there is
    expect(responseChoices(rule({ until: NOW + 2 * DAY }), NOW)).toEqual({
      days: [1, 2],
      preset: 2,
      reviewEnd: NOW + 2 * DAY,
    })
  })

  it('offers nothing it cuts nothing off', () => {
    // exactly the longest: the last day and the end of reviewing are one instant
    expect(responseChoices(rule({ until: NOW + 7 * DAY }), NOW).reviewEnd).toBeNull()
    expect(responseChoices(rule({ until: NOW + 30 * DAY }), NOW).days).toHaveLength(7)
  })

  it('offers nothing at all once the shortest no longer fits, or reviewing is over', () => {
    const none = { days: [], preset: null, reviewEnd: null }
    expect(responseChoices(rule({ until: NOW + DAY - 1 }), NOW)).toEqual(none)
    expect(responseChoices(rule({ until: NOW - DAY }), NOW)).toEqual(none)
    expect(responseChoices(rule({ over: true }), NOW)).toEqual(none)
  })
})

describe('what a choice comes to', () => {
  it('counts whole days from now, and the end of reviewing as it is', () => {
    expect(deadlineOf(rule(), { kind: 'days', days: 4 }, NOW)).toEqual({ at: NOW + 4 * DAY })
    const until = NOW + 5 * DAY + HOUR
    expect(deadlineOf(rule({ until }), { kind: 'review-end' }, NOW)).toEqual({ at: until })
  })

  it('refuses what was not offered, each for its own reason', () => {
    const refused = (...args: Parameters<typeof deadlineOf>) => {
      const set = deadlineOf(...args)
      return 'refusal' in set ? set.refusal : set.at
    }
    expect(refused(rule(), null, NOW)).toBe('deadline-required')
    expect(refused(rule(), { kind: 'days', days: 8 }, NOW)).toBe('deadline-out-of-range')
    expect(
      refused(rule({ terms: { min: 3, max: 7, preset: 3 } }), { kind: 'days', days: 2 }, NOW),
    ).toBe('deadline-out-of-range')
    expect(refused(rule({ until: NOW + 2 * DAY }), { kind: 'days', days: 3 }, NOW)).toBe(
      'deadline-out-of-range',
    )
    // the end of reviewing is far away, or nobody has said when it is
    expect(refused(rule(), { kind: 'review-end' }, NOW)).toBe('deadline-out-of-range')
    expect(refused(rule({ until: NOW + HOUR }), { kind: 'days', days: 1 }, NOW)).toBe(
      'no-time-to-answer',
    )
    // a round that sets no deadlines takes none
    expect(refused(null, null, NOW)).toBeNull()
    expect(refused(null, { kind: 'days', days: 1 }, NOW)).toBe('deadline-not-allowed')
  })
})

describe('the terms of a round', () => {
  it('are three whole numbers in order, a month at the most', () => {
    expect(termsInOrder(DEFAULT_RESPONSE_TERMS)).toBe(true)
    expect(termsInOrder({ min: 1, max: MAX_RESPONSE_DAYS, preset: MAX_RESPONSE_DAYS })).toBe(true)
    for (const [min, max, preset] of [
      [0, 7, 3],
      [2, 7, 1],
      [1, 7, 8],
      [5, 4, 5],
      [1, MAX_RESPONSE_DAYS + 1, 3],
      [1, 7, 2.5],
    ] as const) {
      expect(termsInOrder({ min, max, preset }), `${min}/${preset}/${max}`).toBe(false)
    }
  })

  it('are read off a row whole or not at all, and told apart', () => {
    expect(termsOfRow({ responseDaysMin: 1, responseDaysMax: 7, responseDaysPreset: 3 })).toEqual(
      DEFAULT_RESPONSE_TERMS,
    )
    expect(
      termsOfRow({ responseDaysMin: null, responseDaysMax: null, responseDaysPreset: null }),
    ).toBeNull()
    expect(sameTerms(null, null)).toBe(true)
    expect(sameTerms(DEFAULT_RESPONSE_TERMS, null)).toBe(false)
    expect(sameTerms(DEFAULT_RESPONSE_TERMS, { min: 1, max: 7, preset: 4 })).toBe(false)
    expect(sameTerms(DEFAULT_RESPONSE_TERMS, { min: 1, max: 7, preset: 3 })).toBe(true)
  })
})

describe('until when a round reviews', () => {
  const stage = (
    reviews: boolean,
    at: { entered?: number; planned?: number } = {},
  ): PhaseSnapshot =>
    ({
      permissionProfile: reviews ? ['assessment.review.process'] : ['assessment.entry.create'],
      actualEntryAt: at.entered ?? null,
      plannedEntryAt: at.planned ?? null,
    }) as unknown as PhaseSnapshot

  it('is where the first stage without reviewing begins, whichever of the run it is in', () => {
    const plan = [
      stage(false, { entered: 1 }),
      stage(true, { entered: 2 }),
      stage(true, { planned: 5 }),
      stage(false, { planned: 9 }),
    ]
    expect(reviewEndOf(plan, 1)).toEqual({ over: false, at: 9 })
    expect(reviewEndOf(plan, 2)).toEqual({ over: false, at: 9 })
    // before it begins, the end of the run that is to come
    expect(reviewEndOf(plan, 0)).toEqual({ over: false, at: 9 })
  })

  it('is not known while nobody has given the next stage a time, or none follows', () => {
    expect(reviewEndOf([stage(true, { entered: 1 }), stage(false)], 0)).toEqual({
      over: false,
      at: null,
    })
    expect(reviewEndOf([stage(true, { entered: 1 })], 0)).toEqual({ over: false, at: null })
  })

  it('is over once no stage from here on reviews', () => {
    const plan = [stage(true, { entered: 1 }), stage(false, { entered: 2 })]
    expect(reviewEndOf(plan, 1)).toEqual({ over: true })
    expect(reviewEndOf([], null)).toEqual({ over: true })
  })

  it('counts from the stages not entered yet while the round is in none', () => {
    const plan = [stage(false), stage(true), stage(false)]
    expect(reviewEndOf(plan, null)).toEqual({ over: false, at: null })
    // every stage behind it: nothing is ahead
    expect(reviewEndOf([stage(true, { entered: 1 })], null)).toEqual({ over: true })
  })
})
