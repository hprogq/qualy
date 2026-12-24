import { describe, expect, it } from 'vitest'
import { QUALY_IDENTITY_HEADER } from '@qualy/api-kit'
import { renderedFetch } from '../src/routing/rendered-fetch.ts'
import { adoptDocumentIdentity } from '../src/session/document-identity.ts'

// A file of its own: whose a page is, is known for as long as the module is.

describe('a navigation asked for before the page knows whose it is', () => {
  it('waits, says so once it does, and is let go when it is given up', async () => {
    const asked: (string | null)[] = []
    const send = renderedFetch({
      identity: { releaseId: 'test', clientProtocol: 5 },
      locale: 'en-US',
      onClientUnsupported: () => {},
      fetch: async (request) => {
        asked.push((request as Request).headers.get(QUALY_IDENTITY_HEADER))
        return new Response('flight', { headers: { 'content-type': 'text/x-component' } })
      },
    })
    const given = new AbortController()
    const abandoned = send(new Request('http://localhost/a.rsc', { signal: given.signal }))
    const wanted = send(new Request('http://localhost/b.rsc'))
    const gone = new DOMException('elsewhere', 'AbortError')
    given.abort(gone)
    await expect(abandoned).rejects.toBe(gone)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(asked).toEqual([])

    adoptDocumentIdentity('somebody')
    expect((await wanted).status).toBe(200)
    expect(asked).toEqual(['somebody'])
  })
})
