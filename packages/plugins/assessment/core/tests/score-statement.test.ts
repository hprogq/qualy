import { beforeAll, describe, expect, it } from 'vitest'
import type { Claim, ClaimState } from '../src/client/claims/model.ts'
import type { ItemDto } from '../src/client/entry/model.ts'
import type { Standing } from '../src/client/entry/standing.ts'
import {
  barOf,
  type GroupRow,
  type Statement,
  statementOf,
  type StatementRow,
} from '../src/client/score/statement.ts'
import { chartOf, widthOf, spotAt, WIDE } from '../src/client/score/chart.ts'
import { ownStated } from '../src/client/score/own-stated.ts'
import { moveTitle, moveWords, type ScoreMove, signed } from '../src/client/score/moves.ts'
import { LOOSE, tieOf } from '../src/client/score/tie.ts'
import { speaks } from './support/speaks.ts'

// An account as a statement: whatever the round is shaped like, each line of
// it has to be the sum of the lines under it, and nothing somebody filed may
// be missing without a word.

speaks('zh-CN')

type Group = Standing['groups'][number]
type Line = Standing['lines'][number]

const group = (id: string, over: Partial<Group> = {}): Group => ({
  groupId: id,
  parentGroupId: null,
  name: id,
  itemsTotal: '0.00',
  childrenTotal: '0.00',
  raw: '0.00',
  final: '0.00',
  cap: null,
  floor: null,
  ...over,
})

const item = (id: string, groupId: string, over: object = {}): ItemDto =>
  ({
    id,
    title: id,
    scoreGroupId: groupId,
    sortOrder: 0,
    status: 'active',
    itemType: 'evidence',
    currentRevision: { entryChannels: ['participant'], scoringConfig: { calculator: {} } },
    ...over,
  }) as unknown as ItemDto

const byOfficeOnly = { currentRevision: { entryChannels: ['administrative'], scoringConfig: {} } }
const pays = (value: string) => ({
  currentRevision: {
    entryChannels: ['participant'],
    scoringConfig: { calculator: { config: { value } } },
  },
})

const claim = (id: string, of: ItemDto, state: ClaimState, over: object = {}): Claim =>
  ({
    id,
    item: of,
    path: [],
    name: [],
    state,
    course: null,
    fresh: false,
    worth: state === 'settled' ? '1.00' : null,
    entry: { source: 'self', status: 'x', supplement: null },
    ...over,
  }) as unknown as Claim

/** the reader's own claims as their statement takes them, while the round is running */
const stated = (claims: readonly Claim[]) => claims.map((one) => ownStated(one, false))

const counts = (
  of: ItemDto,
  entryId: string,
  value: string,
  kind: Line['kind'] = 'entry',
): Line => ({
  lineId: `entry:${entryId}`,
  kind,
  label: of.title,
  value,
  itemId: of.id,
  provenance: { entryId },
})

const account = (
  total: string,
  groups: readonly Group[],
  lines: readonly Line[] = [],
): Standing => ({
  total,
  groups,
  lines,
})

/** every group is what the lines right under it come to, and the total what the top ones do */
const addsUp = (statement: Statement) => {
  const rows = statement.sections.flatMap((section) => section.rows)
  const directly = (from: number, depth: number) => {
    let sum = 0
    for (const row of rows.slice(from)) {
      if (row.depth < depth) break
      if (row.depth === depth) sum += row.cents
    }
    return sum
  }
  rows.forEach((row, index) => {
    if (row.kind === 'group')
      expect([row.name, directly(index + 1, row.depth + 1)]).toEqual([row.name, row.cents])
  })
  const top = rows.filter((row) => row.depth === 0).reduce((sum, row) => sum + row.cents, 0)
  expect(top + (statement.limit?.cents ?? 0)).toBe(statement.totalCents)
}

const drawn = (rows: readonly StatementRow[]) =>
  rows.map((row) =>
    row.kind === 'group'
      ? `${'  '.repeat(row.depth)}[${row.name}] ${row.cents}`
      : row.kind === 'cut'
        ? `${'  '.repeat(row.depth)}${row.rule} ${row.cents}`
        : `${'  '.repeat(row.depth)}${row.title} ${row.cents} ${row.standing}`,
  )

describe('the statement of an account', () => {
  const contest = item('contest', 'study')
  const grades = item('grades', 'study', byOfficeOnly)
  const service = item('service', 'practice')
  const base = item('base', 'conduct', { itemType: 'constant' })
  const never = item('never', 'arts')
  const own = item('own', 'paper', pays('-1.00'))
  const items = [contest, grades, service, base, never, own]
  const claims = [
    claim('c1', contest, 'refused'),
    claim('c2', contest, 'settled'),
    claim('c3', contest, 'review'),
    claim('c4', contest, 'draft'),
    claim('c5', contest, 'todo', { entry: { source: 'self', supplement: {} } }),
    claim('g1', grades, 'settled', {
      entry: { source: 'record', supplement: null },
      worth: '6.00',
    }),
    claim('s1', service, 'settled', { worth: '2.00' }),
    claim('o1', own, 'settled', { worth: '-1.00' }),
    // given up before it was ever handed in: no line speaks of it
    claim('c6', contest, 'gone'),
    claim('c7', contest, 'gone'),
  ]
  const standing = account(
    '9.00',
    [
      group('study', { parentGroupId: 'paper', cap: '10.00', raw: '7.00', final: '7.00' }),
      group('practice', { parentGroupId: 'conduct', cap: '1.00', raw: '2.00', final: '1.00' }),
      group('conduct', { parentGroupId: 'paper', cap: '5.00', raw: '4.00', final: '4.00' }),
      group('arts', { parentGroupId: 'paper', cap: '5.00' }),
      group('empty', { parentGroupId: 'paper', cap: '5.00' }),
      group('paper', { cap: '9.00', raw: '10.00', final: '9.00' }),
    ],
    [
      counts(contest, 'c2', '1.00'),
      counts(contest, 'c1', '0.00', 'excluded-evidence'),
      counts(contest, 'c7', '0.00', 'excluded-evidence'),
      counts(grades, 'g1', '6.00'),
      counts(service, 's1', '2.00'),
      { lineId: 'derived:base', kind: 'derived', label: 'base', value: '3.00', itemId: 'base' },
      counts(own, 'o1', '-1.00'),
    ],
  )
  let statement: Statement
  // what a claim says of itself is said in the language of the page
  beforeAll(() => {
    statement = statementOf({ account: standing, items, claims: stated(claims) })
  })

  it('stands every question somebody has anything on under its groups, and what a limit took under those', () => {
    expect(statement.sections.map(({ id }) => id)).toEqual([null, 'study', 'conduct', 'arts'])
    expect(drawn(statement.sections.flatMap(({ rows }) => rows))).toEqual([
      // the question the whole round holds itself comes first, in no group
      'own -100 filed',
      '[study] 700',
      '  contest 100 filed',
      '  grades 600 recorded',
      '[conduct] 400',
      '  base 300 granted',
      '  [practice] 100',
      '    service 200 filed',
      '    cap -100',
      // nothing in it yet, and still one of the places points can come from
      '[arts] 0',
    ])
    expect(statement.limit).toMatchObject({ rule: 'cap', cents: -100 })
    expect(statement.fullCents).toBe(900)
    addsUp(statement)
  })

  it('lists the claims that count first, then what may still, and the ones it speaks of as gone', () => {
    const [, study] = statement.sections
    const [, row] = study!.rows
    expect(row).toMatchObject({
      counted: 1,
      off: [
        { as: 'asked', many: 1 },
        { as: 'review', many: 1 },
        { as: 'draft', many: 1 },
        { as: 'refused', many: 1 },
      ],
    })
    expect(row?.kind === 'item' && row.claims.map(({ id }) => id)).toEqual([
      'c2',
      'c5',
      'c3',
      'c4',
      'c1',
      'c7',
    ])
    expect(statement.claims).toEqual(['o1', 'c2', 'c5', 'c3', 'c4', 'c1', 'c7', 'g1', 's1'])
    expect([statement.waiting, statement.drafts]).toEqual([2, 1])
  })

  it('draws what a group holds within its limit, and what went past it beside that', () => {
    const rows = statement.sections.flatMap(({ rows: all }) => all)
    const bar = (id: string) => barOf(rows.find((row) => row.id === id) as GroupRow)
    expect(bar('study')).toEqual({ within: 1, full: 0.7, beyond: 0 })
    expect(bar('practice')).toEqual({ within: 0.5, full: 1, beyond: 0.5 })
    expect(bar('arts')).toEqual({ within: 1, full: 0, beyond: 0 })
    // a hair past the limit is still seen; less than nothing is nothing
    const row = rows.find((one) => one.id === 'study') as GroupRow
    expect(barOf({ ...row, rawCents: 1001 })!.beyond).toBeGreaterThan(0.05)
    expect(barOf({ ...row, cents: -50, rawCents: -50 })!.full).toBe(0)
    // worth nothing, or without a limit: there is nothing to fill
    expect(barOf({ ...row, capCents: 0 })).toBeNull()
    expect(barOf({ ...row, capCents: null })).toBeNull()
  })

  it('names a question that was withdrawn, and one it was never handed', () => {
    const stopped = item('stopped', 'a', { status: 'voided' })
    const untouched = item('untouched', 'a', { status: 'voided' })
    const told = statementOf({
      account: account(
        '2.00',
        [group('a'), group('b')],
        [
          {
            lineId: 'item:stopped:voided',
            kind: 'item-voided',
            label: 'x',
            value: '0.00',
            itemId: 'stopped',
          },
          counts(item('elsewhere', 'gone-group'), 'z', '2.00'),
        ],
      ),
      items: [stopped, untouched, item('other', 'b')],
      claims: stated([claim('s', stopped, 'review', { worth: null })]),
    })
    expect(drawn(told.sections.flatMap(({ rows }) => rows))).toEqual([
      'elsewhere 200 filed',
      '[a] 0',
      '  stopped 0 withdrawn',
      '[b] 0',
    ])
    // what is under review on a withdrawn question counts for nothing any more
    expect(told.waiting).toBe(0)
  })

  it('says a minimum as it says a limit', () => {
    const late = item('late', 'a')
    const told = statementOf({
      account: account(
        '-1.00',
        [group('a', { floor: '-1.00', raw: '-3.00', final: '-1.00' }), group('b')],
        [counts(late, 'l', '-3.00')],
      ),
      items: [late, item('other', 'b')],
      claims: stated([claim('l', late, 'settled', { worth: '-3.00' })]),
    })
    expect(drawn(told.sections[0]!.rows)).toEqual(['[a] -100', '  late -300 filed', '  floor 200'])
    addsUp(told)
  })
})

describe('the full marks of a round', () => {
  const full = (items: readonly ItemDto[], groups: readonly Group[]) =>
    statementOf({ account: account('5.00', groups), items, claims: [] }).fullCents
  const a = group('a', { cap: '10.00', raw: '5.00', final: '5.00' })
  const inA = item('q-a', 'a')

  it('are read off how it is set up, never off how far anyone has got', () => {
    // a group that adds and has no limit: none before its first point, and none after
    expect(full([inA, item('q-x', 'x')], [a, group('x')])).toBeNull()
    expect(
      full([inA, item('q-x', 'x')], [a, group('x', { final: '6.00', raw: '6.00' })]),
    ).toBeNull()
    // what can only take away adds nothing to them
    const taking = [item('q-x', 'x', pays('-0.50')), item('q-y', 'x', { status: 'voided' })]
    expect(full([inA, ...taking], [a, group('x')])).toBe(1000)
    // a minimum is part of the most a group can come to
    expect(full([inA, ...taking], [a, group('x', { floor: '1.00' })])).toBe(1100)
    // no limit of its own, and one on every group inside it
    expect(
      full(
        [inA, item('q1', 'x1'), item('q2', 'x2')],
        [
          a,
          group('x'),
          group('x1', { parentGroupId: 'x', cap: '4.00' }),
          group('x2', { parentGroupId: 'x', cap: '6.00' }),
        ],
      ),
    ).toBe(2000)
  })

  it('divides them among the top groups only where those are all of it, and few enough to name', () => {
    const many = (count: number, over: (n: number) => Partial<Group> = () => ({})) => {
      const groups = Array.from({ length: count }, (_, n) =>
        group(`g${String(n)}`, { cap: '10.00', ...over(n) }),
      )
      return {
        groups,
        items: groups.map(({ groupId }) => item(`q-${groupId}`, groupId)),
      }
    }
    const of = ({ groups, items }: ReturnType<typeof many>, extra: readonly ItemDto[] = []) =>
      statementOf({ account: account('0.00', groups), items: [...items, ...extra], claims: [] })
    expect(of(many(3)).band).toHaveLength(3)
    expect(of(many(1)).band).toBeNull()
    expect(of(many(7)).band).toBeNull()
    expect(of(many(3, (n) => (n === 1 ? { cap: null } : {}))).band).toBeNull()
    // one worth nothing has no width; the others are still all of the total
    expect(of(many(3, (n) => (n === 1 ? { cap: '0.00' } : {}))).band).toHaveLength(2)
    // and a question in no group that may add is a part the bar would leave out
    expect(of(many(3), [item('loose', 'nowhere')]).band).toBeNull()
    // more groups than can be read at once stand folded
    expect(of(many(8)).folds).toBe(false)
    expect(of(many(9)).folds).toBe(true)
  })
})

describe('the line of a total', () => {
  const day = (at: number) => String(Math.floor(at / 86_400_000))
  const point = (n: number, days: number, total: number) => ({
    position: String(n),
    at: days * 86_400_000,
    total,
  })

  it('gives every change the same room, however long nothing happened before it', () => {
    const chart = chartOf(
      [point(0, 0, 0), point(1, 1, 80), point(2, 180, 82), point(3, 180, 81), point(4, 181, 90)],
      day,
      day,
    )!
    // the beginning is left out, or the first large amount would flatten the rest
    expect(chart.spots.map(({ total, x }) => [total, x])).toEqual([
      [80, 0],
      [82, 86],
      [81, 172],
      [90, 258],
    ])
    expect(chart.spots[0]!.y).toBeGreaterThan(chart.spots[3]!.y)
    expect(chart.days.map(({ at, x }) => [day(at), x])).toEqual([
      ['1', 0],
      ['180', 86],
      ['181', 258],
    ])
    expect(spotAt(chart, 180).position).toBe('3')
    expect(spotAt(chart, -4).position).toBe('1')
  })

  it('draws the one change there is from where it began, and nothing where there is none', () => {
    expect(chartOf([point(0, 0, 0), point(1, 3, 5)], day, day)!.spots).toHaveLength(2)
    expect(chartOf([point(0, 0, 0)], day, day)).toBeNull()
    expect(chartOf([], day, day)).toBeNull()
  })

  it('names no two days over each other, and marks no change it has no room for', () => {
    // in the longest a day is written in either language
    for (const name of ['2024年12月27日', 'Dec 27, 2024'])
      for (const changes of [200, 23, 9]) {
        const chart = chartOf(
          Array.from({ length: changes }, (_, n) =>
            point(n, Math.floor(n / 6) + (n > 20 ? 5 : 0), n),
          ),
          day,
          () => name,
        )!
        const wide = widthOf(name)
        const starts = chart.days.map(({ x, ends }) => (ends ? x - wide : x))
        expect(starts.slice(1).every((x, at) => x >= starts[at]! + wide)).toBe(true)
        expect(starts.every((x) => x >= 0 && x + wide <= WIDE)).toBe(true)
        expect(chart.marked).toBe(changes < 40)
      }
  })
})

describe('what moved a total', () => {
  const move = (over: Partial<ScoreMove>): ScoreMove => ({
    position: '1',
    at: '2026-05-01T00:00:00Z',
    kind: 'approved',
    claims: [
      { entryId: 'c1', itemTitle: '志愿服务', name: [{ label: null, value: '图书馆整理' }] },
    ],
    named: [],
    count: 1,
    by: '1.00',
    total: '5.00',
    held: null,
    ...over,
  })

  it('is said by the claim, the question or the group it was about, and how many', () => {
    expect(moveTitle(move({}))).toBe('图书馆整理')
    expect(moveTitle(move({ count: 5 }))).toBe('图书馆整理等 5 条')
    expect(moveTitle(move({ claims: [{ entryId: 'c1', itemTitle: '志愿服务', name: [] }] }))).toBe(
      '志愿服务',
    )
    const paper = { claims: [], named: [{ id: 'g', name: '文体表现' }] }
    expect(moveTitle(move({ ...paper, kind: 'group-limited' }))).toBe('文体表现')
    expect(moveTitle(move({ ...paper, kind: 'item-rescored', count: 3 }))).toBe('文体表现等 3 项')
    expect(moveTitle(move({ claims: [], count: 0, kind: 'begun' }))).toBe('自动计分')
  })

  it('gives the reason it is not what the claim is worth', () => {
    const says = (over: Partial<ScoreMove>) => moveWords(move(over)).join('，')
    expect(says({})).toBe('审核通过')
    expect(says({ held: 'limit', by: '0.00' })).toBe('审核通过，超出分组上限')
    expect(says({ held: 'limit', by: '0.30' })).toBe('审核通过，部分超出分组上限')
    expect(says({ held: 'limit', by: '0.00', kind: 'revoked' })).toBe('撤销认定，受分组上限影响')
    expect(says({ held: 'not-counted', by: '0.00' })).toBe('审核通过，按计分规则未计入')
    expect(says({ held: 'not-counted', by: '0.40' })).toBe('审核通过，按计分规则只计入部分申报')
  })

  it('is written with its sign', () => {
    expect([signed('1.00'), signed('-0.50'), signed('0.00')]).toEqual(['+1.00', '−0.50', '0.00'])
  })

  it('is tied to its claims, and a claim to every change about it', () => {
    const moves = [
      move({ position: '9', kind: 'redetermined' }),
      move({ position: '5', claims: [{ entryId: 'c2', itemTitle: '', name: [] }] }),
      move({ position: '2' }),
    ]
    expect(tieOf(null, moves)).toBe(LOOSE)
    expect([...tieOf({ claim: 'c1' }, moves).moves]).toEqual(['9', '2'])
    expect([...tieOf({ move: '5' }, moves).claims]).toEqual(['c2'])
    // one on a page not read yet still shows on the line
    expect([...tieOf({ move: '1' }, moves).moves]).toEqual(['1'])
  })
})
