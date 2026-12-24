import { PLAIN } from '@qualy/plugin-assessment-formula/testkit'
import type { Parameter } from '../../src/formula/parameters.ts'

// The formula these suites write: so much for every time, and for a silver
// prize once, however often it was won.

export const language = PLAIN.id

/** what it is told, in the words a model says it in */
export const PARAMETERS: readonly [Parameter, Parameter] = [
  { name: 'count', title: '次数', type: 'integer', least: 1, most: 9 },
  {
    name: 'grade',
    title: '奖项',
    type: 'choice',
    options: [
      { value: 'gold', label: '金奖' },
      { value: 'silver', label: '银奖' },
    ],
  },
]

export const sourceOf = (rate: number, heading = '') =>
  [
    ...(heading === '' ? [] : [`# ${heading}`]),
    `when grade is silver: give ${rate}`,
    ...Array.from({ length: 9 }, (_, at) => `when count is ${at + 1}: give ${rate * (at + 1)}`),
  ].join('\n')

export const example = (name: string, count: number, expected: string, grade = 'gold') => ({
  name,
  input: { count, grade },
  expected,
})
