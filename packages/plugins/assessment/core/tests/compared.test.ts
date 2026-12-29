import { describe, expect, it } from 'vitest'
import { comparedOf } from '../src/client/review/bench/compared.ts'
import { markOf } from '../src/client/review/bench/repeats.ts'
import { speaks } from './support/speaks.ts'

// Two claims of one person laid side by side, for a reviewer who has to say
// whether they are the same thing.

speaks('en-US')

const field = (label: string, type: string, id?: string) => ({
  key: label.toLowerCase(),
  label,
  type,
  ...(id === undefined ? {} : { id }),
})
const filing = (fields: readonly object[], payload: object) => ({
  formConfig: { fields },
  payload,
})

describe('two claims side by side', () => {
  it('says what both were asked line by line, and what only one was on its own side', () => {
    const mine = filing(
      [
        field('Contest', 'text'),
        field('Day', 'date'),
        field('Place', 'integer'),
        field('Proof', 'attachment'),
        field('Term', 'text'),
      ],
      { contest: '“Robot” Contest 2026', day: '2026-05-03', place: 1, term: 'Spring' },
    )
    const theirs = filing(
      [
        field('Contest', 'text'),
        field('Place', 'integer'),
        field('Day', 'date'),
        field('Host', 'text'),
      ],
      { contest: 'robot contest 2026', day: '2026-05-03', place: 1 },
    )
    expect(comparedOf(mine, theirs)).toEqual({
      both: [
        // however it was typed
        { name: 'Contest', mine: '“Robot” Contest 2026', theirs: 'robot contest 2026', same: true },
        { name: 'Day', mine: '2026-05-03', theirs: '2026-05-03', same: true },
        // many things came first
        { name: 'Place', mine: '1', theirs: '1', same: false },
      ],
      mine: [{ name: 'Term', says: 'Spring' }],
      // what was not answered is not said
      theirs: [],
    })
  })

  it('knows a field by its id where it was given another name', () => {
    const one = filing([field('Name', 'text', 'f1')], { name: 'Choir evening' })
    const other = filing([field('Title', 'text', 'f1')], { title: 'Poetry evening' })
    expect(comparedOf(one, other).both).toEqual([
      { name: 'Name', mine: 'Choir evening', theirs: 'Poetry evening', same: false },
    ])
  })
})

describe('what another claim has to do with this one', () => {
  const repeat = (says: string, over: object = {}) =>
    ({ says, note: null, numbers: [], ...over }) as never

  it('has to be looked at where it may be the same, or the same file came with both', () => {
    const none = { sameFile: false }
    expect(markOf(none, undefined)).toBeNull()
    expect(markOf({ sameFile: true }, undefined)).toEqual({ due: 'Same file', says: null })
    expect(markOf(none, repeat('same', { note: 'one certificate' }))).toEqual({
      due: 'one certificate',
      says: null,
    })
    // said to be another year of it, and with the very same file all the same
    expect(markOf({ sameFile: true }, repeat('series', { note: 'another year' }))).toEqual({
      due: 'Same file',
      says: 'another year',
    })
    expect(markOf(none, repeat('series', { note: 'another year' }))).toEqual({
      due: null,
      says: 'another year',
    })
    expect(markOf(none, repeat('unclear', { numbers: ['CX202501'] }))).toEqual({
      due: 'The same number CX202501',
      says: null,
    })
  })
})
