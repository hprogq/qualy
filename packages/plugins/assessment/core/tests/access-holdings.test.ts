import { describe, expect, it } from 'vitest'
import {
  type AcceptedSource,
  changesOf,
  type Denial,
  effectiveOf,
  holdingsOf,
  type LiveAssignment,
} from '../src/access/holdings.ts'
import { changedBy, dutiesOf, emptiedBy, REVIEW, type Step } from '../src/access/duties.ts'

// What an assignment comes to in a round, from what the round took of it and
// what the organization made of it since; and which steps of review that
// leaves somebody for.

const TRACK = 'assessment.review.track'
const RECORD = 'assessment.entry.record'
const DAY = 86_400_000
const NOW = 100 * DAY
const day = (n: number, by: string | null = null) => ({ at: n * DAY, by })

const source = (over: Partial<AcceptedSource> = {}): AcceptedSource => ({
  id: 'source-1',
  assignmentId: 'assignment-1',
  userId: 'zhang',
  origin: 'inherited',
  accepted: day(10, 'admin'),
  note: null,
  roleId: 'reviewer',
  roleName: 'Reviewer',
  orgNodeId: 'class-1',
  coverage: 'subtree',
  granted: day(1),
  validUntil: null,
  revoked: null,
  codes: [REVIEW, TRACK].map((code) => ({
    code,
    accepted: day(10, 'admin'),
    offeredLater: false,
    read: null,
    withdrawn: null,
  })),
  ...over,
})
const live = (over: Partial<LiveAssignment> = {}): LiveAssignment => ({
  assignmentId: 'assignment-1',
  userId: 'zhang',
  roleId: 'reviewer',
  roleName: 'Reviewer',
  orgNodeId: 'class-1',
  coverage: 'subtree',
  codes: [REVIEW, TRACK],
  granted: day(1),
  validUntil: null,
  carried: {},
  ...over,
})
const holdings = (
  sources: readonly AcceptedSource[],
  assignments: readonly LiveAssignment[],
  refusals: Parameters<typeof holdingsOf>[0]['refusals'] = [],
) => holdingsOf({ sources, live: assignments, refusals, now: NOW })
const standings = (all: ReturnType<typeof holdings>) =>
  all.flatMap(({ codes }) => codes.map(({ code, standing }) => [code, standing.is]))

describe('what an assignment comes to in a round', () => {
  it('counts what both say, and offers what the round has not answered', () => {
    const all = holdings(
      [source()],
      [live({ codes: [REVIEW, TRACK, RECORD], carried: { [RECORD]: day(40, 'dean') } })],
    )
    expect(standings(all)).toEqual([
      [REVIEW, 'held'],
      [TRACK, 'held'],
      [RECORD, 'offered'],
    ])
    expect(effectiveOf(all, []).get('zhang')).toEqual(new Set([REVIEW, TRACK]))
    expect(changesOf(all)).toMatchObject([
      { kind: 'widened', state: 'pending', codes: [RECORD], happened: day(40, 'dean') },
    ])
  })

  it('is new as a whole where nothing of it was ever taken', () => {
    const [change] = changesOf(holdings([], [live({ granted: day(50, 'dean') })]))
    expect(change).toMatchObject({
      kind: 'granted',
      state: 'pending',
      codes: [REVIEW, TRACK],
      happened: day(50, 'dean'),
    })
  })

  it('does not come back by being put into the role again: that is another offer', () => {
    const lost = source({
      codes: [
        {
          code: REVIEW,
          accepted: day(10),
          offeredLater: false,
          read: null,
          withdrawn: day(60, 'dean'),
        },
      ],
    })
    // while the role is without it
    expect(standings(holdings([lost], [live({ codes: [TRACK] })]))).toEqual([
      [REVIEW, 'lost'],
      [TRACK, 'offered'],
    ])
    // and once it carries it once more
    const again = holdings([lost], [live({ codes: [REVIEW], carried: { [REVIEW]: day(70) } })])
    expect(standings(again)).toEqual([
      [REVIEW, 'lost'],
      [REVIEW, 'offered'],
    ])
    expect(effectiveOf(again, []).get('zhang')).toBeUndefined()
    expect(changesOf(again).map(({ kind, state }) => [kind, state])).toEqual([
      ['narrowed', 'pending'],
      ['widened', 'pending'],
    ])
  })

  it('says how it was lost, and when, whatever was withdrawn as a whole first', () => {
    const revoked = changesOf(holdings([source({ revoked: day(80, 'dean') })], []))
    expect(revoked).toMatchObject([
      { kind: 'revoked', codes: [REVIEW, TRACK], happened: day(80, 'dean') },
    ])
    const expired = changesOf(holdings([source({ validUntil: 90 * DAY })], []))
    expect(expired).toMatchObject([{ kind: 'expired', happened: { at: 90 * DAY, by: null } }])
    // still to come is no loss
    expect(changesOf(holdings([source({ validUntil: 120 * DAY })], [live()]))).toEqual([])
  })

  it('is read, not decided, once it is lost', () => {
    const read = source({
      revoked: day(80),
      codes: [
        {
          code: REVIEW,
          accepted: day(10),
          offeredLater: false,
          read: day(81, 'admin'),
          withdrawn: null,
        },
      ],
    })
    expect(changesOf(holdings([read], []))).toMatchObject([
      { kind: 'revoked', state: 'read', decided: { ...day(81, 'admin'), reason: null } },
    ])
  })

  it('is not told of an appointment the round made itself that has run its time', () => {
    const own = source({ origin: 'explicit', validUntil: 90 * DAY })
    expect(changesOf(holdings([own], []))).toEqual([])
  })

  it('says nothing of one that simply has nobody here to be about', () => {
    // carried still, and applying to nobody of the round at the moment
    const all = holdings([source()], [])
    expect(standings(all)).toEqual([])
    expect(changesOf(all)).toEqual([])
    expect(effectiveOf(all, []).size).toBe(0)
  })

  it('stays not taken until the offer is another one', () => {
    const refused = {
      assignmentId: 'assignment-1',
      code: REVIEW,
      reason: 'done by the office',
      refused: day(55, 'admin'),
    }
    const [change] = changesOf(
      holdings([], [live({ codes: [REVIEW] })], [{ ...refused, void: false }]),
    )
    expect(change).toMatchObject({
      state: 'refused',
      decided: { ...day(55, 'admin'), reason: 'done by the office' },
    })
    expect(
      changesOf(holdings([], [live({ codes: [REVIEW] })], [{ ...refused, void: true }])),
    ).toMatchObject([{ state: 'pending' }])
  })

  it('leaves out what the round turned off, whoever gives it', () => {
    const denial: Denial = { userId: 'zhang', code: REVIEW, reason: null, denied: day(20) }
    const twice = holdings(
      [source(), source({ id: 'source-2', assignmentId: 'assignment-2' })],
      [live(), live({ assignmentId: 'assignment-2' })],
    )
    expect(effectiveOf(twice, [denial]).get('zhang')).toEqual(new Set([TRACK]))
  })
})

describe('who reviews what', () => {
  const STEP: Step = {
    key: 'class.reviewer',
    nodeTypeId: 'class',
    roleIds: ['reviewer'],
    labels: ['Class review'],
  }
  const units = [
    { id: 'class-1', nodeTypeId: 'class', people: 30 },
    { id: 'class-2', nodeTypeId: 'class', people: 25 },
    { id: 'college', nodeTypeId: 'college', people: 55 },
  ]
  const reviewer = (n: number, over: Partial<AcceptedSource> = {}) => ({
    source: source({
      id: `s-${String(n)}`,
      assignmentId: `a-${String(n)}`,
      userId: `u-${String(n)}`,
      ...over,
    }),
    live: live({
      assignmentId: `a-${String(n)}`,
      userId: `u-${String(n)}`,
      orgNodeId: over.orgNodeId ?? 'class-1',
    }),
  })
  const duties = (
    all: readonly ReturnType<typeof reviewer>[],
    denials: readonly Denial[] = [],
    steps: readonly Step[] = [STEP],
  ) =>
    dutiesOf({
      steps,
      units,
      waiting: [{ nodeId: 'class-1', roleIds: ['reviewer'], many: 10, since: 98 * DAY }],
      holdings: holdings(
        all.map((one) => one.source),
        all.map((one) => one.live),
      ),
      denials,
      enabled: (userId) => userId !== 'u-9',
      now: NOW,
    })
  const said = (all: ReturnType<typeof duties>) =>
    all.map(({ unitId, standing, reviewers }) => [unitId, standing, reviewers.length])

  it('stands at every unit of its kind, and nowhere else', () => {
    expect(said(duties([reviewer(1), reviewer(2)]))).toEqual([
      ['class-1', 'staffed', 2],
      ['class-2', 'vacant', 0],
    ])
    expect(duties([reviewer(1)])[0]).toMatchObject({ people: 30, waiting: 10, since: 98 * DAY })
  })

  it('has one alone, and nobody soon where the last of them runs out', () => {
    expect(said(duties([reviewer(1)]))[0]).toEqual(['class-1', 'single', 1])
    const [ending] = duties([
      reviewer(1, { validUntil: 103 * DAY }),
      reviewer(2, { validUntil: 105 * DAY }),
    ])
    expect(ending).toMatchObject({ standing: 'ending', vacantFrom: 105 * DAY })
    // one of them stays: nobody is missing
    expect(duties([reviewer(1, { validUntil: 103 * DAY }), reviewer(2)])[0]).toMatchObject({
      standing: 'staffed',
      vacantFrom: null,
    })
  })

  it('counts nobody whose account is out of use, or who is turned off', () => {
    expect(said(duties([reviewer(9)]))[0]).toEqual(['class-1', 'vacant', 0])
    const off: Denial = { userId: 'u-1', code: REVIEW, reason: null, denied: day(20) }
    expect(duties([reviewer(1), reviewer(2)], [off])[0]).toMatchObject({
      standing: 'single',
      off: ['u-1'],
    })
  })

  it('says beforehand which steps would be left without anybody', () => {
    const before = duties([reviewer(1), reviewer(2, { orgNodeId: 'class-2' })])
    const off: Denial = { userId: 'u-1', code: REVIEW, reason: null, denied: day(20) }
    const after = duties([reviewer(1), reviewer(2, { orgNodeId: 'class-2' })], [off])
    expect(emptiedBy(before, after)).toMatchObject([{ unitId: 'class-1', waiting: 10 }])
    expect(changedBy(before, after)).toMatchObject([{ duty: { unitId: 'class-1' }, was: 1, is: 0 }])
  })

  it('stands wherever its role is held where it asks for no kind of unit', () => {
    const anywhere: Step = { ...STEP, key: '.reviewer', nodeTypeId: null }
    expect(said(duties([reviewer(1, { orgNodeId: 'college' })], [], [anywhere]))).toEqual([
      ['college', 'single', 1],
    ])
    expect(said(duties([], [], [anywhere]))).toEqual([[null, 'vacant', 0]])
  })
})
