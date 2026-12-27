import { describe, expect, it } from 'vitest'
import {
  countsOf,
  isTaken,
  manyTaken,
  nobody,
  type Selection,
  takenAt,
  takePerson,
  takeUnits,
  under,
} from '@qualy/web-table/choosing'
import { numbersIn } from '@qualy/web-table/numbers'
import { numbersListed } from '../src/client/roster/numbers-listed.ts'
import {
  additionOf,
  type Candidate,
  hereOf,
  homeOf,
  ruleOf,
  shutOut,
  type SourceUnit,
  usualTypes,
} from '../src/client/roster/adding.ts'

// Whom somebody is about to add, counted and told to the server without ever
// having read them all.

const unit = (
  id: string,
  parentId: string | null,
  students: readonly [free: number, gone: number, inside: number],
  over: Partial<SourceUnit> & { staff?: number } = {},
): SourceUnit => ({
  id,
  name: id,
  parentId,
  people: [
    { userTypeId: 'student', free: students[0], gone: students[1], inside: students[2] },
    { userTypeId: 'staff', free: over.staff ?? 0, gone: 0, inside: 0 },
  ],
  shut: over.shut ?? 'none',
})

const UNITS = [
  unit('college', null, [0, 0, 0], { staff: 3, shut: 'all' }),
  unit('2022', 'college', [0, 0, 0]),
  unit('a22', '2022', [30, 0, 0]),
  unit('2023', 'college', [0, 0, 0]),
  unit('a23', '2023', [2, 1, 30]),
  unit('b23', '2023', [1, 0, 34], { shut: 'some' }),
]
const STUDENTS = new Set(['student'])

type Taken = Selection<Candidate>
const NOBODY: Taken = nobody()
const counted = (units: readonly SourceUnit[], types: ReadonlySet<string>, selection: Taken) =>
  countsOf(units, hereOf(types), selection, ruleOf(types))

const person = (userId: string, unitId: string, over: Partial<Candidate> = {}): Candidate => ({
  userId,
  name: userId,
  businessNo: null,
  unitId,
  unitName: unitId,
  userTypeId: 'student',
  stands: 'free',
  removedAt: null,
  reason: null,
  ...over,
})

const after = (...acts: ((selection: Taken) => Taken)[]) =>
  acts.reduce((selection, act) => act(selection), NOBODY)
const unitTaken =
  (id: string, take = true, types = STUDENTS) =>
  (selection: Taken) =>
    takeUnits(counted(UNITS, types, selection), selection, ruleOf(types), under(UNITS, id), take)
const personTaken =
  (one: Candidate, take = true) =>
  (selection: Taken) =>
    takePerson(selection, one, ruleOf(STUDENTS), take)

const told = (selection: Taken, types = STUDENTS) => {
  const counts = counted(UNITS, types, selection)
  const rule = ruleOf(types)
  return {
    many: manyTaken(counts, selection, rule),
    at: takenAt(UNITS, counts, selection, rule).map(
      ({ unitId, many, whole }) => `${unitId} ${String(many)}${whole ? '' : ' of it'}`,
    ),
    asked: additionOf(UNITS, counts, selection, types),
  }
}

describe('whom to add', () => {
  it('counts what each unit still has, and everybody below it', () => {
    const { own, within } = counted(UNITS, STUDENTS, NOBODY)
    expect(own.get('2023')).toEqual({ free: 0, gone: 0, inside: 0, taken: 0 })
    expect(within.get('2023')).toEqual({ free: 3, gone: 1, inside: 64, taken: 0 })
    expect(within.get('college')?.free).toBe(33)
    // the staff are another kind, and nobody asked for them
    expect(counted(UNITS, new Set(['staff']), NOBODY).own.get('college')?.free).toBe(3)
  })

  it('takes a unit whole, less whoever is let go of, and says so in as few words', () => {
    const [ann, bob] = [person('ann', 'a23'), person('bob', 'a23')]
    const whole = after(unitTaken('2023'))
    expect(told(whole)).toEqual({
      many: 3,
      at: ['2023 3'],
      asked: {
        units: [{ unitId: '2023', whole: true }],
        userTypeIds: ['student'],
        except: [],
        userIds: [],
      },
    })
    expect(isTaken(whole, ann, ruleOf(STUDENTS))).toBe(true)

    const less = after(unitTaken('2023'), personTaken(ann, false))
    expect(isTaken(less, ann, ruleOf(STUDENTS))).toBe(false)
    expect(isTaken(less, bob, ruleOf(STUDENTS))).toBe(true)
    expect(told(less)).toMatchObject({
      many: 2,
      at: ['a23 1 of it', 'b23 1'],
      asked: { units: [{ unitId: '2023', whole: true }], except: ['ann'] },
    })
    // taken again: nothing is left of having been let go of
    expect(told(after(() => less, personTaken(ann)))).toEqual(told(whole))
    // and letting go of a unit forgets the ones let go of inside it
    expect(told(after(() => less, unitTaken('2023', false)))).toMatchObject({
      many: 0,
      asked: { userIds: [] },
    })
  })

  it('takes people one by one, and a unit is full once all of its are', () => {
    const one = after(personTaken(person('ann', 'b23')))
    // the only one there was: the unit reads as taken, and is asked for as the person
    expect(told(one)).toEqual({ many: 1, at: ['b23 1'], asked: { userIds: ['ann'] } })
    // the unit taken over them says it for both
    expect(told(after(() => one, unitTaken('b23'))).asked).toMatchObject({
      units: [{ unitId: 'b23', whole: true }],
      userIds: [],
    })
  })

  it('takes nobody back with their unit: whoever was taken off is taken by name', () => {
    const gone = person('zoe', 'a23', { stands: 'gone' })
    const both = after(unitTaken('a23'), personTaken(gone))
    expect(told(both)).toMatchObject({
      many: 3,
      at: ['a23 3'],
      asked: { units: [{ unitId: 'a23', whole: true }], userIds: ['zoe'] },
    })
    // the unit let go of leaves them taken
    expect(told(after(() => both, unitTaken('a23', false)))).toEqual({
      many: 1,
      at: ['a23 1 of it'],
      asked: { userIds: ['zoe'] },
    })
    // somebody of a kind that is not asked for does not go with their unit either
    const teacher = person('tom', 'college', { userTypeId: 'staff' })
    expect(isTaken(after(unitTaken('college')), teacher, ruleOf(STUDENTS))).toBe(false)
    expect(told(after(unitTaken('college'), personTaken(teacher))).many).toBe(34)
  })

  it('says how many could not hand everything in from where they stand', () => {
    const everybody = after(
      unitTaken('college'),
      personTaken(person('tom', 'college', { userTypeId: 'staff' })),
    )
    expect(
      shutOut(UNITS, counted(UNITS, STUDENTS, everybody), everybody, ruleOf(STUDENTS)),
    ).toEqual({
      all: 1,
      some: 1,
    })
  })

  it('begins where the roster was drawn from, with the kinds of person on it', () => {
    expect(homeOf(UNITS, counted(UNITS, STUDENTS, NOBODY))).toBe('2023')
    const nobodyYet = UNITS.map((one) => ({
      ...one,
      people: one.people.map((kind) => ({ ...kind, inside: 0 })),
    }))
    expect(homeOf(nobodyYet, counted(nobodyYet, STUDENTS, NOBODY))).toBe('college')
    const types = [
      { id: 'staff', name: 'Staff', system: false },
      { id: 'student', name: 'Student', system: false },
      { id: 'robot', name: 'System', system: true },
    ]
    expect(usualTypes({ units: UNITS, types }, [{ id: 'staff' }])).toEqual(['staff'])
    // nobody on it yet: the commonest kind, and never an account of the system's own
    expect(usualTypes({ units: UNITS, types }, [])).toEqual(['student'])
    expect(usualTypes({ units: UNITS, types: types.slice(2) }, [{ id: 'robot' }])).toEqual([])
  })
})

describe('a list of numbers that was pasted', () => {
  it('is read out of a column, a line, or a table with the names beside them', () => {
    expect(numbersIn('2023140101\n2023140102\r\n2023140101')).toEqual(['2023140101', '2023140102'])
    expect(numbersIn('E1700001, E1700002；E1700003、E1700004')).toHaveLength(4)
    expect(numbersIn('张三\t2023140101\n李四\t2023140102')).toEqual(['2023140101', '2023140102'])
  })

  it('is no list where there is one number or none', () => {
    expect(numbersIn('2023140101')).toEqual([])
    expect(numbersIn('张三 李四')).toEqual([])
    expect(numbersIn('软件 9 班')).toEqual([])
  })

  it('is cut to what an address has room for', () => {
    const many = Array.from({ length: 900 }, (_, at) => String(2_023_140_000 + at))
    expect(numbersListed(many)).toHaveLength(500)
    const long = Array.from({ length: 200 }, (_, at) => `N${String(at).padStart(59, '0')}`)
    expect(numbersListed(long).join(',').length).toBeLessThanOrEqual(6000)
    expect(numbersListed(['', 'x'.repeat(65), 'a1'])).toEqual(['a1'])
  })
})
