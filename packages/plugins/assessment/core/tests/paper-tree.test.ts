import { describe, expect, it } from 'vitest'
import type { ItemDto } from '../src/client/entry/model.ts'
import { draftKey, itemKey } from '../src/client/items/question-keys.ts'
import type { TreeGroup } from '../src/client/items/paper.ts'
import { duesOf } from '../src/client/items/paper/dues.ts'
import { type PaperRow, paperRows, paperTreeOf, sharedOf } from '../src/client/items/paper/tree.ts'
import { type PaperPlace, paperPlaceOf } from '../src/client/items/place.ts'
import { fixedScoring } from '../src/scoring/configuration.ts'

// The paper as it is drawn, worked out away from the drawing.

const group = (
  id: string,
  parentGroupId: string | null,
  cap: string | null,
  sortOrder = 0,
): TreeGroup => ({ id, parentGroupId, name: id, cap, floor: null, sortOrder })

const stage = (nodeTypeId: string, ...roleIds: string[]) => ({
  id: `${nodeTypeId}-${roleIds.join('-')}`,
  selector: { kind: 'roleAt', nodeTypeId, roleIds },
  quorum: { type: 'any' },
})
const item = (id: string, scoreGroupId: string, over: Partial<ItemDto> = {}, worth = '1') =>
  ({
    id,
    title: id,
    scoreGroupId,
    itemType: 'evidence',
    maxEntries: 2,
    sortOrder: 0,
    status: 'active',
    voidReason: null,
    currentRevision: {
      entryChannels: ['participant'],
      scoringConfig: fixedScoring(worth),
      reviewPolicy: { normal: { stages: [stage('class', 'monitor')] }, escalation: { stages: [] } },
    },
    ...over,
  }) as ItemDto

const GROUPS = [
  group('whole', null, '100'),
  group('arts', 'whole', '10', 1),
  group('moral', 'whole', '15', 0),
  group('cadet', 'moral', '3'),
]
const ITEMS = [
  item('blood', 'moral'),
  item('coach', 'cadet', {}, '2'),
  item('flag', 'cadet', {}, '2'),
  item('sport', 'arts'),
]
const said = (rows: readonly PaperRow[]) =>
  rows.map((row) =>
    row.kind === 'group'
      ? `${'-'.repeat(row.depth)}[${row.group.name}]`
      : `${'-'.repeat(row.depth)}${row.question.title}`,
  )

describe('the lines of the paper', () => {
  const tree = paperTreeOf(GROUPS, ITEMS, new Map())

  it('go through every group with its questions first, in the order groups stand in', () => {
    expect(said(paperRows(tree, 'whole'))).toEqual([
      '[moral]',
      '-blood',
      '-[cadet]',
      '--coach',
      '--flag',
      '[arts]',
      '-sport',
    ])
    expect(said(paperRows(tree, 'whole', { folded: new Set(['moral']) }))).toEqual([
      '[moral]',
      '[arts]',
      '-sport',
    ])
  })

  it('keep the groups what is found lies in, and all of a group that is found', () => {
    const find = (words: string, folded = new Set(['moral', 'cadet'])) =>
      said(paperRows(tree, 'whole', { find: words, folded }))
    expect(find('FLAG')).toEqual(['[moral]', '-[cadet]', '--flag'])
    expect(find('cadet')).toEqual(['[moral]', '-[cadet]', '--coach', '--flag'])
    expect(find('nothing')).toEqual([])
  })

  it('say what the questions of a group come to, where that is more than it counts', () => {
    const over = (id: string) =>
      paperRows(tree, 'whole').flatMap((row) =>
        row.kind === 'group' && row.group.id === id ? [row.over] : [],
      )[0]
    // two questions of two points, twice each, and three points to be had
    expect(over('cadet')).toBe('8')
    expect(over('arts')).toBeNull()
  })

  it('have what is composed and was never saved in the group it is made in', () => {
    const unsaved = new Map([
      [draftKey('a1'), { title: '讲座', groupId: 'arts' }],
      [itemKey('sport'), { title: '换个名称', groupId: 'arts' }],
    ])
    const own = paperTreeOf(GROUPS, ITEMS, unsaved).ownOf('arts')
    expect(own.map((one) => [one.key, one.title, one.item === null, one.unsaved])).toEqual([
      ['item:sport', 'sport', false, true],
      ['draft:a1', '讲座', true, true],
    ])
  })
})

describe('how much of the total the groups were given', () => {
  const shared = (...caps: (string | null)[]) =>
    sharedOf(
      paperTreeOf(
        [group('whole', null, '100'), ...caps.map((cap, at) => group(`g${at}`, 'whole', cap, at))],
        [],
        new Map(),
      ),
    )
  it('is counted and not floated, and says which of them have no limit', () => {
    expect(shared('0.1', '0.2')).toMatchObject({ sum: '0.3', left: '99.7', open: 0 })
    expect(shared('60', '45')).toMatchObject({ sum: '105', left: '-5' })
    expect(shared('60', null)).toMatchObject({ open: 1 })
    expect(shared()).toBeNull()
  })
})

describe('what waits for somebody', () => {
  it('is said once for all the questions it touches', () => {
    const vacant = { id: 'u1', name: '一班', above: null, people: 30 }
    const items = [
      ...ITEMS,
      // recorded by staff: nobody walks its ordinary route
      item('dorm', 'moral', {
        currentRevision: { ...ITEMS[0]!.currentRevision!, entryChannels: ['administrative'] },
      }),
      item('draft', 'moral', { status: 'draft' }),
    ]
    const dues = duesOf(
      items,
      {
        steps: [
          { nodeTypeId: 'class', roleIds: ['monitor'], units: 9, vacant: [vacant] },
          { nodeTypeId: 'grade', roleIds: ['head'], units: 1, vacant: [] },
        ],
      },
      {
        groups: [],
        blocked: { groupPage: 1, groupTotal: 1, pageSize: 20, waiting: 4, units: 2 },
        unreachable: {
          routes: [
            { itemId: 'blood', itemTitle: '', route: 'normal', participants: 3, levelNames: [] },
          ],
          cannotSubmit: 3,
          cannotAppeal: 0,
        },
      } as never,
    )
    expect(dues).toEqual([
      expect.objectContaining({ kind: 'vacant', questions: 4 }),
      { kind: 'stranded', key: 'normal', route: 'normal', people: 3, questions: 1 },
      { kind: 'waiting', key: 'waiting', claims: 4, units: 2 },
    ])
  })
})

describe('the outermost of the groups a group lies in', () => {
  it('is itself for one right in the paper, and none for the paper', () => {
    const { topOf } = paperTreeOf(GROUPS, ITEMS, new Map())
    expect(['cadet', 'moral', 'arts', 'whole', 'nowhere'].map((id) => topOf(id)?.id)).toEqual([
      'moral',
      'moral',
      'arts',
      undefined,
      undefined,
    ])
  })
})

describe('the address of the page', () => {
  const GROUP = '88888888-8888-4888-8888-8888888888b1'
  it.each<[string, PaperPlace]>([
    ['', { view: 'all', tab: 'all' }],
    ['tab=stopped', { view: 'all', tab: 'stopped' }],
    ['tab=nothing', { view: 'all', tab: 'all' }],
    ['view=record', { view: 'record' }],
    [`group=${GROUP}`, { view: 'group', groupId: GROUP }],
    ['group=whatever', { view: 'all', tab: 'all' }],
    ['question=x', { view: 'question', itemId: 'x' }],
    ['question=x&panel=fields', { view: 'setup', question: 'x', panel: 'fields', into: '' }],
    // what it was called while the parts stood one under another
    ['question=x&panel=rules', { view: 'setup', question: 'x', panel: 'review', into: '' }],
    [
      `question=draft:a1&group=${GROUP}`,
      { view: 'setup', question: 'draft:a1', panel: 'home', into: GROUP },
    ],
  ])('names a place by %s', (search, place) => {
    const params = new URLSearchParams(search)
    expect(paperPlaceOf((key) => params.get(key))).toEqual(place)
  })
})
