import { describe, expect, it } from 'vitest'
import { columnsOf, outcomeOf } from '../src/client/access/person-grants.ts'
import { staffPlaceOf } from '../src/client/access/reads.ts'
import { endsAhead, placeAt, spansOf } from '../src/client/access/stage-scale.ts'

// What the page of a round's staff reckons for itself: how far along the
// round something runs, what somebody's grants come to column by column, and
// what an address means.

const DAY = 86_400_000
const stage = (id: string, day: number | null) =>
  ({
    phaseId: id,
    displayName: id,
    status: 'future',
    entry: { kind: 'planned', at: day === null ? null : new Date(day * DAY).toISOString() },
  }) as never

describe('how far along a round something runs', () => {
  const spans = spansOf([stage('a', 0), stage('b', 10), stage('c', 11), stage('d', null)])

  it('gives each stage the same room, however long it lasts', () => {
    expect(placeAt(spans, 5 * DAY)).toBeCloseTo(1 / 6)
    expect(placeAt(spans, 10.5 * DAY)).toBeCloseTo(1 / 2)
    expect(placeAt(spans, 11 * DAY)).toBeCloseTo(2 / 3)
  })

  it('begins with the first of them and never goes past the last', () => {
    expect(placeAt(spans, -DAY)).toBe(0)
    expect(placeAt(spans, 500 * DAY)).toBe(1)
    expect(placeAt(spans, null)).toBe(1)
    expect(placeAt([], DAY)).toBe(0)
  })

  it('offers the ends of stages that are still to come', () => {
    expect(endsAhead(spans, 9 * DAY).map(({ id }) => id)).toEqual(['a', 'b'])
    // the last has no end to offer, and one that has ended is no end to come
    expect(endsAhead(spans, 10 * DAY).map(({ id }) => id)).toEqual(['b'])
  })
})

const REVIEW = 'assessment.review.process'
const RECORD = 'assessment.entry.record'
const since = { at: '2026-03-01T00:00:00.000Z', by: null }
const holding = (over: Record<string, unknown>) =>
  ({
    assignmentId: 'a',
    sourceId: 's',
    origin: 'inherited',
    roleId: 'r',
    roleName: 'Reviewer',
    unitId: 'u',
    unitName: 'Class 1',
    alone: false,
    until: null,
    note: null,
    granted: since,
    codes: [{ code: REVIEW, standing: 'held', how: null, since }],
    ...over,
  }) as never

describe('what somebody holds, column by column', () => {
  it('puts what was given at once together, the organization’s first', () => {
    const columns = columnsOf([
      holding({ origin: 'explicit', until: '2026-04-01T00:00:00.000Z', assignmentId: 'b' }),
      holding({ unitId: 'u1' }),
      holding({ unitId: 'u2', assignmentId: 'c' }),
      holding({
        assignmentId: 'gone',
        codes: [{ code: REVIEW, standing: 'lost', how: 'revoked', since }],
      }),
    ])
    expect(columns.map(({ temporary, holdings }) => [temporary, holdings.length])).toEqual([
      [false, 2],
      [true, 1],
    ])
    expect(columns[1]!.marks.get(REVIEW)).toBe('temporary')
    expect(columns[1]!.marks.get(RECORD)).toBeNull()
  })

  it('says what each comes to here, turned off before anything else', () => {
    const offered = holding({ codes: [{ code: RECORD, standing: 'offered', how: null, since }] })
    const told = { holdings: [holding({}), offered], off: [] }
    expect(outcomeOf(told, REVIEW)).toBe('on')
    expect(outcomeOf(told, RECORD)).toBe('offered')
    expect(outcomeOf({ ...told, off: [{ code: REVIEW } as never] }, REVIEW)).toBe('off')
    expect(outcomeOf(told, 'assessment.review.track')).toBe('none')
  })
})

describe('what an address of the page means', () => {
  const at = (said: Record<string, string>) => staffPlaceOf((key) => said[key])

  it('leaves out what it cannot mean', () => {
    expect(at({ tab: 'nowhere', unit: 'x', page: '-3', state: 'loud', can: 'a,b' })).toMatchObject({
      tab: 'people',
      unitId: null,
      page: 1,
      state: null,
      codes: [],
      made: 'pending',
      opened: null,
    })
  })

  it('takes one word for how the open list is narrowed, whichever list that is', () => {
    expect(at({ tab: 'duties', state: 'vacant' })).toMatchObject({
      standing: 'vacant',
      state: null,
    })
    expect(at({ tab: 'temporary', state: 'near' })).toMatchObject({ temporary: 'near' })
    expect(at({ state: 'off' })).toMatchObject({ state: 'off', temporary: null })
  })
})
