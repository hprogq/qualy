import { describe, expect, it } from 'vitest'
import { changedFieldsOf } from '../src/entry/changes.ts'
import { identityPartsOf, lineOf } from '../src/entry/identity.ts'
import { requiredOf } from '../src/entry/required.ts'

// What is told of a claim from its form and its answers alone: its name, what
// it still lacks, and what was changed in it.

const field = (key: string, type: string, over: object = {}) => ({
  id: `f-${key}`,
  key,
  type,
  label: `${key} 字段`,
  ...over,
})
const form = (...fields: object[]) => ({ fields })

describe('what a form still wants', () => {
  const FORM = form(
    field('title', 'text', { required: true }),
    field('count', 'integer', { required: true }),
    field('shared', 'boolean', { required: true }),
    field('proof', 'attachment', { required: true }),
    field('note', 'text'),
  )

  it('counts the fields it demands, and names those that say nothing', () => {
    expect(requiredOf(FORM, { formConfig: FORM, payload: {} })).toEqual({
      total: 4,
      missing: ['title 字段', 'count 字段', 'shared 字段', 'proof 字段'],
    })
    // a no and a nought are answers; spaces and a list of no files are not
    expect(
      requiredOf(FORM, {
        formConfig: FORM,
        payload: { title: '   ', count: 0, shared: false, proof: [] },
      }).missing,
    ).toEqual(['title 字段', 'proof 字段'])
  })

  it('holds a draft to the form as it stands now, a renamed field keeping its answer', () => {
    const later = form(
      field('name', 'text', { id: 'f-title', required: true }),
      field('count', 'text', { required: true }),
      field('date', 'date', { required: true }),
    )
    expect(
      requiredOf(later, { formConfig: FORM, payload: { title: '社区图书整理', count: 3 } }),
    ).toEqual({ total: 3, missing: ['count 字段', 'date 字段'] })
  })

  it('takes a form it cannot read, and a key every object answers to, for nothing said', () => {
    expect(requiredOf(null, { formConfig: null, payload: null })).toEqual({ total: 0, missing: [] })
    const odd = form(field('constructor', 'text', { required: true }))
    expect(requiredOf(odd, { formConfig: odd, payload: {} }).missing).toHaveLength(1)
  })
})

describe('what was changed in a claim', () => {
  const FORM = form(field('title', 'text'), field('level', 'choice'), field('proof', 'attachment'))
  const filed = (payload: object, formConfig: object = FORM) => ({ formConfig, payload })

  it('names the fields that read differently, in the form’s order', () => {
    expect(
      changedFieldsOf(
        filed({ title: 'a', level: 'x', proof: ['1'] }),
        filed({ title: 'a', level: 'y', proof: ['1', '2'] }),
      ),
    ).toEqual(['level 字段', 'proof 字段'])
    expect(changedFieldsOf(filed({ title: 'a' }), filed({ title: 'a' }))).toEqual([])
  })

  it('takes a blank for no answer, and a renamed field for the same one', () => {
    expect(changedFieldsOf(filed({}), filed({ title: '', proof: [] }))).toEqual([])
    const renamed = form(field('name', 'text', { id: 'f-title' }))
    expect(changedFieldsOf(filed({ title: 'a' }), filed({ name: 'a' }, renamed))).toEqual([])
    expect(changedFieldsOf(filed({ title: 'a' }), filed({ name: 'b' }, renamed))).toEqual([
      'name 字段',
    ])
  })
})

describe('what a claim is called', () => {
  it('says its words first, and names its figures', () => {
    const FORM = form(
      field('average', 'decimal'),
      field('title', 'text'),
      field('level', 'choice', { options: [{ value: 'p', label: '省部级' }] }),
    )
    expect(
      lineOf(
        identityPartsOf({
          formConfig: FORM,
          displayConfig: null,
          payload: { average: '97.29', title: '程序设计竞赛', level: 'p' },
        }),
      ),
    ).toEqual([
      { label: null, value: '程序设计竞赛' },
      { label: null, value: '省部级' },
      { label: 'average 字段', value: '97.29' },
    ])
  })
})
