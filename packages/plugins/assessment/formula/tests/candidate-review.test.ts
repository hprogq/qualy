import { normalizeInputSchema } from '@qualy/value-schema'
import { describe, expect, it } from 'vitest'
import {
  UNTOUCHED,
  choiceOf,
  inputChanges,
  isEdited,
  isFormatMove,
  rowsOf,
  takenExamples,
  type ReviewChoices,
} from '../src/client/review/candidate-review.ts'
import type { ProposedExample, ProposedFormula } from '../src/surfaces.ts'

// What a proposal says of the examples, line by line, and what its author's
// choices leave of it. The two are one set: what is tried is what is saved.

const parameters = normalizeInputSchema({
  type: 'object',
  properties: {
    code: { type: 'string', maxLength: 4, title: '编号' },
    hours: { type: 'integer', minimum: 0, maximum: 100, title: '小时' },
  },
  required: ['code', 'hours'],
  additionalProperties: false,
})
const example = (name: string, hours: number, expected: string, code = 'A1'): ProposedExample => ({
  name,
  input: { code, hours },
  expected,
})
const formula = (...examples: ProposedExample[]): ProposedFormula => ({
  source: '',
  parameters,
  examples,
})
const [short, long, gone] = [example('短', 1, '1'), example('长', 20, '5'), example('旧的', 3, '2')]
const base = formula(short, long, gone)
const changed = example('长', 20, '6')
const added = example('新的', 40, '8')
const rows = rowsOf({ base, formula: formula(added, changed, short) })
const by = (name: string) => rows.find(({ before, after }) => (before ?? after)!.name === name)!.key

describe('a proposal’s examples', () => {
  it('are told apart by their names: kept, changed, dropped, then the new ones', () => {
    expect(rows.map(({ kind, before, after }) => [kind, (before ?? after)!.name])).toEqual([
      ['keep', '短'],
      ['change', '长'],
      ['remove', '旧的'],
      ['add', '新的'],
    ])
  })

  it('do not change by the order the values are written in', () => {
    const turned = { ...short, input: { hours: 1, code: 'A1' } }
    expect(rowsOf({ base: formula(short), formula: formula(turned) })[0]!.kind).toBe('keep')
  })

  it('pairs up as many of one name as there are on both sides', () => {
    const twice = [example('同名', 1, '1'), example('同名', 2, '2')]
    expect(
      rowsOf({ base: formula(...twice), formula: formula(twice[0]!) }).map(({ kind }) => kind),
    ).toEqual(['keep', 'remove'])
  })
})

describe('the author’s choices', () => {
  const choose = (choices: Partial<ReviewChoices>): ReviewChoices => ({ ...UNTOUCHED, ...choices })

  it('take everything until something is said', () => {
    expect(takenExamples(rows, UNTOUCHED)).toEqual([short, changed, added])
    expect(isEdited(rows, UNTOUCHED)).toBe(false)
  })

  it('leave a line as it was where they reject it', () => {
    const choices = choose({
      decisions: { [by('长')]: 'rejected', [by('旧的')]: 'rejected', [by('新的')]: 'rejected' },
    })
    expect(takenExamples(rows, choices)).toEqual([short, long, gone])
    expect(isEdited(rows, choices)).toBe(true)
  })

  it('put their own in place of either side, also where nothing was proposed', () => {
    const mine = example('长', 21, '7')
    const choices = choose({
      decisions: { [by('长')]: 'custom', [by('短')]: 'custom' },
      edits: { [by('长')]: mine, [by('短')]: null },
    })
    expect(takenExamples(rows, choices)).toEqual([mine, added])
    expect(isEdited(rows, choices)).toBe(true)
  })

  it('count as their own only once something is written', () => {
    const line = rows.find(({ kind }) => kind === 'change')!
    expect(choiceOf(line, choose({ decisions: { [line.key]: 'custom' } }))).toBe('accepted')
    // what they wrote is kept while they look at another choice
    const kept = choose({ decisions: { [line.key]: 'accepted' }, edits: { [line.key]: long } })
    expect(choiceOf(line, kept)).toBe('accepted')
    expect(choiceOf(rows[0]!, UNTOUCHED)).toBeNull()
  })
})

describe('what a change moves', () => {
  it('is said parameter by parameter, a new and a missing one included', () => {
    expect(inputChanges({ a: 1, b: 'x', c: true }, { b: 'y', a: 1, d: 2 })).toEqual([
      { parameter: 'b', before: 'x', after: 'y' },
      { parameter: 'd', before: undefined, after: 2 },
      { parameter: 'c', before: true, after: undefined },
    ])
  })

  it('is only its form where text that stopped fitting is rewritten to fit', () => {
    const was = example('编号', 1, '1', 'A-0001')
    const change = (after: ProposedExample) =>
      rowsOf({ base: formula(was), formula: formula(after) })[0]!
    expect(isFormatMove(change({ ...was, input: { code: 'A1', hours: 1 } }), parameters)).toBe(true)
    // another amount, another number, or a text that was fine as it was
    expect(
      isFormatMove(change({ ...was, input: { code: 'A1', hours: 1 }, expected: '2' }), parameters),
    ).toBe(false)
    expect(isFormatMove(change({ ...was, input: { code: 'A1', hours: 2 } }), parameters)).toBe(
      false,
    )
    const fits = example('编号', 1, '1', 'A1')
    expect(
      isFormatMove(
        rowsOf({
          base: formula(fits),
          formula: formula({ ...fits, input: { code: 'B1', hours: 1 } }),
        })[0]!,
        parameters,
      ),
    ).toBe(false)
  })
})
