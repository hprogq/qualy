import { describe, expect, it } from 'vitest'
import type { ItemDto } from '../src/client/entry/model.ts'
import { settled } from '../src/client/items/compositions.ts'
import { draftOf } from '../src/client/items/editor/draft/reading.ts'
import type { EditorProblem } from '../src/client/items/editor/draft/problem.ts'
import { outlineOf, staffingProblems } from '../src/client/items/editor/problems.ts'
import type { StageDraft } from '../src/client/items/StageSheet.tsx'
import { groupChoicesOf, placementOf, questionActs } from '../src/client/items/structure.ts'
import { fixedScoring } from '../src/scoring/configuration.ts'

const PAPER = 'paper'
const group = (
  id: string,
  parentGroupId: string | null,
  sortOrder: number,
  cap: string | null,
) => ({
  id,
  parentGroupId,
  name: id === 'unnamed' ? '' : id,
  cap,
  floor: null,
  sortOrder,
  itemCount: 0,
})
const groups = [
  group(PAPER, null, 0, '100'),
  group('second', PAPER, 1, null),
  group('first', PAPER, 0, '30'),
  group('inner', 'first', 0, '10'),
  group('unnamed', 'second', 0, null),
]

const item = (over: Record<string, unknown> = {}): ItemDto =>
  ({
    id: 'item',
    batchId: 'batch',
    itemType: 'evidence',
    title: 'Volunteering',
    scoreGroupId: 'inner',
    maxEntries: 3,
    sortOrder: 0,
    status: 'active',
    voidReason: null,
    createdAt: '2026-02-01T00:00:00.000Z',
    currentRevision: {
      id: 'revision',
      revisionNo: 1,
      entryChannels: ['participant'],
      formConfig: { fields: [], files: {} },
      scoringConfig: fixedScoring('2'),
      reviewPolicy: { normal: { stages: [] }, escalation: { stages: [] } },
      displayConfig: {},
      reason: null,
      createdAt: '2026-02-01T00:00:00.000Z',
    },
    ...over,
  }) as unknown as ItemDto

// §32.8: a question of a round nobody has been let into leaves without a
// trace, and one of a round that has run is withdrawn with a reason.
describe('what may be done to a question', () => {
  it.each([
    ['a round being set up', 'draft', 'draft', ['copy', 'publish', 'delete']],
    ['a round being set up', 'draft', 'active', ['copy', 'delete']],
    ['a round being set up', 'draft', 'voided', ['copy', 'restore', 'delete']],
    ['a running round', 'active', 'draft', ['copy', 'publish', 'delete']],
    ['a running round', 'active', 'active', ['copy', 'void']],
    ['a running round', 'active', 'voided', ['copy', 'restore']],
    ['a closed round', 'archived', 'draft', []],
    ['a closed round', 'archived', 'active', []],
    ['a closed round', 'archived', 'voided', []],
    ['a running round', 'active', undefined, ['copy']],
  ] as const)('in %s (%s), for one that is %s', (_name, batchStatus, status, expected) => {
    const acts = questionActs(status, batchStatus)
    expect(
      Object.entries(acts)
        .filter(([, allowed]) => allowed)
        .map(([act]) => act)
        .sort(),
    ).toEqual([...expected].sort())
  })
})

describe('where a question counts', () => {
  it('offers every group by the way to it, in the order of the paper, the total itself last', () => {
    expect(
      groupChoicesOf(groups, PAPER, { unnamed: 'Unnamed', paper: 'Straight into the total' }),
    ).toEqual([
      { id: 'first', label: 'first' },
      { id: 'inner', label: 'first / inner' },
      { id: 'second', label: 'second' },
      { id: 'unnamed', label: 'second / Unnamed' },
      { id: PAPER, label: 'Straight into the total' },
    ])
    expect(groupChoicesOf([], null, { unnamed: '', paper: '' })).toEqual([])
  })

  it('names the limits a score passes through, nearest first, and what the group can come to', () => {
    const placement = placementOf(
      groups,
      [item(), item({ id: 'other', maxEntries: 1 })],
      'inner',
      PAPER,
    )
    expect(placement.sections).toEqual([
      { id: 'inner', name: 'inner', cap: '10' },
      { id: 'first', name: 'first', cap: '30' },
    ])
    expect(placement.subtotal).toBe('8')
    expect(placement.total).toBe('100')
    // one question nothing bounds, and the group's own sum has no bound either
    expect(
      placementOf(groups, [item(), item({ id: 'other', maxEntries: null })], 'inner', PAPER)
        .subtotal,
    ).toBeNull()
  })
})

const problem = (over: Partial<EditorProblem>): EditorProblem => ({
  block: 'basics',
  code: 'title-required',
  tone: 'pending',
  ...over,
})

describe('the parts of the form and what each still wants', () => {
  it('has a part only where the way of handling has one', () => {
    const areas = (mode: 'review' | 'direct' | 'automatic') =>
      outlineOf(mode, []).map(({ area }) => area)
    expect(areas('review')).toEqual(['basics', 'scoring', 'basis', 'form', 'review', 'escalation'])
    expect(areas('direct')).toEqual(['basics', 'scoring', 'basis', 'form'])
    expect(areas('automatic')).toEqual(['basics', 'scoring', 'basis'])
  })

  it('says a part is wrong when anything in it is, and waiting when something is only missing', () => {
    const outline = outlineOf('review', [
      problem({}),
      problem({ block: 'method', code: 'fixed-value-required' }),
      problem({ block: 'method', code: 'fixed-value-invalid', tone: 'error' }),
    ])
    expect(outline.map(({ area, tone }) => `${area} ${tone}`)).toEqual([
      'basics pending',
      'scoring error',
      'basis ok',
      'form ok',
      'review ok',
      'escalation ok',
    ])
  })

  it('never calls a step without a reviewer wrong: people are appointed whenever', () => {
    const stage: StageDraft = {
      key: 's-1',
      label: 'First look',
      kind: 'roleAt',
      nodeTypeId: 'unit',
      roleIds: ['role'],
      roleId: '',
      participation: 'any',
      chain: 'normal',
    }
    const found = staffingProblems([stage], () => 2)
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({
      block: 'review',
      code: 'stage-uncovered',
      tone: 'pending',
      values: { count: 2 },
    })
    expect(staffingProblems([stage], () => 0)).toEqual([])
    // the nearest holder of a role is found from the person, unit by unit
    expect(staffingProblems([{ ...stage, kind: 'nearestRole', roleId: 'role' }], () => 2)).toEqual(
      [],
    )
  })
})

describe('a composition once it has been saved', () => {
  const known = { groups, options: { orgTypes: [], roles: [] } as never }

  it('becomes what was saved, so nothing about it is left to save', () => {
    const sent = { ...draftOf(null, groups, known.options), title: 'Volunteering' }
    const saved = item({ title: 'Volunteering' })
    const after = settled({ draft: sent, base: null, opening: sent }, saved, sent, known)
    expect(after.base).toBe(saved)
    expect(after.opening).toBeNull()
    expect(after.draft).toEqual(draftOf(saved, groups, known.options))
  })

  it('keeps what was typed while the save was out, now against what was saved', () => {
    const sent = { ...draftOf(null, groups, known.options), title: 'Volunteering' }
    const typed = { ...sent, title: 'Volunteering abroad' }
    const saved = item({ title: 'Volunteering' })
    const after = settled({ draft: typed, base: null, opening: sent }, saved, sent, known)
    expect(after.base).toBe(saved)
    expect(after.draft.title).toBe('Volunteering abroad')
  })
})
