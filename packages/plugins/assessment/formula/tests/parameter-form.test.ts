import { ENUM_LABELS, inputOrder, normalizeInputSchema } from '@qualy/value-schema'
import { describe, expect, it } from 'vitest'
import {
  blankForm,
  followRemoval,
  followRename,
  formOf,
  settle,
  suggestedName,
  suggestedOption,
  withOption,
  withOrder,
  withoutParameter,
  type ParameterForm,
} from '../src/client/parameters/parameter-form.ts'

// One parameter filled in: what it comes to, what is said where, and what the
// examples do about it.

const NONE = normalizeInputSchema({
  type: 'object',
  properties: {},
  required: [],
  additionalProperties: false,
})
const form = (more: Partial<ParameterForm>): ParameterForm => ({
  ...blankForm(),
  title: '参数',
  name: 'value',
  options: [],
  ...more,
})
const schemaOf = (given: ParameterForm, parameters = NONE, was: string | null = null) => {
  const settled = settle(given, parameters, was)
  if ('problems' in settled) throw new Error(JSON.stringify([...settled.problems]))
  return settled.parameters.properties[settled.name]
}
const problemsOf = (given: ParameterForm, parameters = NONE, was: string | null = null) => {
  const settled = settle(given, parameters, was)
  return 'problems' in settled ? Object.fromEntries(settled.problems) : {}
}
const option = (name: string, label: string, was: string | null = null) => ({
  key: name + label,
  name,
  label,
  was,
})

const COUNT = form({ kind: 'integer', title: '次数', name: 'count', least: '1', most: '9' })
const LEVEL = form({
  kind: 'choice',
  title: '奖项',
  name: 'level',
  options: [option('gold', '金奖'), option('silver', '银奖')],
})
const withBoth = () => {
  const one = settle(COUNT, NONE, null)
  if ('problems' in one) throw new Error('unreachable')
  const two = settle(LEVEL, one.parameters, null)
  if ('problems' in two) throw new Error('unreachable')
  return two.parameters
}

describe('a parameter filled in', () => {
  it.each<[string, Partial<ParameterForm>, unknown]>([
    ['a whole number', { kind: 'integer', least: ' 1', most: '9' }, { minimum: 1, maximum: 9 }],
    [
      'a whole number without bounds',
      { kind: 'integer' },
      { minimum: -Number.MAX_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER },
    ],
    [
      'a decimal',
      { kind: 'decimal', least: '0.50', places: '3' },
      { 'x-qualy-minimum': '0.5', 'x-qualy-maxScale': 3 },
    ],
    ['yes or no', { kind: 'boolean' }, { type: 'boolean' }],
    [
      'a text',
      { kind: 'text', shortest: '2', longest: '8', pattern: '^[A-Z]+$' },
      { minLength: 2, maxLength: 8, pattern: '^[A-Z]+$' },
    ],
    [
      'a day',
      { kind: 'date', earliest: '2026-09-01', inMaterialRange: true },
      { format: 'date', 'x-qualy-dateMinimum': '2026-09-01', 'x-qualy-inMaterialRange': true },
    ],
    [
      'a choice',
      { kind: 'choice', options: [option('gold', ' 金奖 ')] },
      { enum: ['gold'], [ENUM_LABELS]: { gold: '金奖' } },
    ],
  ])('is kept as %s', (_, given, schema) => {
    const kept = schemaOf(form(given))
    expect(kept).toMatchObject({ title: '参数', ...(schema as object) })
    // and is filled in the same way when it is opened again
    const again = formOf('value', kept!)
    expect(schemaOf(again)).toEqual(kept)
  })

  it('is new in the last place, and keeps its place when it is changed', () => {
    const parameters = withBoth()
    expect(inputOrder(parameters)).toEqual(['count', 'level'])
    const renamed = settle({ ...COUNT, name: 'times' }, parameters, 'count')
    expect(renamed).toMatchObject({ name: 'times' })
    if ('problems' in renamed) throw new Error('unreachable')
    expect(inputOrder(renamed.parameters)).toEqual(['times', 'level'])
    expect(inputOrder(withOrder(parameters, 0, 1))).toEqual(['level', 'count'])
    expect(inputOrder(withoutParameter(parameters, 'count'))).toEqual(['level'])
  })
})

describe('what is wrong with one', () => {
  it('is said at the field it is about', () => {
    expect(problemsOf(form({ kind: 'integer', least: 'one', most: '2.5' }))).toEqual({
      least: 'not-an-integer',
      most: 'not-an-integer',
    })
    expect(problemsOf(form({ kind: 'integer', least: '5', most: '2' }))).toEqual({
      most: 'bounds-inverted',
    })
    expect(problemsOf(form({ kind: 'decimal', most: '1.234', places: '' }))).toMatchObject({
      places: 'max-scale-invalid',
    })
    expect(problemsOf(form({ kind: 'decimal', most: '1.234', places: '2' }))).toEqual({
      most: 'decimal-bound-exceeds-scale',
    })
    expect(problemsOf(form({ kind: 'text', shortest: '9', longest: '2' }))).toMatchObject({
      longest: 'bounds-inverted',
    })
    expect(problemsOf(form({ kind: 'text', pattern: '(' }))).toEqual({ pattern: 'pattern-invalid' })
    expect(
      problemsOf(form({ kind: 'date', earliest: '2026-09-02', latest: '2026-09-01' })),
    ).toEqual({ latest: 'date-window-empty' })
    expect(problemsOf(form({ kind: 'boolean', title: ' ', name: 'Value' }))).toMatchObject({
      name: 'formula-name-invalid',
    })
    expect(problemsOf(form({ kind: 'boolean', title: ' ' }))).toEqual({
      title: 'parameter-title-missing',
    })
  })

  it('names the option it is about', () => {
    const options = [
      option('gold', '金奖'),
      option('gold', '银奖'),
      option('Bronze', '铜奖'),
      option('fine', ''),
    ]
    expect(problemsOf(form({ options }))).toEqual({
      'name:gold银奖': 'choice-duplicate',
      'name:Bronze铜奖': 'formula-name-invalid',
    })
    expect(problemsOf(form({ options: [options[0]!, options[3]!] }))).toEqual({
      'label:fine': 'choice-label-missing',
    })
    expect(problemsOf(form({ options: [options[0]!, option('best', '金奖')] }))).toEqual({
      'label:best金奖': 'choice-label-duplicate',
    })
    expect(problemsOf(form({ options: [] }))).toEqual({ options: 'choice-empty' })
  })

  it('counts the others, whichever of the two comes first', () => {
    const parameters = withBoth()
    expect(problemsOf(form({ kind: 'boolean', name: 'count' }), parameters)).toEqual({
      name: 'parameter-name-taken',
    })
    expect(problemsOf(form({ kind: 'boolean', title: '次数' }), parameters)).toEqual({
      title: 'parameter-title-duplicate',
    })
    expect(problemsOf({ ...COUNT, title: '奖项' }, parameters, 'count')).toEqual({
      title: 'parameter-title-duplicate',
    })
    // its own name and title are no one else's
    expect(problemsOf(COUNT, parameters, 'count')).toEqual({})
  })
})

describe('the names suggested', () => {
  it('come from words the source can say, and from the kind otherwise', () => {
    expect(suggestedName({ title: 'Award level!', kind: 'choice' }, NONE)).toBe('award_level')
    expect(suggestedName({ title: '奖项', kind: 'choice' }, NONE)).toBe('level')
    expect(suggestedName({ title: '奖项', kind: 'choice' }, withBoth())).toBe('level_2')
    expect(suggestedName({ title: '2nd', kind: 'integer' }, NONE)).toBe('nd')
  })

  it('are different for every option', () => {
    const { options } = withOption(withOption(form({})))
    expect(options.map(({ name }) => name)).toEqual(['option_1', 'option_2'])
    expect(suggestedOption('Gold', [option('gold', '')])).toBe('gold_2')
  })
})

describe('the examples', () => {
  const examples = [
    { key: 'a', name: '一', input: { level: 'gold', count: 1 }, expected: '1' },
    { key: 'b', name: '二', input: { count: 2 }, expected: '2' },
  ]

  it('follow a parameter and its options to their new names', () => {
    const options = [option('first', '金奖', 'gold'), option('second', '银奖', 'silver')]
    expect(followRename(examples, 'level', 'place', options)).toEqual([
      { ...examples[0], input: { place: 'first', count: 1 } },
      examples[1],
    ])
    expect(followRename(examples, 'count', 'count', [])).toBe(examples)
  })

  it('forget a parameter that is gone, and nothing else', () => {
    expect(followRemoval(examples, 'level').map(({ input }) => input)).toEqual([
      { count: 1 },
      { count: 2 },
    ])
  })
})
