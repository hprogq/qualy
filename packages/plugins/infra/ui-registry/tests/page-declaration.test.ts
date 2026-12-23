import { describe, expect, it } from 'vitest'
import { BLANK_SHELL, PUBLIC } from '@qualy/ui-contract'
import { Ui, type PageOptions } from '../src/plugin.ts'

// What a page says it is about is read off its address, so a declaration
// that names a parameter the address does not have is wrong from the start.

const declare = (more: Pick<PageOptions, 'path' | 'object' | 'within'>) => () =>
  Ui.page({
    id: 'test/book',
    component: Ui.react('./client/Book'),
    layout: BLANK_SHELL,
    visibility: PUBLIC,
    ...more,
  })
const book = (param: string, more: { in?: 'query' } = {}) => ({ type: 'book', param, ...more })

describe('what a page is about', () => {
  it('is named by a parameter of its path, or by a key of the query', () => {
    expect(declare({ path: '/books/:bookId', object: book('bookId') })).not.toThrow()
    expect(
      declare({
        path: '/shelves/:shelfId',
        object: book('book', { in: 'query' }),
        within: { type: 'shelf', param: 'shelfId' },
      }),
    ).not.toThrow()
  })

  it.each([
    ['one the path does not have', { path: '/books', object: book('bookId') }],
    [
      'one said to be in the query that the path has',
      { path: '/books/:bookId', object: book('bookId', { in: 'query' }) },
    ],
    [
      'a container the path does not name',
      { path: '/books', within: { type: 'shelf', param: 'shelfId' } },
    ],
  ])('is refused as %s', (_, page) => {
    expect(declare(page)).toThrow(/test\/book is (about|within)/)
  })
})
