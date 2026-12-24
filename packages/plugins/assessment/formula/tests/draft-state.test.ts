import { describe, expect, it } from 'vitest'
import { savedForm, type SavedContent } from '../src/client/draft/content.ts'
import {
  adopt,
  arrived,
  edit,
  isDirty,
  keepOver,
  opened,
  put,
  saved,
  type SavedDraft,
} from '../src/client/draft/draft-state.ts'
import { emptyContent } from '../src/content.ts'

// The draft in the editor against the one the server has: what is unsaved,
// what is followed, and what is never written over.

const { parameters } = emptyContent('plain')
const revision = (
  draftRevision: number,
  source: string,
  more: Partial<SavedContent> = {},
): SavedDraft => ({
  draftRevision,
  draft: {
    source,
    parameters,
    examples: [{ name: '一次', input: { a: 1, b: 2 }, expected: '1' }],
    ...more,
  },
})
const FIRST = revision(3, 'give 1')

describe('a draft', () => {
  it('has nothing to save as it was opened, nor once an edit is taken back', () => {
    const state = opened(FIRST)
    expect(isDirty(state)).toBe(false)
    const typed = edit(state, { source: 'give 2' })
    expect(isDirty(typed)).toBe(true)
    expect(isDirty(edit(typed, { source: 'give 1' }))).toBe(false)
  })

  it('does not take the order of an example’s values for an edit', () => {
    const [example] = opened(FIRST).content.examples
    const turned = { ...example!, input: { b: 2, a: 1 } }
    expect(isDirty(edit(opened(FIRST), { examples: [turned] }))).toBe(false)
  })

  it('has begun once something is written, and stays begun', () => {
    const empty = opened(revision(1, ' '))
    expect(empty.begun).toBe(false)
    expect(put(empty, empty.content).begun).toBe(true)
    expect(edit(opened(FIRST), { source: '' }).begun).toBe(true)
  })
})

describe('a save of its own', () => {
  it('leaves what was typed meanwhile, which is then unsaved', () => {
    const sent = edit(opened(FIRST), { source: 'give 2' })
    const typed = edit(sent, { source: 'give 23' })
    const answer = { draftRevision: 4, draft: savedForm(sent.content) }
    const after = saved(typed, answer)
    expect(after.content.source).toBe('give 23')
    expect(after.base.revision).toBe(4)
    expect(isDirty(after)).toBe(true)
    expect(isDirty(saved(sent, answer))).toBe(false)
  })
})

describe('a revision somebody else saved', () => {
  const next = revision(4, 'give 9')

  it('is followed while there is nothing here to lose', () => {
    const { state, followed } = arrived(opened(FIRST), next)
    expect(followed).toBe(true)
    expect(state.content.source).toBe('give 9')
    expect(state.seed).toBe(2)
  })

  it('leaves unsaved edits alone, and is only told of', () => {
    const mine = edit(opened(FIRST), { source: 'give 2' })
    const { state, followed } = arrived(mine, next)
    expect(followed).toBe(false)
    expect(state).toMatchObject({
      moved: true,
      content: { source: 'give 2' },
      base: { revision: 3 },
    })
    // keeping mine changes what the next save is made on, and nothing else
    expect(keepOver(state, next)).toMatchObject({
      moved: false,
      content: { source: 'give 2' },
      base: { revision: 4 },
    })
    expect(adopt(state, next)).toMatchObject({ moved: false, content: { source: 'give 9' } })
  })

  it('changes nothing on screen where it holds what is here', () => {
    const mine = edit(opened(FIRST), { source: 'give 9' })
    const { state, followed } = arrived(mine, next)
    expect(followed).toBe(false)
    expect(isDirty(state)).toBe(false)
    expect(state.seed).toBe(mine.seed)
  })
})
