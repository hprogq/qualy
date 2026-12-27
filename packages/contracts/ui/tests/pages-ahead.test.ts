import { describe, expect, it } from 'vitest'
import { PAGES_AHEAD_MAX, pagesAheadHref, pagesAskedOf } from '../src/browser-surface.ts'

// How an open page asks for the pages its navigation leads to, and what a server
// takes for such a question: addresses of its own site and nothing else.

const asked = (href: string) => pagesAskedOf(new URL(href, 'http://localhost').searchParams)

describe('the pages asked for ahead', () => {
  it('are named by their addresses, with their frames or without, in the order they were given', () => {
    const pages = [
      { pathname: '/rounds/a/claims', framed: false },
      { pathname: '/account', framed: true },
      { pathname: '/library/terms', framed: false },
    ]
    expect(asked(pagesAheadHref(pages))).toEqual({ pages, held: undefined })
    expect(asked(pagesAheadHref(pages, 'as-now'))).toEqual({ pages, held: 'as-now' })
  })

  it('are no other question, and no other site', () => {
    for (const search of [
      '',
      '?for=as-now',
      '?page=rounds',
      '?page=//elsewhere.example/a',
      '?page=https://elsewhere.example/a',
      '?page=/\\elsewhere.example',
      '?page=/rounds?tab=x',
      '?page=/rounds%23part',
      '?page=/rounds&_routes=page:rounds',
      '?page=/rounds&for=a&for=b',
      `?${Array.from({ length: PAGES_AHEAD_MAX + 1 }, (_, at) => `page=/p${String(at)}`).join('&')}`,
    ])
      expect(asked(`/__qualy/pages${search}`), search).toBeUndefined()
  })
})
