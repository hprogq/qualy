import { describe, expect, it } from 'vitest'
import { normalizeInputSchema } from '@qualy/value-schema'
import { formulaChanges, nothingChanged, pairedExamples } from '../src/changes.ts'

// What one state of a formula changes in another, counted.

const parameters = (...names: readonly string[]) =>
  normalizeInputSchema({
    type: 'object',
    properties: Object.fromEntries(names.map((name) => [name, { type: 'boolean' }])),
    required: names,
    additionalProperties: false,
    'x-qualy-order': names,
  })

const example = (name: string, expected = '1', input: unknown = {}) => ({ name, input, expected })
const state = {
  source: 'a\nb\nc\nd\n',
  parameters: parameters('one', 'two'),
  examples: [example('first'), example('second')],
}

describe('what a state changes', () => {
  it('is nothing in the same one read back with its keys in another order', () => {
    const { value: _none, ...rest } = { value: 0, ...state }
    const again = {
      ...rest,
      examples: state.examples.map(({ name, input, expected }) => ({ expected, input, name })),
    }
    expect(nothingChanged(formulaChanges(state, again))).toBe(true)
  })

  it('counts places of the source, not lines', () => {
    const code = (source: string) => formulaChanges(state, { ...state, source }).code
    expect(code('a\nB\nC\nd\n')).toBe(1)
    expect(code('A\nb\nc\nD\n')).toBe(2)
    expect(code('a\nb\nc\nd\ne\nf\n')).toBe(1)
    // too long to look at line by line, and another text all the same
    expect(code('x\n'.repeat(3_000))).toBe(1)
  })

  it('tells parameters by their names, and says when they only moved', () => {
    expect(formulaChanges(state, { ...state, parameters: parameters('two', 'three') })).toEqual({
      code: 0,
      parameters: { added: 1, changed: 0, removed: 1 },
      parametersMoved: false,
      examples: { added: 0, changed: 0, removed: 0 },
    })
    const moved = formulaChanges(state, { ...state, parameters: parameters('two', 'one') })
    expect(moved.parametersMoved).toBe(true)
    expect(moved.parameters).toEqual({ added: 0, changed: 0, removed: 0 })
    expect(nothingChanged(moved)).toBe(false)
  })

  it('tells examples by their names, and two of one name by their order', () => {
    const twice = [example('same', '1'), example('same', '2'), example('gone')]
    const now = [example('same', '1'), example('same', '3'), example('new')]
    expect(
      pairedExamples(twice, now).map(({ before, after }) => [before?.expected, after?.expected]),
    ).toEqual([
      ['1', '1'],
      ['2', '3'],
      ['1', undefined],
      [undefined, '1'],
    ])
    expect(
      formulaChanges({ ...state, examples: twice }, { ...state, examples: now }).examples,
    ).toEqual({ added: 1, changed: 1, removed: 1 })
  })
})
