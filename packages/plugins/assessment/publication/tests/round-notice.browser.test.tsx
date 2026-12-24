import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import RoundNotice from '../src/client/RoundNotice.tsx'
import WaitingNotice from '../src/client/WaitingNotice.tsx'
import {
  addressNow,
  BATCH_ID,
  FIRST,
  pageOf,
  renderPage,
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
const listed = (state: string, opensAt: string | null, closesAt: string | null = null) => ({
  id: FIRST,
  name: '第一次公示',
  state,
  opensAt,
  closesAt,
})

const toPeople = (publications: readonly unknown[]) =>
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
  it('leads its people to the one on show', async () => {
    await toPeople([listed('open', '2026-03-11T00:00:00.000Z', '2099-01-01T00:00:00.000Z')])
    await expect
      .element(page.getByTestId('publication-notice'))
      .toHaveAttribute('data-kind', 'open')
    await page.getByRole('button', { name: '查看公示' }).click()
    await expect.poll(() => addressNow()).toContain('/published')
  })

  it('tells them when one is coming, and nothing of what is over', async () => {
    await toPeople([
      listed('scheduled', '2099-01-01T00:00:00.000Z'),
      listed('ended', '2026-03-11T00:00:00.000Z', '2026-03-12T00:00:00.000Z'),
    ])
    const notice = page.getByTestId('publication-notice')
    await expect.element(notice).toHaveAttribute('data-kind', 'coming')
    expect(notice.getByRole('button').elements()).toHaveLength(0)
  })

  it('tells whoever publishes that a time has come and one still waits for them', async () => {
    await toPublisher([
      summary({
        timing: { kind: 'stage', stageId: SHOWING },
        stage: { ...stages[1]!, startsAt: '2026-03-11T00:00:00.000Z' },
        opensAt: '2026-03-11T00:00:00.000Z',
      }),
    ])
    const notice = page.getByTestId('publication-notice')
    await expect.element(notice).toHaveAttribute('data-kind', 'unconfirmed')
    await expect.element(notice).toMatchTextContent('结果公示')
    await notice.getByRole('button').click()
    await expect.poll(() => addressNow()).toContain(`publication=${FIRST}`)
  })

  it('and nothing while a draft has no time that has passed', async () => {
    await toPublisher([summary(), summary({ opensAt: '2099-01-01T00:00:00.000Z' })])
    await expect.poll(() => page.getByTestId('publication-notice').elements().length).toBe(0)
  })
})
