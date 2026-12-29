import { describe, expect, it } from 'vitest'
import { APP_SHELL, BLANK_SHELL } from '@qualy/ui-contract'
import { firstPageHref } from '../src/first-page.ts'

// Where a new document goes before it is anything else.

const pages = [
  { id: 'things/list', path: '/things', layout: APP_SHELL },
  { id: 'things/one', path: '/things/:thing', layout: APP_SHELL },
  { id: 'door/login', path: '/login', layout: BLANK_SHELL },
  { id: 'terms/ask', path: '/terms', layout: BLANK_SHELL },
] as const
const asking = { first: 'terms/ask', pages } as const
const at = (address: string) => new URL(address, 'https://qualy.invalid')

describe('the page somebody goes through first', () => {
  it('is no detour where nothing is asked', () => {
    expect(firstPageHref({ pages }, at('/things'))).toBeUndefined()
  })

  it('is told where they were going', () => {
    expect(firstPageHref(asking, at('/things/7?tab=2&q=a b'))).toBe(
      `/terms?${new URLSearchParams({ next: '/things/7?tab=2&q=a%20b' }).toString()}`,
    )
    expect(firstPageHref(asking, at('/'))).toBe('/terms')
    expect(firstPageHref(asking, at('/nowhere'))).toBe('/terms?next=%2Fnowhere')
  })

  it('is not in the way of signing in, nor of itself', () => {
    expect(firstPageHref(asking, at('/login?resume=1'))).toBeUndefined()
    expect(firstPageHref(asking, at('/terms?next=/things'))).toBeUndefined()
    expect(firstPageHref(asking, at('/terms/'))).toBeUndefined()
  })

  it('is nowhere to go when the reader has no such page', () => {
    expect(firstPageHref({ first: 'terms/other', pages }, at('/things'))).toBeUndefined()
  })
})
