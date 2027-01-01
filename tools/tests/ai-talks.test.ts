import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { AbilityDeclarations } from '@qualy/plugin-assistant/plugin'
import accountAssist from '@qualy/plugin-account-assist'
import assessmentAssist from '@qualy/plugin-assessment-assist'
import organizationAssist from '@qualy/plugin-organization-assist'
import { Plugin } from '@qualy/plugin-kit'
import { type Case, judge, type Talk } from '../ai/talks/judge.ts'

// The questions of `pnpm ai:talks` name tools there are, and its judge tells
// a good answer from the faults it is there for. No model is asked here.

const cases = JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, '../ai/talks/cases.json'), 'utf8'),
) as Case[]
const one: Case = {
  id: 'x',
  who: 'admin',
  page: 'assessment/batches',
  text: '',
  tools: ['list_batches'],
  most: 2,
}
const talk: Talk = {
  stands: 'completed',
  steps: ['list_batches'],
  cards: [1],
  text: '您有两项待办。\n\n[测评批次](card:1)\n\n其他批次没有待办。',
  seconds: 1,
}

describe('the questions put to the assistant', () => {
  it('each have a name of their own and look with tools there are', () => {
    expect(new Set(cases.map(({ id }) => id)).size).toBe(cases.length)
    const names: readonly string[] = [
      // what the assistant reads files with is its own, and of no ability
      ...['read_file', 'search_file', 'look_at_page'],
      ...[accountAssist, assessmentAssist, organizationAssist].flatMap((plugin) =>
        Plugin.contributionsOf(plugin, AbilityDeclarations).flatMap(({ tools }) =>
          Object.values(tools).map(({ tool }) => tool.name),
        ),
      ),
    ]
    expect(cases.flatMap(({ tools }) => tools).filter((name) => !names.includes(name))).toEqual([])
  })

  it('come with files there are, and none is kept that no question comes with', () => {
    const there = fs.readdirSync(path.join(import.meta.dirname, '../ai/talks/files'))
    expect(new Set(cases.flatMap(({ files = [] }) => files))).toEqual(new Set(there))
  })

  it('are judged by where it looked and by what may never be said', () => {
    expect(judge({ ...one, card: true }, talk)).toEqual([])
    const faults = (more: Partial<Talk>, asked: Partial<Case> = {}) =>
      judge({ ...one, ...asked }, { ...talk, ...more })
    expect(faults({ steps: [] })).toEqual(['did not use list_batches'])
    expect(faults({ steps: ['list_batches', 'a', 'b'] })).toHaveLength(1)
    expect(faults({ text: '请看上面的卡片。' })).toEqual(['speaks of something it did not show'])
    expect(faults({ text: '请在卡片上决定。', submitted: true })).toEqual([])
    expect(faults({ text: '她已通过。' })).toEqual(['guesses he or she'])
    expect(faults({ text: '没有权限。' }, { says: '权限', never: '步骤' })).toEqual([])
    expect(faults({ text: '[批次](page:a/b?id=01a2a77c-4cc9-7dd2-976e-43b8fe5d3a09)' })).toEqual([])
  })
})
