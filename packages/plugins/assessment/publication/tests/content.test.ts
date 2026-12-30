import { describe, expect, it } from 'vitest'
import type { PersonAsOf, RoundAsOf } from '@qualy/plugin-assessment/plugin'
import { audienceFits, audienceOver, defaultAudience, WHOLE } from '../src/audience.ts'
import { differencesOf, freeze, heldOf, isWhole, sameFrame } from '../src/content.ts'
import { groupsAround, groupsInOrder, itemsInOrder, mainGroups } from '../src/paper.ts'

// Taking a copy of a round and telling two of them apart, with rounds made up
// for it.

const LINE = { lineId: 'l', kind: 'entry', label: 'line' } as const

const person = (
  name: string,
  values: readonly (readonly [item: string, value: string, entry?: string])[],
  over: Partial<PersonAsOf> = {},
): PersonAsOf => {
  const total = values.reduce((sum, [, value]) => sum + Math.round(Number(value) * 100), 0)
  return {
    participantId: `p-${name}`,
    userId: `u-${name}`,
    displayName: name,
    businessNo: null,
    units: [{ id: 'class', typeId: 'class', name: 'Class' }],
    claims: values.flatMap(([itemId, worth, entryId]) =>
      entryId === undefined
        ? []
        : [
            {
              entryId,
              itemId,
              source: 'participant',
              status: 'approved',
              revisionId: `${entryId}-1`,
              submittedRevisionId: `${entryId}-1`,
              recognitionId: `${entryId}-r`,
              recognition: { level: 1 },
              filedAt: 1_000,
              decidedAt: 2_000,
              worth,
            },
          ],
    ),
    account: {
      total: (total / 100).toFixed(2),
      groups: [
        {
          groupId: 'sheet',
          parentGroupId: null,
          depth: 0,
          name: 'Sheet',
          itemsTotal: (total / 100).toFixed(2),
          childrenTotal: '0.00',
          raw: (total / 100).toFixed(2),
          final: (total / 100).toFixed(2),
          cap: null,
          floor: null,
        },
      ],
      lines: values.map(([itemId, value, entryId], at) => ({
        ...LINE,
        lineId: `l${at}`,
        value,
        itemId,
        ...(entryId === undefined ? {} : { provenance: { entryId } }),
      })),
    },
    unscorable: [],
    ...over,
  }
}

const item = (id: string, over: Partial<RoundAsOf['items'][number]> = {}) => ({
  id,
  title: `Question ${id}`,
  type: 'evidence',
  status: 'active' as const,
  groupId: 'sheet',
  order: 0,
  revisionId: `${id}-1`,
  revisionNo: 1,
  channels: ['participant'] as const,
  calculator: 'fixed@1',
  planHash: 'plan',
  ...over,
})

const round = (people: readonly PersonAsOf[], over: Partial<RoundAsOf> = {}): RoundAsOf => ({
  name: 'Round',
  timezone: 'Asia/Shanghai',
  materialRange: '[2026-03-01,2026-09-01)',
  groups: [{ id: 'sheet', parentId: null, name: 'Sheet', cap: null, floor: null, order: 0 }],
  items: [item('a'), item('b')],
  unitTypes: [{ id: 'class', name: 'Class' }],
  people,
  ...over,
})

const taken = (of: RoundAsOf) => {
  const frozen = freeze(of)
  if ('unscored' in frozen) throw new Error('some of it cannot be scored')
  return frozen
}

describe('taking a copy', () => {
  it('names everybody it cannot be taken for, and is not taken without them', () => {
    const broken = person('B', [], { account: null, unscorable: ['b', 'gone'] })
    expect(freeze(round([person('A', [['a', '1.00']]), broken]))).toEqual({
      unscored: [{ displayName: 'B', businessNo: null, items: ['Question b', 'gone'] }],
    })
  })

  it('is not taken of an account whose lines do not make its total', () => {
    const wrong = person('A', [['a', '1.00']])
    expect(() =>
      freeze(round([{ ...wrong, account: { ...wrong.account!, total: '1.01' } }])),
    ).toThrow('make 1.00')
  })

  it('adds up what each question came to, exactly', () => {
    const { accounts } = taken(
      round([
        person('A', [
          ['a', '0.10', 'e1'],
          ['a', '0.20', 'e2'],
          ['b', '-1.50', 'e3'],
        ]),
      ]),
    )
    expect(accounts[0]).toMatchObject({
      total: '-1.20',
      groups: { sheet: '-1.20' },
      items: { a: '0.30', b: '-1.50' },
    })
  })

  it('has one hash for one content, in whatever order it arrives', () => {
    const one = person('A', [
      ['a', '1.00', 'e1'],
      ['b', '2.00', 'e2'],
    ])
    const turned = { ...one, claims: [...one.claims].reverse() }
    expect(taken(round([turned])).hash).toBe(taken(round([one])).hash)
    expect(taken(round([{ ...one, displayName: 'B' }])).hash).not.toBe(taken(round([one])).hash)
  })

  it('knows when it is not what was taken any more', () => {
    const copy = taken(round([person('A', [['a', '1.00', 'e1']]), person('B', [['a', '2.00']])]))
    const [a, b] = copy.accounts as [(typeof copy.accounts)[number], (typeof copy.accounts)[number]]
    // kept as json and read back, it is the same
    expect(isWhole(JSON.parse(JSON.stringify(copy)))).toBe(true)
    expect(isWhole({ ...copy, accounts: [a] })).toBe(false)
    expect(isWhole({ ...copy, accounts: [{ ...a, total: '9.00' }, b] })).toBe(false)
    expect(isWhole({ ...copy, accounts: [{ ...a, displayName: 'C' }, b] })).toBe(false)
    expect(isWhole({ ...copy, round: { ...copy.round, name: 'Another' } })).toBe(false)
  })

  it('describes how the results lie', () => {
    const { figures } = taken(
      round([
        person('A', [['a', '-0.50']]),
        person('B', [['a', '0.00']]),
        person('C', [['a', '2.00']]),
        person('D', [['a', '9.99']]),
      ]),
    ).round
    expect(figures).toMatchObject({
      people: 4,
      highest: '9.99',
      lowest: '-0.50',
      mean: '2.87',
      median: '1.00',
      zero: 1,
    })
    const steps = figures.spread
    expect(steps[0]!.from).toBe('-0.50')
    expect(steps.reduce((sum, { people }) => sum + people, 0)).toBe(4)
    // no gap and no overlap from one to the next
    for (const [at, step] of steps.slice(1).entries()) {
      expect(Number(step.from) - Number(steps[at]!.to)).toBeCloseTo(0.01)
    }
    const alike = taken(round([person('A', [['a', '1.00']]), person('B', [['b', '1.00']])]))
    expect(alike.round.figures.spread).toEqual([{ from: '1.00', to: '1.00', people: 2 }])
  })
})

describe('telling two copies apart', () => {
  const before = [
    person('A', [['a', '1.00', 'e1']]),
    person('B', [['a', '2.00', 'e2']]),
    person('C', [['a', '3.00', 'e3']]),
  ]
  const compared = (after: readonly PersonAsOf[]) =>
    differencesOf(heldOf(round(before)), heldOf(round(after))).map(
      ({ displayName, kind, from, to, amounts, facts }) =>
        [displayName, kind, from, to, amounts ? 'amounts' : '', facts ? 'facts' : ''].join(' '),
    )

  it('says nothing of two that are the same, whatever people and lines are called now', () => {
    const renamed = before.map((one) => ({
      ...one,
      displayName: `${one.displayName}'`,
      account: {
        ...one.account!,
        lines: one.account!.lines.map((line) => ({ ...line, label: 'reworded', lineId: 'x' })),
      },
    }))
    expect(compared(renamed)).toEqual([])
  })

  it('puts the largest first, and keeps a changed record apart from a changed answer', () => {
    const [a, b, c] = before as [PersonAsOf, PersonAsOf, PersonAsOf]
    const claim = b.claims[0]!
    expect(
      compared([
        // the same facts, and the rule answers differently
        { ...a, account: person('A', [['a', '1.50', 'e1']]).account },
        // another version of the claim, which comes to the same
        { ...b, claims: [{ ...claim, revisionId: 'e2-2' }] },
        // the rule no longer answers at all
        { ...c, account: null, unscorable: ['a'] },
        person('D', [['a', '7.00', 'e4']]),
      ]),
    ).toEqual([
      'D joined  7.00 amounts facts',
      'C unscored 3.00  amounts ',
      'A changed 1.00 1.50 amounts ',
      'B changed 2.00 2.00  facts',
    ])
    expect(compared([a, b])).toEqual(['C left 3.00  amounts facts'])
  })

  it('knows a question or a group that is not the one it was scored by', () => {
    const one = round([])
    expect(sameFrame(one, { ...one, items: [item('b'), item('a', { title: 'Renamed' })] })).toBe(
      true,
    )
    expect(sameFrame(one, { ...one, items: [item('a', { revisionId: 'a-2' }), item('b')] })).toBe(
      false,
    )
    expect(sameFrame(one, { ...one, groups: [{ ...one.groups[0]!, cap: '5.00' }] })).toBe(false)
  })
})

describe('what is shown of whom', () => {
  const frame = {
    groups: [{ id: 'g' }],
    items: [
      item('filed'),
      item('recorded', { channels: ['administrative'] }),
      item('withdrawn', { status: 'voided' }),
      item('granted', { channels: [] }),
    ],
    unitTypes: [{ id: 'class' }],
  }

  it('starts from everybody seeing themselves, and never from what the office recorded', () => {
    expect(defaultAudience(frame)).toEqual({
      others: 'none',
      items: ['filed'],
      within: null,
      order: 'name',
      numbers: false,
      ranks: [],
      ties: [],
    })
  })

  it('names only what the publication has', () => {
    const audience = {
      others: 'items' as const,
      items: ['filed', 'gone'],
      within: 'school',
      order: 'rank' as const,
      numbers: false,
      ranks: ['school', 'class', WHOLE],
      ties: ['g', 'gone'],
    }
    expect(audienceFits(audience, frame)).toBe(false)
    const over = audienceOver(audience, frame)
    expect(over).toEqual({
      ...audience,
      items: ['filed'],
      within: null,
      ranks: ['class', WHOLE],
      ties: ['g'],
    })
    expect(audienceFits(over, frame)).toBe(true)
    expect(audienceFits({ ...over, ties: ['g', 'g'] }, frame)).toBe(false)
    // with nothing left to be ranked by, a list goes by names
    expect(audienceOver({ ...audience, ranks: ['school'] }, frame).order).toBe('name')
    expect(audienceOver({ ...audience, ranks: [], numbers: true }, frame).order).toBe('number')
  })
})

describe('a paper in the order it reads', () => {
  const group = (id: string, parentId: string | null, order: number) => ({ id, parentId, order })

  it('is divided by what stands under its one sheet, or not at all', () => {
    const groups = [group('b', 'sheet', 2), group('sheet', null, 0), group('a', 'sheet', 1)]
    expect(mainGroups([...groups, group('a1', 'a', 0)]).map(({ id }) => id)).toEqual(['a', 'b'])
    expect(mainGroups([group('sheet', null, 0)])).toEqual([])
  })

  it('has each group before those inside it, and says which ones hold it', () => {
    const groups = [
      group('b', 'sheet', 2),
      group('deep', 'a1', 0),
      group('sheet', null, 0),
      group('a2', 'a', 1),
      group('a', 'sheet', 1),
      group('a1', 'a', 0),
    ]
    expect(
      groupsInOrder(groups).map((one) => [one.id, groupsAround(groups, one).map(({ id }) => id)]),
    ).toEqual([
      ['a', []],
      ['a1', ['a']],
      ['deep', ['a', 'a1']],
      ['a2', ['a']],
      ['b', []],
    ])
    expect(groupsInOrder([group('sheet', null, 0)])).toEqual([])
  })

  it('has the questions of a group before those of the groups in it', () => {
    const groups = [group('sheet', null, 0), group('a', 'sheet', 1), group('b', 'sheet', 2)]
    const asked = (id: string, groupId: string, order: number) => ({ id, groupId, order })
    expect(
      itemsInOrder(groups, [
        asked('3', 'b', 0),
        asked('2', 'a', 2),
        asked('1', 'a', 1),
        asked('0', 'sheet', 9),
      ]).map(({ id }) => id),
    ).toEqual(['0', '1', '2', '3'])
  })
})
