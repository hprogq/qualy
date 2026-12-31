import { describe, expect, it } from 'vitest'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import {
  asAutomatic,
  asConstant,
  asDetermined,
  asDirect,
  fittedTo,
  fromAutomatic,
  withFiling,
  withoutFiling,
} from '../src/client/items/editor/draft/handing.ts'
import {
  type Contract,
  type Draft,
  handleFor,
  type ScoringDraft,
} from '../src/client/items/editor/draft/shape.ts'

// Who gives what the arithmetic of a question takes, ticked and taken back:
// whatever was set is there again when it is wanted.

const LEVEL = {
  type: 'string',
  title: '级别',
  enum: ['national', 'city'],
  'x-qualy-enumLabels': { national: '国家级', city: '市级' },
}
const RANK = { type: 'integer', title: '名次', minimum: 1, maximum: 20 }
const FIRST = { type: 'integer', title: '第一名', minimum: 0, maximum: 10 }

const contractOf = (properties: Record<string, unknown>): Contract => ({
  inputSchema: {
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  } as unknown as NormalizedInputSchema,
  form: { valid: true, issues: [] },
  bindableFields: [],
})
const taken = { contract: contractOf({ level: LEVEL, rank: RANK, first: FIRST }), locale: 'zh-CN' }

const scoring: ScoringDraft = {
  method: 'calculated',
  original: null,
  calculator: { ref: 'formula@1', config: { versionId: 'v1' } },
  configured: true,
  touched: false,
  recognitions: {},
  bindings: {
    level: { kind: 'constant', value: undefined },
    rank: { kind: 'constant', value: 3 },
    first: { kind: 'constant', value: 5 },
  },
}
const draft: Draft = {
  title: '竞赛',
  scoreGroupId: 'g',
  description: '',
  basis: '',
  maxEntries: '1',
  folding: 'sum',
  topN: '2',
  mode: 'review',
  participant: true,
  administrative: false,
  fields: [],
  summaryFieldIds: [],
  fixedValue: '',
  scoring,
  stages: [],
}

const calculated = (one: Draft) => {
  if (one.scoring.method !== 'calculated') throw new Error('not scored by a rule')
  return one.scoring
}
const determinedOf = (one: Draft, parameter: string) => {
  const { bindings, recognitions } = calculated(one)
  const binding = bindings[parameter]
  return binding?.kind === 'recognition' ? recognitions[binding.handle] : undefined
}

describe('who gives what the arithmetic takes', () => {
  it('keeps the fixed value under a parameter that is determined for a while', () => {
    const determined = asDetermined(draft, 'rank', taken)
    expect(determinedOf(determined, 'rank')).toMatchObject({ label: '名次', fieldId: null })
    // it is the reviewer's to say, and nobody is asked for it on the form
    expect(determined.fields).toEqual([])
    const back = asConstant(determined, 'rank', taken)
    expect(calculated(back).bindings['rank']).toEqual({ kind: 'constant', value: 3 })
    expect(calculated(back).recognitions).toEqual({})
  })

  it('keeps what was set of a determination, and the field it was asked by', () => {
    const handle = handleFor('level')
    const asked = withFiling(asDetermined(draft, 'level', taken), handle, taken)
    expect(asked.fields).toMatchObject([{ type: 'choice', label: '级别', required: true }])
    const [field] = asked.fields
    const named: Draft = {
      ...asked,
      scoring: {
        ...calculated(asked),
        recognitions: {
          [handle]: { ...calculated(asked).recognitions[handle]!, label: '认定级别' },
        },
      },
    }
    const constant = asConstant(named, 'level', taken)
    // it came with the determination, and goes with it
    expect(constant.fields).toEqual([])
    const again = asDetermined(constant, 'level', taken)
    expect(determinedOf(again, 'level')).toMatchObject({ label: '认定级别', fieldId: field!.id })
    expect(again.fields).toEqual([field])
  })

  it('puts a field back where it was, and starts none twice', () => {
    const [level, rank] = [handleFor('level'), handleFor('rank')]
    const both = withFiling(
      withFiling(asDetermined(asDetermined(draft, 'level', taken), 'rank', taken), level, taken),
      rank,
      taken,
    )
    expect(both.fields.map(({ label }) => label)).toEqual(['级别', '名次'])
    const without = withoutFiling(both, level, taken)
    expect(without.fields.map(({ label }) => label)).toEqual(['名次'])
    expect(determinedOf(without, 'level')).toMatchObject({ fieldId: null })
    const again = withFiling(without, level, taken)
    expect(again.fields).toEqual(both.fields)
    expect(withFiling(again, level, taken)).toBe(again)
  })

  it('leaves a field that somebody made theirs on the form, and takes it up again', () => {
    const handle = handleFor('rank')
    const asked = withFiling(asDetermined(draft, 'rank', taken), handle, taken)
    const own: Draft = {
      ...asked,
      fields: asked.fields.map((field) => ({ ...field, label: '证书上的名次' })),
      scoring: {
        ...calculated(asked),
        recognitions: {
          [handle]: { ...calculated(asked).recognitions[handle]!, brought: false },
        },
      },
    }
    const alone = withoutFiling(own, handle, taken)
    // by itself it still takes what it took
    expect(alone.fields).toMatchObject([
      { type: 'integer', label: '证书上的名次', min: '1', max: '20' },
    ])
    const again = withFiling(alone, handle, taken)
    expect(again.fields).toHaveLength(1)
    expect(determinedOf(again, 'rank')?.fieldId).toBe(own.fields[0]!.id)
  })

  it('asks nobody anything while everybody is given it, and everything after that as before', () => {
    const handle = handleFor('level')
    const before = withFiling(asDetermined(draft, 'level', taken), handle, taken)
    const automatic = asAutomatic(before, taken)
    expect(automatic.mode).toBe('automatic')
    expect(calculated(automatic).recognitions).toEqual({})
    expect(calculated(automatic).bindings['level']).toEqual({ kind: 'constant', value: undefined })
    expect(automatic.fields).toEqual([])
    const back = fromAutomatic(automatic, 'review', taken)
    expect(back.mode).toBe('review')
    expect(determinedOf(back, 'level')).toMatchObject({ fieldId: before.fields[0]!.id })
    expect(determinedOf(back, 'rank')).toBeUndefined()
    expect(back.fields).toEqual(before.fields)
  })

  it('asks for everything on the form where nobody judges what is filed', () => {
    const determined = asDetermined(asDetermined(draft, 'level', taken), 'rank', taken)
    const direct = asDirect(determined, taken)
    expect(direct.mode).toBe('direct')
    expect(direct.fields).toMatchObject([
      { label: '级别', required: true },
      { label: '名次', required: true },
    ])
    // and so for whatever is handed over from then on
    const more = asDetermined(direct, 'first', taken)
    expect(more.fields.at(-1)).toMatchObject({ label: '第一名', required: true })
    expect(determinedOf(more, 'first')?.fieldId).toBe(more.fields.at(-1)!.id)
  })

  it('lets go of what another version asks for no more, and has it again with the version', () => {
    const handle = handleFor('level')
    const before = withFiling(asDetermined(draft, 'level', taken), handle, taken)
    const later = { contract: contractOf({ rank: RANK, share: FIRST }), locale: 'zh-CN' }
    const fitted = fittedTo(before, later)
    expect(Object.keys(calculated(fitted).bindings).toSorted()).toEqual(['rank', 'share'])
    expect(calculated(fitted).bindings['share']).toEqual({ kind: 'constant', value: undefined })
    expect(calculated(fitted).bindings['rank']).toEqual({ kind: 'constant', value: 3 })
    expect(calculated(fitted).recognitions).toEqual({})
    expect(fitted.fields).toEqual([])
    const back = fittedTo(fitted, taken)
    expect(determinedOf(back, 'level')).toMatchObject({ fieldId: before.fields[0]!.id })
    expect(calculated(back).bindings['first']).toEqual({ kind: 'constant', value: 5 })
    // nothing to fit is nothing changed
    expect(fittedTo(before, taken)).toBe(before)
  })
})
