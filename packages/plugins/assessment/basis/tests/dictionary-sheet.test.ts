import { describe, expect, it } from 'vitest'
import type { Column } from '../src/dictionaries/columns.ts'
import { changesOf, keptOf, partsOf } from '../src/client/dictionaries/sheet/changes.ts'
import {
  changeOf,
  findingsOf,
  isLongRead,
  readThrough,
} from '../src/client/dictionaries/sheet/findings.ts'
import {
  blankRows,
  changeColumn,
  decide,
  insertColumns,
  insertRows,
  moveColumn,
  newColumnKey,
  newRowKey,
  removeColumns,
  removeRows,
  type Row,
  setKind,
  type Sheet,
  write,
} from '../src/client/dictionaries/sheet/state.ts'
import { createSheetStore } from '../src/client/dictionaries/sheet/store.ts'

// A list on somebody's page: what may be done to it, what taking that back
// comes to, and what of it goes to the server.

const COLUMNS: readonly Column[] = [
  { key: 'n', name: '名称', kind: 'text', prime: true },
  { key: 'l', name: '级别', kind: 'choice', prime: false, options: ['一级', '二级'] },
  { key: 'y', name: '年份', kind: 'number', prime: false },
]
const row = (key: string, position: number, n: string, l = '', y = ''): Row => {
  const cells = Object.fromEntries(Object.entries({ n, l, y }).filter(([, cell]) => cell !== ''))
  return { key, position, cells, was: cells }
}
const SHEET: Sheet = {
  columns: COLUMNS,
  rows: [
    row('a', 1, '甲赛', '一级', '2027'),
    row('b', 2, '乙赛', '二级', '2027'),
    row('c', 3, '丙赛', '', '2028'),
  ],
  imports: [],
}
const cell = (key: string, cells: Record<string, string>) => new Map([[key, cells]])
const names = ({ rows }: Pick<Sheet, 'rows'>) => rows.map(({ cells }) => cells['n'] ?? '')

describe('a list on somebody’s page', () => {
  it('has its cells written, and every other row stays the one it was', () => {
    const after = write(SHEET, cell('b', { l: '三级', y: '' }))
    expect(after.rows[1]!.cells).toEqual({ n: '乙赛', l: '三级' })
    expect(after.rows[0]).toBe(SHEET.rows[0])
    // what is written into a column that is chosen from may be chosen from then on
    expect(after.columns[1]!.options).toEqual(['一级', '二级', '三级'])
    // and what says the same is nothing done
    expect(write(SHEET, cell('a', { l: '一级' }))).toBe(SHEET)
  })

  it('takes rows between two others without moving either', () => {
    const { sheet, keys } = insertRows(SHEET, 1, [{ n: '丁赛' }, {}])
    expect(names(sheet)).toEqual(['甲赛', '丁赛', '', '乙赛', '丙赛'])
    expect(sheet.rows.map(({ position }) => position)).toEqual([1, 1 + 1 / 3, 1 + 2 / 3, 2, 3])
    expect(sheet.rows[1]).toMatchObject({ key: keys[0], was: null })
    expect(insertRows(SHEET, 0, [{}]).sheet.rows[0]!.position).toBe(0)
    expect(insertRows(SHEET, 3, [{}, {}]).sheet.rows.map(({ position }) => position)).toEqual([
      1, 2, 3, 4, 5,
    ])
    // where there is no room left between two of them, all are counted anew
    const close = { ...SHEET, rows: [row('a', 1, '甲'), row('b', 1 + 1e-8, '乙')] }
    expect(insertRows(close, 1, [{}]).sheet.rows.map(({ position }) => position)).toEqual([1, 2, 3])
  })

  it('asks what a file has otherwise, a cell at a time or all at once', () => {
    const [a, b, c] = SHEET.rows as [Row, Row, Row]
    const asked: Sheet = {
      ...SHEET,
      rows: [{ ...a, offered: { l: '三级', y: '2030' } }, { ...b, offered: { l: '一级' } }, c],
    }
    const one = decide(asked, 'file', { row: 'a', column: 'l' })
    expect(one.rows[0]).toMatchObject({ cells: { l: '三级', y: '2027' }, offered: { y: '2030' } })
    expect(one.columns[1]!.options).toContain('三级')
    const own = decide(asked, 'own')
    expect(own.rows.map(({ offered }) => offered)).toEqual([undefined, undefined, undefined])
    expect(own.rows[0]!.cells).toEqual(a.cells)
    expect(decide(asked, 'file').rows[0]!.cells).toMatchObject({ l: '三级', y: '2030' })
    // writing in the cell is an answer as well
    expect(write(asked, cell('b', { l: '二级' })).rows[1]!.offered).toBeUndefined()
  })

  it('has its columns changed, one of which always tells the rows apart', () => {
    const more = insertColumns(SHEET, 1, [
      { key: newColumnKey(), name: '主办', kind: 'text', prime: false },
    ])
    expect(more.columns.map(({ name }) => name)).toEqual(['名称', '主办', '级别', '年份'])
    const keyless = changeColumn(SHEET, 'n', { prime: false })
    expect(keyless.columns[0]!.prime).toBe(true)
    const less = removeColumns(SHEET, new Set(['n']))
    expect(less.columns.map(({ name, prime }) => [name, prime])).toEqual([
      ['级别', true],
      ['年份', false],
    ])
    // the last of them stays
    expect(removeColumns(SHEET, new Set(['n', 'l', 'y']))).toBe(SHEET)
    expect(moveColumn(SHEET, 2, 0).columns.map(({ key }) => key)).toEqual(['y', 'n', 'l'])
  })

  it('makes a column one to choose from of what stands in it, and lets go of the choices again', () => {
    const chosen = setKind(SHEET, new Set(['n', 'y']), 'choice')
    expect(chosen.columns.map(({ options }) => options)).toEqual([
      ['甲赛', '乙赛', '丙赛'],
      ['一级', '二级'],
      ['2027', '2028'],
    ])
    expect(setKind(chosen, new Set(['l']), 'text').columns[1]).toEqual({
      key: 'l',
      name: '级别',
      kind: 'text',
      prime: false,
    })
    const long = {
      ...SHEET,
      rows: Array.from({ length: 201 }, (_, n) => row(String(n), n, `第${String(n)}项`)),
    }
    expect(setKind(long, new Set(['n']), 'choice').columns[0]!.kind).toBe('text')
  })

  it('gives rows keys of their own, wherever the page is reached from', () => {
    expect(newRowKey()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[4-7][0-9a-f]{3}-[89ab][0-9a-f]{3}-/)
    const own = Object.getOwnPropertyDescriptor(Crypto.prototype, 'randomUUID')!
    delete (Crypto.prototype as { randomUUID?: unknown }).randomUUID
    try {
      expect(newRowKey()).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      )
    } finally {
      Object.defineProperty(Crypto.prototype, 'randomUUID', own)
    }
  })
})

describe('what of it is not saved', () => {
  const kept = keptOf(SHEET)

  it('is what is otherwise, and nothing that was put back', () => {
    expect(changesOf(kept, SHEET)).toEqual({ rows: [], removed: [] })
    const written = write(SHEET, cell('a', { y: '2029' }))
    expect(changesOf(kept, written).rows.map(({ key }) => key)).toEqual(['a'])
    expect(changesOf(kept, write(written, cell('a', { y: '2027' })))).toEqual({
      rows: [],
      removed: [],
    })
    const renamed = changeColumn(SHEET, 'y', { name: '年度' })
    expect(changesOf(kept, renamed)).toMatchObject({
      columns: [{}, {}, { name: '年度' }],
      rows: [],
    })
  })

  it('leaves out rows with nothing in them, and takes away one that was emptied', () => {
    const { sheet } = insertRows(SHEET, 3, [{}, { n: '丁赛' }])
    const emptied = write(sheet, cell('b', { n: '', l: '', y: '' }))
    const changes = changesOf(kept, removeRows(emptied, new Set(['c'])))
    expect(changes.rows.map(({ cells }) => cells)).toEqual([{ n: '丁赛' }])
    expect([...changes.removed].toSorted()).toEqual(['b', 'c'])
    // the lines an empty list begins with are nobody's until something is written in them
    const empty: Sheet = { ...SHEET, rows: blankRows(3) }
    expect(changesOf(keptOf(empty), empty)).toEqual({ rows: [], removed: [] })
    expect(changesOf(keptOf(empty), removeRows(empty, new Set([empty.rows[0]!.key])))).toEqual({
      rows: [],
      removed: [],
    })
  })

  it('goes in as many parts as it takes, the columns with the first', () => {
    const many: Sheet = {
      ...changeColumn(SHEET, 'y', { name: '年度' }),
      rows: Array.from({ length: 2_300 }, (_, n) => row(String(n), n, `第${String(n)}项`)),
    }
    const parts = partsOf(many.columns, changesOf(kept, many))
    expect(parts.map(({ rows }) => rows.length)).toEqual([1_000, 1_000, 300])
    expect(parts.map(({ columns }) => columns !== undefined)).toEqual([true, false, false])
    expect(parts[0]!.removed).toHaveLength(3)
    // long cells make for more of them
    const long: Sheet = {
      ...SHEET,
      rows: Array.from({ length: 500 }, (_, n) => row(String(n), n, '长'.repeat(2_000))),
    }
    expect(partsOf(long.columns, changesOf(kept, long)).length).toBeGreaterThan(2)
    // and nothing of a column that is gone goes with a row
    const less = write(removeColumns(SHEET, new Set(['y'])), cell('a', { l: '二级' }))
    expect(partsOf(less.columns, changesOf(kept, less))[0]!.rows[0]!.cells).toEqual({
      n: '甲赛',
      l: '二级',
    })
  })
})

describe('the acts on it', () => {
  const stand = { editionId: 'e1', revision: 4 }

  it('are taken back one by one, and done again', () => {
    const store = createSheetStore(SHEET, stand, 0)
    const told: boolean[] = []
    const stop = store.subscribe(() => told.push(store.get().unsaved))
    store.act((sheet) => write(sheet, cell('a', { y: '2029' })))
    store.act((sheet) => sheet)
    store.act((sheet) => removeRows(sheet, new Set(['b'])))
    expect(names(store.get().sheet)).toEqual(['甲赛', '丙赛'])
    store.undo()
    store.undo()
    expect(store.get()).toMatchObject({ unsaved: false, undoable: false, redoable: true })
    expect(store.get().sheet).toBe(SHEET)
    store.redo()
    expect(store.get().sheet.rows[0]!.cells['y']).toBe('2029')
    // something new done after taking back leaves nothing to do again
    store.act((sheet) => write(sheet, cell('c', { l: '一级' })))
    expect(store.get().redoable).toBe(false)
    stop()
    store.undo()
    expect(told).toEqual([true, true, true, false, true, true])
  })

  it('are saved part by part, and what is done meanwhile is still to be saved', () => {
    const store = createSheetStore(SHEET, stand, 2)
    store.act((sheet) => ({ ...write(sheet, cell('a', { y: '2029' })), imports: ['f'] }))
    const [part] = partsOf(store.get().sheet.columns, store.changes())
    store.act((sheet) => write(sheet, cell('b', { y: '2030' })))
    store.keep(part!, { editionId: 'e2', revision: 5 })
    expect(store.stand()).toEqual({ editionId: 'e2', revision: 5 })
    expect(store.changes().rows.map(({ key }) => key)).toEqual(['b'])
    expect(store.get().sheet.imports).toEqual([])
    // taken back after it was saved, it is a change again
    store.undo()
    store.undo()
    expect(store.changes().rows.map(({ key }) => key)).toEqual(['a'])
    // two rows were gone before, and one goes now
    store.act((sheet) => removeRows(sheet, new Set(['c'])))
    expect(store.removed()).toBe(3)
    store.issued()
    expect(store.removed()).toBe(0)
    expect(store.get()).toMatchObject({ unsaved: false, undoable: false })
    expect(store.get().sheet.rows.every((one) => one.was === one.cells)).toBe(true)
  })
})

describe('what is the matter with it', () => {
  it('is counted, and pointed out where most of a column says something', () => {
    const sheet: Sheet = {
      ...SHEET,
      columns: [...COLUMNS, { key: 'o', name: '备注', kind: 'text', prime: false }],
      rows: [
        ...SHEET.rows,
        {
          key: 'd',
          position: 4,
          cells: { n: '甲 赛', l: '其他', y: '约三十', o: '注' },
          was: null,
        },
        { ...row('e', 5, '戊赛', '一级', '2027'), cells: { n: '戊赛', l: '二级', y: '2027' } },
        { key: 'f', position: 6, cells: {} },
        { ...row('g', 7, '己赛', '一级', '2027'), offered: { l: '二级' } },
      ],
    }
    const found = findingsOf(sheet)
    expect(found).toMatchObject({
      rows: 6,
      blank: 1,
      odd: 1,
      offered: 1,
      added: 1,
      changed: 1,
    })
    expect(Object.fromEntries(found.blanks)).toEqual({ n: 0, l: 1, y: 0, o: 5 })
    // a column nearly nobody wrote in is no more than something to add
    expect([...found.wanting]).toEqual(['l'])
    expect(found.repeated.map((rows) => rows.map(({ key }) => key))).toEqual([['a', 'd']])
    expect(sheet.rows.map((one) => changeOf(sheet.columns, one))).toEqual([
      null,
      null,
      null,
      'added',
      'changed',
      null,
      null,
    ])
  })

  it('reads a long list a little at a time, and no row of it twice', async () => {
    const columns: Column[] = [{ key: 'd', name: 'd', kind: 'date', prime: true }]
    const rows = Array.from({ length: 5_000 }, (_, n): Row => {
      const cells = { d: n % 2 === 0 ? '2027-1-1' : '2027-02-30' }
      return { key: String(n), position: n, cells, was: cells }
    })
    const long: Sheet = { columns, rows, imports: [] }
    expect(isLongRead(long)).toBe(true)
    // one that is called off says so, and what was read of it stays read
    const off = new AbortController()
    off.abort()
    expect(await readThrough(long, off.signal)).toBe(false)
    expect(await readThrough(long, new AbortController().signal)).toBe(true)
    expect(isLongRead(long)).toBe(false)
    expect(findingsOf(long).odd).toBe(2_500)
    // another kind of column is another reading of every row
    expect(isLongRead({ ...long, columns: [{ ...columns[0]!, kind: 'text' }] })).toBe(true)
  })

  it('takes no longer than a glance for the longest list there may be', () => {
    const columns = Array.from({ length: 12 }, (_, n): Column => ({
      key: `k${String(n)}`,
      name: String(n),
      kind: n === 2 ? 'date' : 'text',
      prime: n === 0,
    }))
    const rows = Array.from({ length: 20_000 }, (_, n): Row => {
      const cells = Object.fromEntries(
        columns.map(({ key }, at) => [key, at === 2 ? '2027-1-1' : `${key} ${String(n)}`]),
      )
      return { key: String(n), position: n, cells, was: cells }
    })
    const long: Sheet = { columns, rows, imports: [] }
    findingsOf(long)
    const from = performance.now()
    const store = createSheetStore(long, { editionId: 'e', revision: 1 }, 0)
    store.act((sheet) => write(sheet, cell('77', { k3: 'x' })))
    findingsOf(store.get().sheet)
    expect(performance.now() - from).toBeLessThan(400)
  })
})
