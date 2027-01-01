import { describe, expect, it } from 'vitest'
import { withRenderRequest } from '@qualy/web-rsc/request'
import { DOCK_COOKIE, DOCK_KEY, FEATURE, threadKey } from '../src/client/dock.ts'
import { prefetch } from '../src/client/panel-reads.server.ts'

// The assistant stands in a frame around every page. What the server knows of
// it when the html goes is in it, and nobody waits for a page over the rest.

const CONVERSATION = '11111111-1111-4111-8111-111111111111'
const NOTICE = `/llm/features/${FEATURE}/notice`
const here = { reader: '林知远', about: null, offers: '查看会议室', asks: [] }
const abilities = { visible: true, open: [], kinds: [], materials: [], allowed: [] }
const notice = { conditions: [], tips: [], digest: 'a'.repeat(64), seen: true }

/** the page the document is of, and what it opens */
const PAGES = [
  {
    id: 'auth/users',
    path: '/organization/users',
    title: '用户',
    object: { type: 'user', param: 'user', in: 'query' },
  },
]
const HERE = { query: { page: 'auth/users', params: { user: 'u-1' } } }

const read = async (
  answers: Readonly<Record<string, unknown>>,
  late: string | null,
  cookie?: string,
) => {
  const asked: string[] = []
  const began = Date.now()
  const told = await withRenderRequest(
    {
      url: new URL('http://site.test/organization/users'),
      renderedAt: Date.now(),
      locale: 'zh-CN',
      identity: 'reader',
      release: { releaseId: 'r', clientProtocol: 1 },
      apiOrigin: 'http://api.test',
      cookie,
      dispatchApi: async (sent: Request) => {
        const path = new URL(sent.url).pathname.replace(/^\/api/, '')
        asked.push(path)
        if (path === late) await new Promise((go) => setTimeout(go, 3_000))
        const answer = answers[path]
        if (answer instanceof Response) return answer
        return answer === undefined ? new Response(null, { status: 503 }) : Response.json(answer)
      },
    } as never,
    () =>
      prefetch({
        url: new URL('http://site.test/organization/users?user=u-1'),
        manifest: { pages: PAGES },
      } as never),
  )
  return { told, asked, took: Date.now() - began }
}
const keys = (told: Awaited<ReturnType<typeof read>>['told']) =>
  told?.hydration?.queries.map(({ queryKey }) => queryKey) ?? []

describe('the assistant in the frame of a page', () => {
  it('holds nothing back for longer than the frames may, and hands over what is still coming', async () => {
    const { told, took } = await read(
      {
        '/assistant/abilities': abilities,
        [NOTICE]: notice,
      },
      NOTICE,
    )
    expect(took).toBeLessThan(1_500)
    expect(told?.coming?.map(({ queryKey }) => queryKey)).toEqual([
      ['llmFeatures', 'notice', { params: { code: FEATURE } }],
    ])
  })

  it('reads the conversation of a panel that was left open, and nothing of one that was not', async () => {
    const answers = {
      '/assistant/abilities': abilities,
      [NOTICE]: notice,
      '/assistant/here': here,
    }
    const shut = await read(answers, null)
    expect(shut.asked).toEqual(['/assistant/abilities', NOTICE])
    expect(keys(shut.told)).not.toContainEqual(['assistant', 'getHere', HERE])
    // what cannot be had of it is left out, and the rest of the panel comes up
    const open = await read(answers, null, `${DOCK_COOKIE}=open.400.${CONVERSATION}`)
    expect(open.asked).toContain(`/assistant/conversations/${CONVERSATION}`)
    // asked about the page the document is of, as the panel will ask in the browser
    expect(keys(open.told)).toContainEqual(['assistant', 'getHere', HERE])
    expect(keys(open.told)).not.toContainEqual(threadKey(CONVERSATION))
  })

  it('opens on a new one where the conversation that was left open is gone', async () => {
    const answers = {
      '/assistant/abilities': abilities,
      [NOTICE]: notice,
      '/assistant/here': here,
      [`/assistant/conversations/${CONVERSATION}`]: Response.json(
        { _tag: 'ASSISTANT_REFUSED', reason: 'missing' },
        { status: 409 },
      ),
    }
    const dockOf = async (given: typeof answers | Record<string, unknown>) => {
      const { told } = await read(given, null, `${DOCK_COOKIE}=open.400.${CONVERSATION}`)
      return told?.hydration?.queries.find(
        ({ queryKey }) => queryKey[0] === DOCK_KEY[0] && queryKey[1] === DOCK_KEY[1],
      )?.state.data
    }
    expect(await dockOf(answers)).toMatchObject({ open: true, conversation: undefined })
    // one that only could not be read now is still the one they left open
    const { [`/assistant/conversations/${CONVERSATION}`]: _, ...unread } = answers
    expect(await dockOf(unread)).toMatchObject({ open: true, conversation: CONVERSATION })
  })

  it('always says where the panel was left, and waits longer for one that was open', async () => {
    const answers = { '/assistant/abilities': abilities, [NOTICE]: notice, '/assistant/here': here }
    // without it the document would take the panel for closed, and keep it so
    const late = await read(answers, '/assistant/abilities')
    expect(keys(late.told)).toContainEqual(DOCK_KEY)
    const open = await read(answers, '/assistant/abilities', `${DOCK_COOKIE}=open.400`)
    expect(keys(open.told)).toContainEqual(DOCK_KEY)
    expect(open.took).toBeGreaterThan(late.took)
    expect(open.took).toBeLessThan(2_500)
  })
})
