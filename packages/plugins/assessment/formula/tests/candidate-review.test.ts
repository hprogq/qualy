import { describe, expect, it } from 'vitest'
import { normalizeInputSchema } from '@qualy/value-schema'
import {
  appliedTests,
  choiceOf,
  decidedEarlier,
  inputChanges,
  isFormatMove,
  openingChoices,
  pendingOf,
  reviewedExamples,
  rowsOf,
  shownOf,
  type Decision,
  type ReviewChoices,
} from '../src/client/review/candidate-review.ts'
import type { FormulaEditorProposal } from '../src/surfaces.ts'

// A proposal's examples as its author settles them: what is tried, what
// would go into the editor and what a neighbour is told all come from the
// same choices - accepted, rejected, or written by the author themselves.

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
const choose = (
  decisions: ReviewChoices['decisions'],
  edits: ReviewChoices['edits'] = {},
): ReviewChoices => ({
  decisions: { ...openingChoices(rows).decisions, ...decisions },
  edits,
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

  it('rejects only the new price of an addition the author already accepted', () => {
    const revised = { ...added, expected: '0.8' }
    const rows = rowsOf({
      ...proposal,
      base: { source: 'before', tests: [] },
      examples: [{ kind: 'add', ...revised, reason: null, was: added, addedFrom: 0 }],
    })
    expect(rows[0]).toMatchObject({ kind: 'change', original: null, index: null, kept: added })
    const waiting = openingChoices(rows)
    expect(reviewedExamples(rows, waiting)).toEqual([
      { ...revised, index: null, settled: false, addedFrom: 0 },
    ])
    expect(appliedTests(rows, waiting)).toEqual([added])
    const rejected = choose({ a0: 'rejected' })
    expect(reviewedExamples(rows, rejected)).toEqual([
      { ...added, index: null, settled: true, declined: true },
    ])
    expect(appliedTests(rows, rejected)).toEqual([added])
    expect(reviewedExamples(rows, choose({ a0: 'accepted' }))).toEqual([
      { ...revised, index: null, settled: true },
    ])
  })

  it('takes exactly what the author accepted', () => {
    const choices = choose({ e0: 'rejected', e1: 'accepted', e2: 'accepted', a0: 'rejected' })
    expect(pendingOf(rows, choices)).toBe(0)
    const taken = [first, { ...third, expected: '0.8' }]
    expect(appliedTests(rows, choices)).toEqual(taken)
    expect(rows.flatMap((row) => shownOf(row, choices) ?? [])).toEqual(taken)
    // a change the author rejected is told as such, so it is not proposed again unasked
    expect(reviewedExamples(rows, choices)).toEqual([
      { ...first, index: 0, settled: true, declined: true },
      { ...third, expected: '0.8', index: 1, settled: true },
    ])
  })

  it("puts the author's own version of an example in place of either side", () => {
    const mine = { ...first, input: { category: 'innovation', rank: 1 } }
    const choices = choose({ e0: 'custom' }, { e0: mine })
    expect(choiceOf(rows[0]!, choices)).toBe('custom')
    expect(pendingOf(rows, choices)).toBe(3)
    expect(shownOf(rows[0]!, choices)).toEqual(mine)
    expect(appliedTests(rows, choices)[0]).toEqual(mine)
    // it is their word on the example: settled, and not something they turned down
    expect(reviewedExamples(rows, choices)[0]).toEqual({ ...mine, index: 0, settled: true })
  })

  it('keeps what the author wrote while they choose otherwise, and finds it again', () => {
    const mine = { ...first, input: { category: 'innovation', rank: 1 } }
    // written, then the proposal's version accepted after all
    const accepted = choose({ e0: 'accepted' }, { e0: mine })
    expect(choiceOf(rows[0]!, accepted)).toBe('accepted')
    expect(shownOf(rows[0]!, accepted)).toEqual({
      ...first,
      input: { category: 'research', rank: 1 },
    })
    // chosen again, it is what they wrote
    expect(shownOf(rows[0]!, choose({ e0: 'custom' }, { e0: mine }))).toEqual(mine)
    // with nothing written, choosing it is no choice yet
    expect(choiceOf(rows[0]!, choose({ e0: 'custom' }))).toBe('pending')
  })

  it('takes out an example the author removed, whatever the proposal said of it', () => {
    const choices = choose(
      { e0: 'custom', e1: 'accepted', e2: 'rejected', a0: 'accepted' },
      { e0: null },
    )
    expect(pendingOf(rows, choices)).toBe(0)
    expect(appliedTests(rows, choices).map((one) => one.name)).toEqual([
      '市级第三名',
      '旧编号',
      '市级第六名',
    ])
    expect(shownOf(rows[0]!, choices)).toBeNull()
    expect(reviewedExamples(rows, choices).map((one) => one.index)).toEqual([1, 2, null])
  })

  it('lets the author rewrite or take out an example the proposal leaves alone', () => {
    const untouched = rowsOf({ ...proposal, examples: [] })
    const none = openingChoices(untouched)
    expect(untouched.map((row) => choiceOf(row, none))).toEqual([null, null, null])
    const mine = { ...third, expected: '0.7' }
    const choices: ReviewChoices = { decisions: {}, edits: { e1: mine, e2: null } }
    expect(untouched.map((row) => choiceOf(row, choices))).toEqual([null, 'custom', 'custom'])
    expect(appliedTests(untouched, choices)).toEqual([first, mine])
    expect(reviewedExamples(untouched, choices)).toEqual([
      { ...first, index: 0, settled: true },
      { ...mine, index: 1, settled: true },
    ])
  })

  it('opens with what was settled earlier already accepted', () => {
    const later = rowsOf({
      ...proposal,
      examples: [{ kind: 'change', index: 1, expected: '0.8', reason: null, settled: true }],
    })
    const opening = openingChoices(later)
    expect(pendingOf(later, opening)).toBe(0)
    expect(appliedTests(later, opening)[1]).toEqual({ ...third, expected: '0.8' })
  })

  describe('what the author settled earlier in the exchange', () => {
    // the author took 0.8 for the third place earlier; the editor still holds 0.6
    const settledOn = { input: third.input, expected: '0.8' }
    const later = (example: FormulaEditorProposal['examples'][number]) =>
      rowsOf({ ...proposal, examples: [example] })

    it('is what rejecting another change to it keeps, and what waits leaves in the editor', () => {
      const [, row] = later({
        kind: 'change',
        index: 1,
        input: third.input,
        expected: '0.7',
        reason: '再改',
        was: settledOn,
      })
      expect(row!.kind).toBe('change')
      const decided = (choice: Decision) => shownOf(row!, { decisions: { e1: choice }, edits: {} })
      expect(decided('rejected')).toEqual({ ...third, expected: '0.8' })
      expect(decided('accepted')).toEqual({ ...third, expected: '0.7' })
      expect(appliedTests([row!], { decisions: { e1: 'pending' }, edits: {} })).toEqual([
        { ...third, expected: '0.8' },
      ])
    })

    it('makes a change back to what the editor holds a change, not nothing', () => {
      const [, row] = later({
        kind: 'change',
        index: 1,
        input: third.input,
        expected: '0.6',
        reason: '恢复原规则',
        was: settledOn,
      })
      expect(row).toMatchObject({ kind: 'change', proposed: third, kept: { expected: '0.8' } })
      expect(decidedEarlier(row!)).toBe(false)
    })

    it('is decided where the proposal says nothing new of it', () => {
      const [, row] = later({
        kind: 'change',
        index: 1,
        input: third.input,
        expected: '0.8',
        reason: null,
        settled: true,
        was: settledOn,
      })
      expect(decidedEarlier(row!)).toBe(true)
      expect(choiceOf(row!, openingChoices([row!]))).toBe('accepted')
    })

    it('is what rejecting a removal keeps', () => {
      const [, row] = later({ kind: 'remove', index: 1, reason: '不再适用', was: settledOn })
      expect(shownOf(row!, { decisions: { e1: 'rejected' }, edits: {} })).toEqual({
        ...third,
        expected: '0.8',
      })
    })
  })

  describe('a change that only rewrites text the parameters no longer take', () => {
    const schema = normalizeInputSchema({
      type: 'object',
      properties: {
        code: { type: 'string', pattern: '^COM-[0-9]{6}$' },
        category: { type: 'string', enum: ['research', 'service'] },
        rank: { type: 'integer', minimum: 1, maximum: 6 },
      },
      required: ['code', 'category', 'rank'],
      additionalProperties: false,
    })
    const held = { name: '旧编号', input: { code: 'CP-2026-A1', category: 'research', rank: 2 } }
    const rowOf = (
      original: Record<string, unknown>,
      change: { input?: Record<string, unknown>; expected?: string },
    ) =>
      rowsOf({
        ...proposal,
        base: { source: 'before', tests: [{ ...held, input: original, expected: '3' }] },
        examples: [{ kind: 'change', index: 0, reason: null, ...change }],
      })[0]!

    it('is said to be one', () => {
      const row = rowOf(held.input, { input: { ...held.input, code: 'COM-260001' } })
      expect(isFormatMove(row, schema)).toBe(true)
      // nothing says so before the proposed parameters are known
      expect(isFormatMove(row, null)).toBe(false)
    })

    it('is not one that stands another option in, comes to another amount, or moved what still fitted', () => {
      const gone = { ...held.input, category: 'competition' }
      expect(
        isFormatMove(
          rowOf(gone, { input: { ...gone, code: 'COM-260001', category: 'research' } }),
          schema,
        ),
      ).toBe(false)
      expect(
        isFormatMove(
          rowOf(held.input, { input: { ...held.input, code: 'COM-260001' }, expected: '2.8' }),
          schema,
        ),
      ).toBe(false)
      const fits = { ...held.input, code: 'COM-260001' }
      expect(isFormatMove(rowOf(fits, { input: { ...fits, code: 'COM-260002' } }), schema)).toBe(
        false,
      )
      // nor one that still does not fit once moved
      expect(
        isFormatMove(rowOf(held.input, { input: { ...held.input, code: 'COM-1' } }), schema),
      ).toBe(false)
    })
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
