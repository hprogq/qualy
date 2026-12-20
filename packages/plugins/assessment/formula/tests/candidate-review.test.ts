import { describe, expect, it } from 'vitest'
import {
  appliedTests,
  inputChanges,
  openingChoices,
  pendingOf,
  reviewedExamples,
  rowsOf,
  shownOf,
  type ReviewChoices,
} from '../src/client/review/candidate-review.ts'
import type { FormulaEditorProposal } from '../src/surfaces.ts'

// A proposal's examples as its author settles them: what is tried, what
// would go into the editor and what a neighbour is told all come from the
// same decisions.

const first = { name: '国家级第一名', input: { category: 'competition', rank: 1 }, expected: '3' }
const third = { name: '市级第三名', input: { category: 'competition', rank: 3 }, expected: '0.6' }
const old = { name: '旧编号', input: { category: 'service', rank: 2 }, expected: '0.8' }
const added = { name: '市级第六名', input: { category: 'research', rank: 6 }, expected: '0.5' }

const proposal: FormulaEditorProposal = {
  ref: 'test:1',
  title: '建议',
  source: 'after',
  base: { source: 'before', tests: [first, third, old] },
  examples: [
    { kind: 'change', index: 0, input: { category: 'research', rank: 1 }, reason: '类别已移除' },
    { kind: 'change', index: 0, expected: '9', reason: '第二次说的不算' },
    { kind: 'change', index: 1, expected: '0.8', reason: '每名递减 0.1' },
    { kind: 'remove', index: 2, reason: '编号格式已改' },
    { kind: 'add', ...added, reason: '边界' },
  ],
}

const rows = rowsOf(proposal)
const decide = (
  decisions: ReviewChoices['decisions'],
  edits: ReviewChoices['edits'] = {},
  dropped: readonly string[] = [],
): ReviewChoices => ({
  decisions: { ...openingChoices(rows).decisions, ...decisions },
  edits,
  dropped,
})

describe("a proposal's examples under review", () => {
  it('lays out what it would do with each example, the first word on one being the one taken', () => {
    expect(
      rows.map((row) => [row.key, row.kind, row.proposed?.input, row.proposed?.expected]),
    ).toEqual([
      ['e0', 'change', { category: 'research', rank: 1 }, '3'],
      ['e1', 'change', { category: 'competition', rank: 3 }, '0.8'],
      ['e2', 'remove', undefined, undefined],
      ['a0', 'add', { category: 'research', rank: 6 }, '0.5'],
    ])
  })

  it('calls a change that changes nothing no change', () => {
    const same = rowsOf({
      ...proposal,
      examples: [{ kind: 'change', index: 1, expected: '0.6', reason: null }],
    })
    expect(same.map((row) => row.kind)).toEqual(['keep', 'keep', 'keep'])
  })

  it('tries what is proposed while it waits, and puts nothing undecided into the editor', () => {
    const waiting = openingChoices(rows)
    expect(pendingOf(rows, waiting)).toBe(4)
    // tried as proposed, the example it would drop still there
    expect(rows.map((row) => shownOf(row, waiting))).toEqual([
      { ...first, input: { category: 'research', rank: 1 } },
      { ...third, expected: '0.8' },
      old,
      added,
    ])
    expect(appliedTests(rows, waiting)).toEqual([first, third, old])
    expect(
      reviewedExamples(rows, waiting).map((one) => [one.name, one.index, one.settled]),
    ).toEqual([
      ['国家级第一名', 0, false],
      ['市级第三名', 1, false],
      ['旧编号', 2, true],
      ['市级第六名', null, false],
    ])
  })

  it('takes exactly what the author took', () => {
    const choices = decide({ e0: 'rejected', e1: 'accepted', e2: 'accepted', a0: 'rejected' })
    expect(pendingOf(rows, choices)).toBe(0)
    const taken = [first, { ...third, expected: '0.8' }]
    expect(appliedTests(rows, choices)).toEqual(taken)
    expect(rows.flatMap((row) => shownOf(row, choices) ?? [])).toEqual(taken)
    // a change the author left is told as such, so it is not proposed again unasked
    expect(reviewedExamples(rows, choices)).toEqual([
      { ...first, index: 0, settled: true, declined: true },
      { ...third, expected: '0.8', index: 1, settled: true },
    ])
  })

  it('takes out an example the author dropped, whatever the proposal said of it', () => {
    const choices = decide({ e1: 'accepted', e2: 'rejected', a0: 'accepted' }, {}, ['e0'])
    expect(pendingOf(rows, choices)).toBe(0)
    expect(appliedTests(rows, choices).map((one) => one.name)).toEqual([
      '市级第三名',
      '旧编号',
      '市级第六名',
    ])
    expect(shownOf(rows[0]!, choices)).toBeNull()
    expect(reviewedExamples(rows, choices).map((one) => one.index)).toEqual([1, 2, null])
  })

  it("puts the author's own version of an example in place of either side", () => {
    const mine = { ...first, input: { category: 'innovation', rank: 1 } }
    const choices = decide({ e0: 'accepted' }, { e0: mine })
    expect(shownOf(rows[0]!, choices)).toEqual(mine)
    expect(appliedTests(rows, choices)[0]).toEqual(mine)
    expect(reviewedExamples(rows, choices)[0]).toEqual({ ...mine, index: 0, settled: true })
  })

  it('opens with what was settled earlier already taken', () => {
    const later = rowsOf({
      ...proposal,
      examples: [{ kind: 'change', index: 1, expected: '0.8', reason: null, settled: true }],
    })
    const opening = openingChoices(later)
    expect(pendingOf(later, opening)).toBe(0)
    expect(appliedTests(later, opening)[1]).toEqual({ ...third, expected: '0.8' })
  })

  it('names the parameters an input change moves', () => {
    expect(
      inputChanges(
        { category: 'competition', rank: 3, code: 'A' },
        { category: 'research', rank: 3 },
      ),
    ).toEqual([
      { parameter: 'category', before: 'competition', after: 'research' },
      { parameter: 'code', before: 'A', after: undefined },
    ])
  })
})
