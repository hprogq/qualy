import { describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { AttemptsOutline, AttemptsTable } from '../src/client/records/AttemptsTable.tsx'
import type { Attempt } from '../src/client/records/attempts.ts'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'
import { Effect } from 'effect'

// A list before it is here stands exactly as it will: whatever is grey turns
// into words where it is.

const attempt: Attempt = {
  id: '0d000000-0000-4000-8000-000000000001',
  occurredAt: '2026-05-01T04:00:00.000Z',
  outcome: 'success',
  entrance: { code: 'local', name: '邮箱密码' },
  userAgent: null,
  clientIp: '192.0.2.1',
  current: false,
} as never

const both = () =>
  renderScreen({
    route: '/',
    client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
    children: (
      <div style={{ width: 760 }}>
        <div data-testid="waits">
          <AttemptsOutline />
        </div>
        <div data-testid="rows">
          <AttemptsTable rows={[attempt]} />
        </div>
      </div>
    ),
  })

const boxes = (id: string, of: string) =>
  [...page.getByTestId(id).element().querySelectorAll(of)].map((one) => {
    const { left, width, height } = one.getBoundingClientRect()
    return { left, width, height }
  })

describe('a table that waits for its lines', () => {
  it('has the columns, the head and the lines it is going to have', async () => {
    await page.viewport(1200, 800)
    await both()
    await expect.element(page.getByText('192.0.2.1')).toBeVisible()
    expect(boxes('waits', 'th')).toEqual(boxes('rows', 'th'))
    const [waiting, here] = [boxes('waits', 'tbody tr'), boxes('rows', 'tbody tr')]
    expect(waiting.length).toBeGreaterThan(3)
    expect(waiting[0]).toEqual(here[0])
    // it is not read out as a table of nothing
    expect(page.getByTestId('waits').getByRole('table').elements()).toHaveLength(0)
  })

  it('has the lines a phone has instead', async () => {
    await page.viewport(390, 800)
    await both()
    await expect.element(page.getByText('邮箱密码')).toBeVisible()
    expect(page.getByTestId('waits').element().querySelector('table')).toBeNull()
    const line = page.getByTestId('waits').element().querySelector('[data-slot="hand-waits"] > div')
    const row = page.getByText('邮箱密码').element().closest('button, div:has(> span)')
    expect(line!.getBoundingClientRect().height).toBe(row!.getBoundingClientRect().height)
  })
})
