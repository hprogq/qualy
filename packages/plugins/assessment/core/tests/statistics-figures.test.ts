import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'
import {
  amountOf,
  axisOf,
  columnsOf,
  figuresOf,
  lineOf,
  nearLine,
  peopleIn,
  placesOf,
  quantileOf,
  reaching,
  spreadOf,
} from '../src/statistics/figures.ts'
import { flowOf } from '../src/statistics/flow.ts'
import { chanceOf, isCompared, isRare, offBy, RARE } from '../src/statistics/limits.ts'
import {
  levelsOf,
  type Located,
  locatedOf,
  unitStatistics,
  unitsOf,
  under,
} from '../src/statistics/places.ts'
import { reviewerLines, sharedUnit } from '../src/statistics/reviewed.ts'
import { type FlowStep, SLOT } from '../src/statistics/reviews-db.ts'
import { type SheetFrame, sheetOf } from '../src/statistics/sheet.ts'
import { routeSteps, timesOf } from '../src/statistics/steps.ts'
import { groupStatistics, itemStatistics, spreadOfTally, tallyOf } from '../src/statistics/tally.ts'

// The arithmetic of the statistics, apart from where its facts come from.

describe('how points lie', () => {
  it('writes hundredths as amounts, and keeps no minus on nothing', () => {
    expect([7851, 5, 0, -5, -12345, 0.4, -0.4, 7402.5].map(amountOf)).toEqual([
      '78.51',
      '0.05',
      '0.00',
      '-0.05',
      '-123.45',
      '0.00',
      '0.00',
      '74.03',
    ])
  })

  it('takes the quartiles between the two who stand closest to them', () => {
    const spread = spreadOf([100, 200, 300, 400])
    expect(quantileOf(spread, 0.25)).toBe(175)
    expect(quantileOf(spread, 0.5)).toBe(250)
    expect(figuresOf(spread)).toEqual({
      mean: 250,
      median: 250,
      lower: 175,
      upper: 325,
      deviation: expect.closeTo(129.0994, 3),
      lowest: 100,
      highest: 400,
    })
    // the same person twice is two people
    expect(figuresOf(spreadOf([100, 100, 100, 500]))).toMatchObject({ median: 100, mean: 200 })
    expect(figuresOf(spreadOf([700]))).toMatchObject({ median: 700, deviation: null })
    expect(figuresOf(spreadOf([]))).toBeNull()
  })

  it('gives at least one place and no more than there are people', () => {
    expect(placesOf({ by: 'share', share: 20 }, 1009)).toBe(202)
    expect(placesOf({ by: 'share', share: 0.1 }, 8)).toBe(1)
    expect(placesOf({ by: 'places', places: 30 }, 8)).toBe(8)
    expect(placesOf({ by: 'share', share: 20 }, 0)).toBe(0)
  })

  it('draws the line where the last place goes, and says who comes next', () => {
    const spread = spreadOf([900, 800, 700, 700, 600])
    expect(lineOf(spread, 2)).toEqual({ cut: 800, next: 700 })
    // two stand level at the line and one place is left: the next has as much
    expect(lineOf(spread, 3)).toEqual({ cut: 700, next: 700 })
    expect(lineOf(spread, 4)).toEqual({ cut: 700, next: 600 })
    expect(lineOf(spread, 5)).toEqual({ cut: 600, next: null })
    expect(lineOf(spread, 0)).toBeNull()
    expect(reaching(spread, 700)).toBe(4)
    expect(nearLine(spread, 700, 100)).toBe(4)
  })

  it('cuts its axis into as many columns as so many people fill', () => {
    const few = axisOf(spreadOf([7100, 7350, 7800]), 84)
    expect(few.columns).toBeLessThanOrEqual(12)
    expect(few.from % few.width).toBe(0)
    const many = axisOf(spreadOf(Array.from({ length: 1000 }, (_, k) => 5590 + k * 4)), 84)
    expect(many).toMatchObject({ width: 50, from: 5550, to: 9600 })
    expect(axisOf(spreadOf([500]), 84)).toMatchObject({ columns: 1 })
    // points far apart have a column wide enough for all of them
    expect(axisOf(spreadOf([0, 50_000_00]), 40).columns).toBeLessThanOrEqual(42)
  })

  it('tells who of a column has a place, stands close to the line, or has none', () => {
    const spread = spreadOf([600, 690, 700, 705, 720, 800])
    const axis = { from: 600, to: 900, width: 100, columns: 3 }
    const columns = columnsOf(spread, axis, { cut: 700, within: 10 })
    expect(columns).toEqual([
      { inside: 0, near: 1, outside: 1 },
      { inside: 1, near: 2, outside: 0 },
      { inside: 1, near: 0, outside: 0 },
    ])
    expect(columnsOf(spread, axis, null).reduce((sum, { outside }) => sum + outside, 0)).toBe(
      peopleIn(spread),
    )
  })
})

// two groups in the one a round is held together by, one of them with a group
// of its own; every one of them has a limit
const FRAME: SheetFrame = {
  groups: [
    { id: 'all', parentId: null, name: 'All', cap: '100', floor: null, order: 0 },
    { id: 'study', parentId: 'all', name: 'Study', cap: '70', floor: null, order: 0 },
    { id: 'life', parentId: 'all', name: 'Life', cap: '30', floor: '0', order: 1 },
    { id: 'sport', parentId: 'life', name: 'Sport', cap: '5', floor: null, order: 0 },
    { id: 'empty', parentId: 'all', name: 'Never asked', cap: '10', floor: null, order: 2 },
  ],
  items: [
    { id: 'marks', title: 'Marks', groupId: 'study', order: 0, by: 'office' },
    { id: 'fault', title: 'Faults', groupId: 'life', order: 0, by: 'office' },
    { id: 'run', title: 'Runs', groupId: 'sport', order: 0, by: 'participant' },
    { id: 'gift', title: 'Everybody', groupId: 'life', order: 1, by: 'rule' },
  ],
}
const account = (id: string, items: Record<string, string>) => ({
  id,
  items: Object.entries(items),
})

describe('a sheet of accounts', () => {
  const sheet = sheetOf(FRAME, [
    // more than the group can give, and more than the group below can
    account('a', { marks: '80.00', run: '9.00', gift: '1.00' }),
    account('b', { marks: '60.00', run: '4.00', gift: '1.00' }),
    // less than nothing is held at nothing
    account('c', { marks: '60.00', fault: '-8.00', gift: '1.00' }),
    account('d', { marks: '50.00', gift: '1.00', gone: '7.00' }),
  ])

  it('adds up through the limits of every group, as the accounts do', () => {
    const tally = tallyOf(sheet)
    expect([...tally.totals]).toEqual([7600, 6500, 6000, 5100])
    // the group everything is in is what the total is, and has no line of its own
    expect(sheet.groups.map(({ name, depth }) => [name, depth])).toEqual([
      ['All', null],
      ['Study', 0],
      ['Life', 0],
      ['Sport', 1],
    ])
  })

  it('leaves a part of the round out by the same limits', async () => {
    const { groups } = await Effect.runPromise(
      groupStatistics(tallyOf(sheet), { by: 'places', places: 1 }),
    )
    const of = (name: string) => groups.find(({ group }) => sheet.groups[group]!.name === name)!
    expect(of('Study')).toMatchObject({ full: 0.25, mean: 6000, moved: 0 })
    expect(of('Life').moved).toBe(0)
    expect(of('Sport')).toMatchObject({ full: 0.25, moved: 0 })
    // what the groups of one level have to do with it makes up all of it
    const parts = groups.filter(({ group }) => sheet.groups[group]!.depth === 0)
    expect(parts.reduce((sum, { part }) => sum + part!, 0)).toBeCloseTo(1, 10)
  })

  it('shares the places at the line among those who stand level on it', async () => {
    const level = sheetOf(FRAME, [
      account('a', { marks: '50.00', run: '1.00' }),
      account('b', { marks: '50.00' }),
      account('c', { marks: '50.00' }),
      account('d', { marks: '49.00' }),
    ])
    const { items } = await Effect.runPromise(
      itemStatistics(tallyOf(level), { by: 'places', places: 2 }),
    )
    const of = (id: string) => items.find(({ item }) => level.items[item]!.id === id)!
    // a has one place and b and c half of the other; without the runs all
    // three have two thirds of one: a third of a place has moved, of two
    expect(of('run').moved).toBeCloseTo(1 / 6, 10)
    // nobody has anything by it, so nothing would change
    expect(of('fault')).toMatchObject({ people: 0, mean: null, moved: 0 })
    expect(of('run')).toMatchObject({ people: 1, mean: 100 })
  })

  it('says nothing of how far people differ where they do not', async () => {
    const same = sheetOf(FRAME, [
      account('a', { marks: '50.00' }),
      account('b', { marks: '50.00' }),
    ])
    const { groups } = await Effect.runPromise(
      groupStatistics(tallyOf(same), { by: 'share', share: 50 }),
    )
    expect(groups.map(({ part }) => part)).toEqual([null, null, null])
    const nobody = await Effect.runPromise(
      groupStatistics(
        tallyOf(same, () => false),
        { by: 'share', share: 50 },
      ),
    )
    expect(nobody).toMatchObject({ places: 0 })
    expect(nobody.groups.every(({ moved }) => moved === null)).toBe(true)
  })
})

describe('the units people stand in', () => {
  const unit = (id: string, typeId: string) => ({ id, typeId })
  const located: Located = locatedOf(
    [
      {
        units: [unit('c1', 'class'), unit('m1', 'major'), unit('top', 'school')],
        people: ['a', 'b'],
      },
      { units: [unit('c2', 'class'), unit('m1', 'major'), unit('top', 'school')], people: ['c'] },
      { units: [unit('c3', 'class'), unit('m2', 'major'), unit('top', 'school')], people: ['d'] },
      // somebody of the school itself, in no major and no class
      { units: [unit('top', 'school')], people: ['e'] },
    ],
    {
      named: ['top', 'm1', 'm2', 'c1', 'c2', 'c3'].map((id, sortOrder) => ({
        id,
        name: id.toUpperCase(),
        sortOrder,
      })),
      types: [
        { id: 'class', name: 'Class' },
        { id: 'major', name: 'Major' },
        { id: 'school', name: 'School' },
      ],
    },
  )
  const points = { a: '90.00', b: '80.00', c: '70.00', d: '60.00', e: '50.00' }
  const sheet = sheetOf(
    {
      groups: [{ id: 'g', parentId: null, name: 'G', cap: null, floor: null, order: 0 }],
      items: [{ id: 'i', title: 'I', groupId: 'g', order: 0, by: 'office' }],
    },
    Object.entries(points).map(([id, amount]) => account(id, { i: amount })),
  )

  it('are chosen with everybody below them', () => {
    const chosen = (ids: string[]) => ['a', 'b', 'c', 'd', 'e'].filter(under(located, ids))
    expect(chosen([])).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(chosen(['m1'])).toEqual(['a', 'b', 'c'])
    expect(chosen(['c1', 'm2'])).toEqual(['a', 'b', 'd'])
    expect(chosen(['nowhere'])).toEqual([])
    expect(unitsOf(located).map(({ id, within, many }) => [id, within, many])).toEqual([
      ['top', 5, 1],
      ['m1', 3, 0],
      ['c1', 2, 2],
      ['c2', 1, 1],
      ['m2', 1, 0],
      ['c3', 1, 1],
    ])
  })

  it('are compared by the kinds there are several of, the widest first', () => {
    const all = tallyOf(sheet)
    expect(levelsOf(located, all).map(({ name, units }) => [name, units])).toEqual([
      ['Major', 2],
      ['Class', 3],
    ])
    const one = tallyOf(sheet, under(located, ['m1']))
    expect(levelsOf(located, one).map(({ name }) => name)).toEqual(['Class'])
    expect(levelsOf(located, tallyOf(sheet, under(located, ['c1'])))).toEqual([])
  })

  it('say how much of the difference lies between them, and how many reach the line', () => {
    const tally = tallyOf(sheet)
    const axis = axisOf(spreadOfTally(tally), 84)
    const { rows, between, expected } = unitStatistics(located, tally, 'major', axis, 7000)
    expect(
      rows.map(({ unitId, people, median, inside }) => [unitId, people, median, inside]),
    ).toEqual([
      ['m1', 3, 8000, 3],
      ['m2', 1, 6000, 0],
    ])
    // means of 80 and 60 about one of 75: (3·25 + 225) of (225 + 25 + 25 + 225)
    expect(between).toBeCloseTo(0.6, 10)
    expect(expected).toBeCloseTo(1 / 3, 10)
    expect(rows[0]!.strip.cells.reduce((sum, many) => sum + many, 0)).toBe(3)
  })
})

const HOUR = 3_600_000
const at = (text: string) => Date.parse(`${text}+08:00`)
const step = (time: string, kind: FlowStep['kind'], by: number): FlowStep => ({
  slot: Math.floor(at(time) / SLOT),
  kind,
  by,
})
const ZONE = { timezone: 'Asia/Shanghai' }

describe('how far the reviews have got', () => {
  it('adds up what moved, column by column, on the clock the round is run by', () => {
    const flow = flowOf(
      [
        step('2024-03-01T09:10', 'reviewing', 10),
        step('2024-03-02T10:00', 'reviewing', -6),
        step('2024-03-02T10:00', 'passed', 4),
        step('2024-03-02T10:00', 'refused', 2),
        step('2024-03-04T10:00', 'reviewing', -1),
        step('2024-03-04T10:00', 'waiting', 1),
      ],
      { ...ZONE, until: at('2024-03-04T12:00') },
    )!
    expect(flow.now).toEqual({ passed: 4, refused: 2, reviewing: 3, waiting: 1 })
    expect(flow.from).toBeLessThanOrEqual(at('2024-03-01T09:10'))
    expect((flow.from + 8 * HOUR) % flow.width).toBe(0)
    expect(flow.columns.at(-1)).toMatchObject({ at: at('2024-03-04T12:00'), reviewing: 3 })
    expect(flow.columns[0]).toMatchObject({ reviewing: 10, passed: 0 })
    // six in three days, and four still open: two days more
    expect(flow.pace).toBeCloseTo(2, 5)
    expect(flow.clearedAt).toBeCloseTo(at('2024-03-04T12:00') + 2 * 24 * HOUR, -4)
    expect(flow.concludedAt).toBeNull()
    const last = flow.ahead.at(-1)!
    expect(last.reviewing).toBe(0)
    // as many of those passed as of the ones there were
    expect(last.passed / (last.passed + last.refused)).toBeCloseTo(2 / 3, 10)
    expect(flow.columns.length + flow.ahead.length).toBeLessThanOrEqual(52)
  })

  it('ends a while after everything was settled, and not when somebody looks years later', () => {
    const settled = [
      step('2024-03-01T09:00', 'reviewing', 2),
      step('2024-03-03T09:00', 'reviewing', -2),
      step('2024-03-03T09:00', 'passed', 2),
    ]
    const flow = flowOf(settled, { ...ZONE, until: at('2026-03-01T00:00') })!
    expect(flow.columns.at(-1)!.at).toBeLessThan(at('2024-03-05T09:00'))
    expect(flow).toMatchObject({ clearedAt: null, ahead: [], concludedAt: at('2024-03-03T09:00') })
    expect(flowOf([], { ...ZONE, until: at('2026-03-01T00:00') })).toBeNull()
  })

  it('shows no more of what is to come than there is of what has been', () => {
    const flow = flowOf(
      [
        step('2024-03-01T09:00', 'reviewing', 100),
        step('2024-03-02T09:00', 'reviewing', -1),
        step('2024-03-02T09:00', 'passed', 1),
      ],
      { ...ZONE, until: at('2024-03-03T09:00') },
    )!
    // at this pace it takes months, which the date says and the columns do not
    expect(flow.clearedAt! - at('2024-03-03T09:00')).toBeGreaterThan(100 * 24 * HOUR)
    expect(flow.ahead.length).toBeLessThanOrEqual(flow.columns.length)
    expect(flow.ahead.at(-1)!.reviewing).toBeGreaterThan(90)
  })

  it('makes no promise where nothing was concluded lately', () => {
    const flow = flowOf([step('2024-03-01T09:00', 'reviewing', 2)], {
      ...ZONE,
      until: at('2024-03-20T00:00'),
    })!
    expect(flow).toMatchObject({ pace: 0, clearedAt: null, ahead: [] })
  })
})

describe('the steps of all the questions', () => {
  const stage = (id: string, label: string | null, ...roleIds: string[]) => ({
    id,
    ...(label === null ? {} : { label }),
    selector: { kind: 'roleAt', nodeTypeId: 'class', roleIds },
    quorum: { type: 'any' },
  })
  const policy = (normal: unknown[], escalation: unknown[] = []) => ({
    mode: 'workflow',
    normal: { stages: normal },
    escalation: { stages: escalation },
  })

  it('are told once each by what they are called, in the order the longest route has them', () => {
    const steps = routeSteps(
      [
        { revisionId: 'r1', reviewPolicy: policy([stage('x', 'Class'), stage('y', 'Office')]) },
        {
          revisionId: 'r2',
          reviewPolicy: policy(
            [stage('p', 'Class'), stage('q', 'Major'), stage('r', 'Office')],
            [stage('s', 'Office'), stage('t', null, 'dean', 'tutor')],
          ),
        },
      ],
      (id) => `<${id}>`,
    )
    expect(steps.map(({ key, counted }) => [key, counted.length])).toEqual([
      ['normal:Class', 2],
      ['normal:Major', 1],
      ['normal:Office', 2],
      // the same people on the other route are another step
      ['escalation:Office', 1],
      ['escalation:<dean>,<tutor>', 1],
    ])
    expect(steps[4]!.roleNames).toEqual(['<dean>', '<tutor>'])
    expect(steps[2]!.counted).toEqual([
      { revisionId: 'r1', route: 'normal', stageId: 'y', step: 2 },
      { revisionId: 'r2', route: 'normal', stageId: 'r', step: 2 },
    ])
  })

  it('share one axis of time that nine in ten of the slowest fit within', () => {
    const { reach, steps } = timesOf([[3600, 7200, 10_800], [], [200_000]])
    expect(reach).toBe(96 * 3600)
    expect(steps[0]).toMatchObject({ middle: 7200 })
    expect(steps[1]).toBeNull()
    expect(steps[2]!.cells.reduce((sum, many) => sum + many, 0)).toBe(1)
    expect(timesOf([])).toEqual({ reach: 6 * 3600, steps: [] })
  })
})

describe('the reviewers of a step', () => {
  const told = (
    userId: string,
    itemId: string,
    judged: number,
    passed: number,
    place = '1.2.3',
  ) => ({
    userId,
    itemId,
    judged,
    passed,
    took: Array.from({ length: judged }, () => 3600),
    places: [place],
  })

  it('are held against what the claims they had usually come to', () => {
    const [first, second] = reviewerLines(
      [
        told('strict', 'easy', 50, 30),
        told('usual', 'easy', 50, 50),
        told('usual', 'hard', 100, 40, '1.2.4'),
      ],
      (place) => place.split('.'),
    )
    expect(first).toMatchObject({
      userId: 'usual',
      unitId: '2',
      judged: 150,
      passed: 90,
      middle: 3600,
    })
    expect(second).toMatchObject({ unitId: '3' })
    // eight in ten pass the easy one, four in ten the hard one
    expect(first!.expected).toBeCloseTo(80, 10)
    expect(first!.variance).toBeCloseTo(50 * 0.16 + 100 * 0.24, 10)
    expect(offBy(first!)).toBeCloseTo(10 / 150, 10)
    expect(isRare(second!)).toBe(true)
    expect(isRare(first!)).toBe(false)
    expect(chanceOf(second!, RARE)).toBeCloseTo((3.09 * Math.sqrt(8)) / 50, 10)
    // too few to say anything by
    expect(isCompared({ judged: 19 })).toBe(false)
  })

  it('are told with the nearest unit all of those claims come from', () => {
    expect(sharedUnit([['a', 'b', 'c']])).toBe('c')
    expect(
      sharedUnit([
        ['a', 'b', 'c'],
        ['a', 'b'],
      ]),
    ).toBe('b')
    expect(
      sharedUnit([
        ['a', 'b'],
        ['a', 'd'],
      ]),
    ).toBe('a')
    expect(sharedUnit([])).toBeNull()
  })
})
