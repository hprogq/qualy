import { describe, expect, it } from 'vitest'
import { normalizeAtomicSchema, normalizeInputSchema } from '@qualy/value-schema'
import {
  contractChanges,
  type Contract,
  type ContractChanges,
} from '../src/client/review/contract-diff.ts'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// What a proposed source changes in what the formula takes and gives, read
// off the two compiled contracts and named as the page's language names it.
// It speaks in the page's words, so it is asked from inside a page.

function Asked({ ask }: { ask: () => void }) {
  ask()
  return null
}

const changesOf = async (before: Contract | null, after: Contract): Promise<ContractChanges> => {
  let answer: ContractChanges | undefined
  const view = await renderScreen({
    client: fakeClient({ app: { getManifest: emptyManifest() } }),
    children: <Asked ask={() => (answer = contractChanges(before, after, 'zh-CN'))} />,
  })
  await view.unmount()
  return answer!
}

const output = normalizeAtomicSchema({
  type: 'string',
  format: 'qualy-decimal',
  'x-qualy-maxScale': 2,
})

const category = (keys: readonly string[], labels: Readonly<Record<string, string>>) => ({
  type: 'string' as const,
  enum: keys,
  title: 'Achievement category',
  'x-qualy-enumLabels': Object.fromEntries(keys.map((key) => [key, key])),
  'x-qualy-i18n': {
    'zh-CN': {
      title: '成果类别',
      enumLabels: Object.fromEntries(keys.map((key) => [key, labels[key] ?? key])),
    },
  },
})
const WORDS = { competition: '学科竞赛', research: '科研成果', practice: '社会实践' }

const contract = (
  properties: Record<string, unknown>,
  order = Object.keys(properties),
): Contract => ({
  inputSchema: normalizeInputSchema({
    type: 'object',
    properties,
    required: order,
    additionalProperties: false,
    'x-qualy-order': order,
  } as never),
  outputSchema: output,
})

const code = (pattern: string, length: readonly [number, number]) => ({
  type: 'string' as const,
  minLength: length[0],
  maxLength: length[1],
  pattern,
  title: 'Reference code',
  'x-qualy-i18n': { 'zh-CN': { title: '认定编号' } },
})
const rank = { type: 'integer' as const, minimum: 1, maximum: 6, title: '名次' }

const before = contract({
  category: category(['competition', 'research'], WORDS),
  code: code('^[A-Z]{2}$', [2, 2]),
  rank,
})

/** what moved, without the words that label it */
const moved = (changes: ContractChanges) =>
  changes.parameters.map((one) => [
    one.key,
    one.title,
    one.kind,
    one.lines.map((line) => [line.before, line.after]),
  ])

describe('what a proposal changes in a contract', () => {
  it('names options added, removed and renamed in the page’s language', async () => {
    const after = contract({
      category: category(['research', 'practice'], { ...WORDS, research: '科研与学术' }),
      code: code('^[A-Z]{2}$', [2, 2]),
      rank,
    })
    expect(moved(await changesOf(before, after))).toEqual([
      [
        'category',
        '成果类别',
        'changed',
        [
          [null, '社会实践'],
          ['学科竞赛', null],
          ['科研成果', '科研与学术'],
        ],
      ],
    ])
  })

  it('says each rule that moved beside what it was', async () => {
    const after = contract({
      category: category(['competition', 'research'], WORDS),
      code: code('^COM-[0-9]{6}$', [10, 10]),
      rank: { ...rank, maximum: 8 },
    })
    const changes = moved(await changesOf(before, after))
    expect(changes.map((one) => [one[0], one[2]])).toEqual([
      ['code', 'changed'],
      ['rank', 'changed'],
    ])
    // the length and the pattern are two rules, each with its own line
    const lines = changes[0]![3] as [string, string][]
    expect(lines).toHaveLength(2)
    expect(lines[1]![0]).toContain('^[A-Z]{2}$')
    expect(lines[1]![1]).toContain('^COM-[0-9]{6}$')
  })

  it('lists a parameter that came or went, and says when the rest only changed places', async () => {
    const after = contract(
      {
        rank,
        category: category(['competition', 'research'], WORDS),
        unit: { type: 'string', format: 'qualy-decimal', 'x-qualy-maxScale': 1, title: '分值单位' },
      },
      ['rank', 'category', 'unit'],
    )
    const changes = await changesOf(before, after)
    expect(changes.parameters.map((one) => [one.key, one.kind])).toEqual([
      ['unit', 'added'],
      ['code', 'removed'],
    ])
    expect(changes.reordered).toBe(true)
  })

  it('sees nothing in the same contract read back with its keys in another order', async () => {
    const stored = JSON.parse(
      JSON.stringify(before, (_key, value: unknown) =>
        value !== null && typeof value === 'object' && !Array.isArray(value)
          ? Object.fromEntries(Object.entries(value).reverse())
          : value,
      ),
    ) as Contract
    expect(await changesOf(stored, before)).toEqual({ parameters: [], reordered: false })
  })

  it('has nothing to say where there was no contract before', async () => {
    expect(await changesOf(null, before)).toEqual({ parameters: [], reordered: false })
  })
})
