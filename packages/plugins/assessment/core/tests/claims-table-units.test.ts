import { describe, expect, it } from 'vitest'
import { treeOf } from '../src/claims-table/units.ts'
import { unitLines } from '../src/client/table/unit-lines.ts'

// The units beside a table: where the round has its people, whatever the
// organization has made of those units since.

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`
const at = (...units: readonly number[]) => units.map(id)
const named = (n: number, name: string, sortOrder = 0) => ({ id: id(n), name, sortOrder })

describe('the units people of a table stand in', () => {
  it('are read down the page: each under its own, and beside its siblings in their order', () => {
    const tree = treeOf(
      [
        { units: at(1, 3, 10), many: 2 },
        { units: at(1, 3, 9), many: 4 },
        { units: at(1, 2), many: 1 },
        { units: at(1, 2, 11), many: 5 },
      ],
      [
        named(1, '软件学院'),
        named(2, '2022级', 2),
        named(3, '2023级', 1),
        named(9, '软件9班'),
        named(10, '软件10班'),
        named(11, '软件11班'),
      ],
    )
    expect(tree.map(({ name, parentId, many, within }) => [name, parentId, many, within])).toEqual([
      ['软件学院', null, 0, 12],
      ['2023级', id(1), 0, 6],
      ['软件9班', id(3), 4, 4],
      ['软件10班', id(3), 2, 2],
      ['2022级', id(1), 1, 6],
      ['软件11班', id(2), 5, 5],
    ])
    // a unit everybody is in is no choice
    expect(unitLines(tree).map(({ name, depth }) => [name, depth])).toEqual([
      ['2023级', 0],
      ['软件9班', 1],
      ['软件10班', 1],
      ['2022级', 0],
      ['软件11班', 1],
    ])
  })

  it('are listed once where a unit moved between two admissions, and counted where people stand', () => {
    const tree = treeOf(
      [
        { units: at(1, 2, 9), many: 36 },
        { units: at(1, 3, 9), many: 2 },
        { units: at(1, 3, 8), many: 30 },
      ],
      [named(1, '学院'), named(2, '甲系'), named(3, '乙系'), named(8, '8班'), named(9, '9班')],
    )
    expect(tree.map(({ name, parentId, many, within }) => [name, parentId, many, within])).toEqual([
      ['学院', null, 0, 68],
      ['甲系', id(1), 0, 36],
      ['9班', id(2), 38, 38],
      ['乙系', id(1), 0, 32],
      ['8班', id(3), 30, 30],
    ])
  })

  it('leaves out a unit that is no longer there, and keeps those below it', () => {
    const tree = treeOf([{ units: at(1, 2, 9), many: 3 }], [named(1, '学院'), named(9, '9班')])
    expect(tree.map(({ name, parentId }) => [name, parentId])).toEqual([
      ['学院', null],
      ['9班', id(1)],
    ])
  })
})
