import { describe, expect, it } from 'vitest'
import { withRenderRequest } from '@qualy/web-rsc/request'
import { DOCK_COOKIE, FEATURE, historyKey, threadKey } from '../src/client/dock.ts'
import { prefetch } from '../src/client/panel-reads.server.ts'

// The assistant stands in a frame around every page. What the server knows of
// it when the html goes is in it, and nobody waits for a page over the rest.

const CONVERSATION = '11111111-1111-4111-8111-111111111111'
const NOTICE = `/llm/features/${FEATURE}/notice`
const page = { items: [], nextCursor: null, displayName: '测试' }
const abilities = { visible: true, abilities: [], allowed: [] }
const notice = { conditions: [], tips: [], digest: 'a'.repeat(64), seen: true }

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
        return answer === undefined ? new Response(null, { status: 503 }) : Response.json(answer)
      },
    } as never,
    () => prefetch({} as never),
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
      '/assistant/conversations': page,
    }
    const shut = await read(answers, null)
    expect(shut.asked).toEqual(['/assistant/abilities', NOTICE])
    expect(keys(shut.told)).not.toContainEqual(historyKey)
    // what cannot be had of it is left out, and the rest of the panel comes up
    const open = await read(answers, null, `${DOCK_COOKIE}=open.400.${CONVERSATION}`)
    expect(open.asked).toContain(`/assistant/conversations/${CONVERSATION}`)
    expect(keys(open.told)).toContainEqual(historyKey)
    expect(keys(open.told)).not.toContainEqual(threadKey(CONVERSATION))
  })
})
