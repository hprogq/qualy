import { describe, expect, it } from 'vitest'
import {
  choiceLabel,
  displayDescription,
  displayTitle,
  INPUT_ORDER,
  normalizeAtomicSchema,
  normalizeInputSchema,
  type AtomicSchema,
} from '@qualy/value-schema'
import { inOwnWords } from '../src/scoring/own-words.ts'
import { recognitionFormFields } from '../src/scoring/recognition.ts'
import type { ScoringPlan } from '../src/scoring/plan.ts'

// A determination is shown under the name its question gave it. A formula
// that names its parameters in several languages used to outrank it: a
// reader's own language comes before the default, and the default is where
// an administrator's words are kept.

/** a parameter the way a formula declares it, named in two languages */
const LEVEL = {
  type: 'string',
  enum: ['national', 'provincial'],
  title: 'Level',
  description: 'Level of the contest',
  'x-qualy-enumLabels': { national: 'National', provincial: 'Provincial' },
  'x-qualy-i18n': {
    'zh-CN': {
      title: '竞赛级别',
      description: '主办单位的级别',
      enumLabels: { national: '国家级', provincial: '省部级' },
    },
  },
} as unknown as AtomicSchema

const LOCALES = ['zh-CN', 'en-US'] as const
const titles = (schema: AtomicSchema) =>
  LOCALES.map((locale) => displayTitle(schema, 'level', locale))

describe('the words a determination is shown under', () => {
  it('keeps the name typed on the question in every language', () => {
    expect(titles(inOwnWords({ ...LEVEL, title: '认定级别' }, LEVEL))).toEqual([
      '认定级别',
      '认定级别',
    ])
  })

  it('goes on translating a name nobody changed', () => {
    // as the formula has it by default, and as it has it in either language
    expect(titles(inOwnWords({ ...LEVEL, title: 'Level' }, LEVEL))).toEqual(['竞赛级别', 'Level'])
    expect(titles(inOwnWords({ ...LEVEL, title: '竞赛级别' }, LEVEL))).toEqual([
      '竞赛级别',
      '竞赛级别',
    ])
  })

  it('keeps a typed explanation, and leaves the names of the options translated', () => {
    const said = inOwnWords({ ...LEVEL, title: '认定级别', description: '以获奖证书为准' }, LEVEL)
    for (const locale of LOCALES) {
      expect(displayDescription(said, locale)).toBe('以获奖证书为准')
    }
    expect(choiceLabel(said as never, 'national', 'zh-CN')).toBe('国家级')
    expect(choiceLabel(said as never, 'national', 'en-US')).toBe('National')
    // the name alone was typed: the explanation is still the formula's own
    const named = inOwnWords({ ...LEVEL, title: '认定级别' }, LEVEL)
    expect(displayDescription(named, 'zh-CN')).toBe('主办单位的级别')
  })

  it('names the fields of a stored plan the same way, in the order of the arithmetic', () => {
    const plan = {
      inputSchema: normalizeInputSchema({
        type: 'object',
        properties: { level: LEVEL, rank: { type: 'integer', minimum: 1, maximum: 20 } },
        required: ['level', 'rank'],
        additionalProperties: false,
        [INPUT_ORDER]: ['rank', 'level'],
      } as never),
      parameters: {
        level: { kind: 'recognition', recognitionId: 'r-level', assignment: { kind: 'direct' } },
        rank: { kind: 'recognition', recognitionId: 'r-rank', assignment: { kind: 'direct' } },
      },
      recognitionSchemas: {
        'r-level': normalizeAtomicSchema({ ...LEVEL, title: '认定级别' }),
        'r-rank': normalizeAtomicSchema({
          type: 'integer',
          minimum: 1,
          maximum: 20,
          title: '认定名次',
        }),
      },
    } as unknown as ScoringPlan
    const fields = recognitionFormFields(plan) ?? []
    expect(fields.map((field) => field.id)).toEqual(['r-rank', 'r-level'])
    expect(fields.map((field) => displayTitle(field.schema, field.id, 'zh-CN'))).toEqual([
      '认定名次',
      '认定级别',
    ])
  })
})
