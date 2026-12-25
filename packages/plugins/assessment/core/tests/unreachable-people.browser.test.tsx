import { Effect } from 'effect'
import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { UnreachablePeople } from '../src/client/roster/UnreachablePeople.tsx'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

const BATCH_ID = '11111111-1111-4111-8111-111111111111'
const person = (n: number) => `44444444-4444-4444-8444-4444444444${String(n).padStart(2, '0')}`

interface Request {
  query?: Record<string, unknown>
}

const open = (children: React.ReactNode, over: Record<string, unknown>) =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      assessment: over,
    }),
    routes: [{ path: '/', element: children }],
    route: '/',
  })

// The people a route finds nowhere, asked for by the unit kinds a route
// still being composed looks for: the same list the roster's dialog opens,
// for a screen with nowhere to open anybody from.
describe('the people a route being composed finds nowhere', () => {
  it('lists them for the unit kinds asked, a page at a time, without offering to open them', async () => {
    const asked = vi.fn((request: Request) =>
      Effect.succeed({
        items: Array.from({ length: request.query?.['page'] === '2' ? 2 : 10 }, (_, n) => ({
          participantId: person(n),
          userId: person(n),
          displayName: `同学${n}`,
          businessNo: `2023${String(n).padStart(4, '0')}`,
          unitPath: ['示例大学', '软件学院'],
        })),
        total: 12,
        page: Number(request.query?.['page'] ?? 1),
        pageSize: 10,
      }),
    )
    await open(<UnreachablePeople batchId={BATCH_ID} of={{ nodeTypeIds: ['class', 'grade'] }} />, {
      listUnreachableParticipants: asked,
    })
    await expect.element(page.getByTestId('unreachable-people')).toHaveAttribute('data-total', '12')
    expect(asked.mock.calls[0]![0].query).toMatchObject({
      nodeTypeIds: ['class', 'grade'],
      page: '1',
      limit: '10',
    })
    // listed, and not a way anywhere
    const listed = page.getByTestId('unreachable-person')
    expect(listed.elements()).toHaveLength(10)
    expect(listed.elements().every((row) => row.tagName !== 'BUTTON')).toBe(true)
    await page.getByTestId('unreachable-pager').getByRole('button', { name: '2' }).click()
    await expect.poll(() => asked.mock.calls.at(-1)![0].query?.['page']).toBe('2')
  })
})
