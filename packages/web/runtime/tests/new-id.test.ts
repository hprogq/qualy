import { afterEach, expect, it, vi } from 'vitest'
import { newId } from '../src/data/new-id.ts'

// An id made on the page, wherever the page was reached.

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

afterEach(() => vi.unstubAllGlobals())

it('is one the server takes, over https and without it', () => {
  expect(newId()).toMatch(ID)
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) })
  const some = Array.from({ length: 200 }, newId)
  for (const one of some) expect(one).toMatch(ID)
  expect(new Set(some).size).toBe(some.length)
})
