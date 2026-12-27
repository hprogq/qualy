import { describe, expect, it } from 'vitest'
import { orgTypesInOrder } from '@qualy/org-contract'
import { type OrgNode, shapeOf, standsBelow, withinOf } from '../src/client/shape.ts'
import { LINE, partitionOf } from '../src/client/structure/partition.ts'
import {
  MOST_AT_ONCE,
  namesRepeated,
  spreadNames,
  yearIn,
} from '../src/client/structure/spread-names.ts'

// What the page of the structure works out by itself: names written in runs,
// the order of the kinds, and the drawing of the whole.

const kind = (id: string, sortOrder = 0) => ({ id, name: id, sortOrder, createdAt: '' })
const rule = (parentTypeId: string, childTypeId: string) => ({ parentTypeId, childTypeId })

describe('names written down for many units', () => {
  it('makes a unit of each line, and a run of them of one with numbers', () => {
    expect(spreadNames('A\n\n  B  \nClass {1-3}')).toEqual([
      'A',
      'B',
      'Class 1',
      'Class 2',
      'Class 3',
    ])
    // as many figures as the first is written in, and full-width marks as well
    expect(spreadNames('{08-10}班')).toEqual(['08班', '09班', '10班'])
    expect(spreadNames('｛2～3｝组')).toEqual(['2组', '3组'])
    // a run that goes nowhere is none, and one that goes on for ever is cut to be refused
    expect(spreadNames('{5-1}')).toEqual([])
    expect(spreadNames('{1-9999}')).toHaveLength(MOST_AT_ONCE + 1)
    expect(spreadNames('A {1 - 2')).toEqual(['A {1 - 2'])
  })

  it('finds the ones that are there twice, or already', () => {
    expect(namesRepeated(['A', 'B', 'A', 'C'], new Set(['C']))).toEqual(['A', 'C'])
    expect(namesRepeated(['A', 'B'], new Set())).toEqual([])
  })

  it('knows a year and the next one', () => {
    expect(yearIn('软件2023级1班')).toEqual(['2023', '2024'])
    expect(yearIn('三年级')).toBeNull()
  })
})

describe('the kinds of units', () => {
  it('stand in the order of the rules, the ones that lead on first', () => {
    const rules = [
      rule('school', 'college'),
      rule('college', 'office'),
      rule('college', 'grade'),
      rule('grade', 'class'),
    ]
    const kinds = ['class', 'office', 'grade', 'college', 'school'].map((id) => kind(id))
    expect(orgTypesInOrder(kinds, rules).map(({ id }) => id)).toEqual([
      'school',
      'college',
      'grade',
      'office',
      'class',
    ])
  })

  it('close no circle, however long', () => {
    const rules = [rule('a', 'b'), rule('b', 'c')]
    expect(standsBelow(rules, 'c', 'a')).toBe(true)
    expect(standsBelow(rules, 'a', 'c')).toBe(false)
    expect(standsBelow(rules, 'a', 'a')).toBe(false)
    // one that is there all the same is not walked for ever
    expect(standsBelow([...rules, rule('c', 'a')], 'z', 'a')).toBe(false)
  })
})

/** a school of `colleges`, each with `classes` right under it, some of them with people */
const school = (colleges: number, classes: number, people = 30) => {
  const node = (id: string, parentId: string | null, orgTypeId: string): OrgNode => ({
    id,
    name: id,
    parentId,
    orgTypeId,
    depth: 0,
    sortOrder: 0,
    manageable: true,
    subtreeManageable: true,
    subtreeVisible: true,
  })
  const nodes = [node('school', null, 'school')]
  const headcounts: Record<string, number> = {}
  for (let c = 0; c < colleges; c += 1) {
    nodes.push(node(`c${String(c)}`, 'school', 'college'))
    for (let k = 0; k < classes; k += 1) {
      nodes.push(node(`c${String(c)}-${String(k)}`, `c${String(c)}`, 'class'))
      headcounts[`c${String(c)}-${String(k)}`] = k * people
    }
  }
  return shapeOf({
    locale: 'zh-CN',
    nodes,
    rootIds: ['school'],
    types: [kind('school'), kind('college'), kind('grade'), kind('class')],
    rules: [
      rule('school', 'college'),
      rule('college', 'grade'),
      rule('grade', 'class'),
      rule('college', 'class'),
    ],
    headcounts,
  })
}

describe('the drawing of the whole', () => {
  it('gives every unit room to be read, more to the ones with more people, and leaves no gap', () => {
    const shape = school(3, 4)
    const { blocks, columns, room } = partitionOf(shape, shape.roots[0]!, 400)
    expect(blocks).toHaveLength(16)
    const at = new Map(blocks.map((block) => [block.node.id, block]))
    expect(at.get('school')).toMatchObject({ from: 0, tall: 1 })
    expect(at.get('c0-3')!.tall).toBeGreaterThan(at.get('c0-1')!.tall)
    for (const block of blocks) expect(block.tall * room).toBeGreaterThanOrEqual(LINE - 0.001)
    for (const parent of blocks) {
      const under = blocks.filter(({ node }) => node.parentId === parent.node.id)
      if (under.length === 0) continue
      expect(under.reduce((sum, { tall }) => sum + tall, 0)).toBeCloseTo(parent.tall, 9)
      expect(under[0]!.from).toBeCloseTo(parent.from, 9)
    }
    // classes stand where classes can stand at most, past the column of the years
    expect(at.get('c0-1')).toMatchObject({ level: 3, wireFrom: 2 })
    expect(columns.map(({ kinds }) => kinds.map(({ many }) => many))).toEqual([[1], [3], [], [12]])
    expect(columns.reduce((sum, { width }) => sum + width, 0)).toBeCloseTo(1, 9)
  })

  it('stops a level earlier where there are too many to be told apart, and goes on from any of them', () => {
    const shape = school(20, 30)
    const whole = partitionOf(shape, shape.roots[0]!, 620)
    expect(whole.blocks).toHaveLength(21)
    expect(whole.blocks.filter(({ more }) => more)).toHaveLength(20)
    const one = partitionOf(shape, shape.byId.get('c3')!, 620)
    expect(one.blocks).toHaveLength(31)
    expect(one.blocks.some(({ more }) => more)).toBe(false)
  })

  it('draws them alike where nobody may say how many people there are', () => {
    const told = school(2, 3)
    const shape = { ...told, people: null }
    const { blocks } = partitionOf(shape, shape.roots[0]!, 400)
    const talls = blocks.filter(({ node }) => node.orgTypeId === 'class').map(({ tall }) => tall)
    expect(Math.max(...talls) - Math.min(...talls)).toBeLessThan(1e-9)
  })

  it('counts everybody under a unit once, from where the reader begins to see it', () => {
    const shape = school(2, 3, 10)
    expect(shape.people!.all('school')).toBe(60)
    expect(shape.people!.own('school')).toBe(0)
    expect(withinOf(shape, 'c1').map(({ id }) => id)).toEqual(['c1', 'c1-0', 'c1-1', 'c1-2'])
    expect(shape.pairs('college', 'class')).toBe(6)
  })
})
