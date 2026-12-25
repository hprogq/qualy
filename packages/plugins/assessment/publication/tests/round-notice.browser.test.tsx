import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import type { OwnPublication } from '../src/client/api.ts'
import RoundNotice from '../src/client/RoundNotice.tsx'
import WaitingNotice from '../src/client/WaitingNotice.tsx'
import {
  addressNow,
  BATCH_ID,
  FIRST,
  owned,
  pageOf,
  renderPage,
  SECOND,
  SHOWING,
  stages,
  summary,
} from './support/screen.tsx'

// What is said over the desk of a round about its publications: to the
// people in it, and to whoever has one waiting for them.

const context = (over: { personal?: boolean; manage?: boolean }) => ({
  batchId: BATCH_ID,
  personal: false,
  manage: false,
  ...over,
})
const toPeople = (publications: readonly OwnPublication[]) =>
  renderPage(
    <RoundNotice context={context({ personal: true })} />,
    `/assessment/batches/${BATCH_ID}`,
    {
      listMyPublications: () => Effect.succeed({ timezone: 'Asia/Shanghai', publications }),
    },
  )
const toPublisher = (items: readonly unknown[]) =>
  renderPage(
    <WaitingNotice context={context({ manage: true })} />,
    `/assessment/batches/${BATCH_ID}`,
    {
      listPublications: () =>
        Effect.succeed({
          ...pageOf(items),
          from: null,
          timezone: 'Asia/Shanghai',
          stages,
          canMake: true,
        }),
    },
  )

describe('what a round’s overview says of its publications', () => {
  it('has its people look at the one on show, until they have', async () => {
    await toPeople([owned({ closesAt: '2099-01-01T00:00:00.000Z' })])
    const notice = page.getByTestId('publication-notice')
    await expect.element(notice).toHaveAttribute('data-kind', 'publication')
    await expect.element(notice).toMatchTextContent('第一次公示')
    // it is there for them for a while, and the list they stand in says how long
    await expect.element(notice).toMatchTextContent('2099年1月1日 08:00')
    await notice.getByRole('button', { name: '查看公示' }).click()
    await expect.poll(() => addressNow()).toContain('/published')
  })

  it('has nothing for them to do about one they have looked at, are not in, or cannot read', async () => {
    await toPeople([
      owned({ seenAt: '2026-03-11T02:00:00.000Z' }),
      owned({ id: SECOND, total: null }),
      owned({ id: SHOWING, state: 'scheduled', opensAt: '2099-01-01T00:00:00.000Z', total: null }),
      owned({ id: BATCH_ID, state: 'ended', closesAt: '2026-03-12T00:00:00.000Z' }),
    ])
    await expect.poll(() => page.getByTestId('publication-notice').elements().length).toBe(0)
  })

  it('tells whoever publishes that a time has come and one still waits for them', async () => {
    await toPublisher([
      summary({
        timing: { kind: 'stage', stageId: SHOWING },
        stage: { ...stages[2]!, startsAt: '2026-03-11T00:00:00.000Z' },
        opensAt: '2026-03-11T00:00:00.000Z',
      }),
    ])
    const notice = page.getByTestId('publication-notice')
    await expect.element(notice).toHaveAttribute('data-kind', 'publication-unconfirmed')
    await expect.element(notice).toMatchTextContent('结果公示')
    await notice.getByRole('button', { name: '前往确认' }).click()
    await expect.poll(() => addressNow()).toContain(`publication=${FIRST}`)
  })

  it('and nothing while a draft has no time that has passed', async () => {
    await toPublisher([summary(), summary({ opensAt: '2099-01-01T00:00:00.000Z' })])
    await expect.poll(() => page.getByTestId('publication-notice').elements().length).toBe(0)
  })
})
