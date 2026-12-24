import { Schema } from 'effect'
import { accountView } from '@qualy/plugin-assessment/api/results'
import { describe, expect, it } from 'vitest'
import { differencesOf, type Frozen, isIntact, isWhole } from '../src/content.ts'
import { mainGroups } from '../src/paper.ts'
import kept from './kept/2026-12-24.json' with { type: 'json' }

// A copy as the database has held them since the day this one is named by.
//
// People were shown such copies and appeal against them, so whatever becomes
// of this code, it has to find them whole and be able to say what they say. A
// change that fails here has to read the old copies beside the new ones; the
// file is never made again to suit it.

describe('a copy kept since 2026-12-24', () => {
  const copy = kept as unknown as Frozen

  it('is still what was taken, account by account and as a whole', () => {
    expect(copy.accounts.map(isIntact)).toEqual(copy.accounts.map(() => true))
    expect(isWhole(copy)).toBe(true)
    expect(differencesOf(copy.accounts, copy.accounts)).toEqual([])
  })

  it('can still be told to whoever is in it', () => {
    const read = Schema.decodeUnknownSync(accountView)
    expect(copy.accounts.map(({ account }) => read(account).total)).toEqual([
      '7.00',
      '3.00',
      '3.00',
      '1.00',
      '-0.50',
    ])
    expect(mainGroups(copy.round.groups).map(({ name }) => name)).toEqual(['Conduct', 'Sports'])
  })
})
