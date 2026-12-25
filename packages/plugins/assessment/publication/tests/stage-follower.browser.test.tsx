import { Effect } from 'effect'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import type { StageFollowerContext } from '@qualy/plugin-assessment/surfaces'
import StageFollower from '../src/client/StageFollower.tsx'
import {
  addressNow,
  BATCH_ID,
  FILLING,
  FIRST,
  renderPage,
  SECOND,
  SHOWING,
} from './support/screen.tsx'

// A publication that is on show for as long as a stage lasts, wherever that
// stage is arranged: under it on the chart, beside its settings, and before
// the stage is moved or taken away.

const ITEMS = [
  { id: FIRST, name: '第一次公示', state: 'draft', stageId: SHOWING },
  { id: SECOND, name: '补充公示', state: 'scheduled', stageId: 'another' },
]
const follower = (
  shown: StageFollowerContext['shown'],
  over: Partial<StageFollowerContext> = {},
) => (
  <StageFollower
    context={{
      batchId: BATCH_ID,
      stageId: SHOWING,
      from: '2026-03-11T01:00:00.000Z',
      until: '2026-03-13T16:00:00.000Z',
      shown,
      ...over,
    }}
  />
)
const open = (children: ReactNode, items: readonly unknown[] = ITEMS) =>
  renderPage(children, `/assessment/batches/${BATCH_ID}`, {
    listFollowing: () => Effect.succeed({ items }),
  })

describe('what follows a stage', () => {
  it('stands under the stage by its name, and leads to where it is decided', async () => {
    await open(<div style={{ width: 240 }}>{follower({ kind: 'bar' })}</div>)
    const bar = page.getByRole('link', { name: '第一次公示' })
    await expect.element(bar).toBeVisible()
    // another stage's is not this one's
    expect(page.getByText('补充公示').query()).toBeNull()
    await bar.click()
    await expect.poll(addressNow).toContain(`publication=${FIRST}`)
  })

  it('keeps its name to itself where the stage is too short to hold a word', async () => {
    await open(<div style={{ width: 24 }}>{follower({ kind: 'bar' })}</div>)
    const bar = page.getByRole('link', { name: '第一次公示' })
    await expect.element(bar).toBeVisible()
    expect(page.getByText('第一次公示').element().getBoundingClientRect().width).toBe(0)
    expect(bar.element().scrollWidth).toBeLessThanOrEqual(24)
  })

  it('says beside the settings when it is on show, which is as long as the stage', async () => {
    await open(follower({ kind: 'card' }))
    const card = page.getByTestId('stage-publications')
    await expect.element(card).toMatchTextContent('第一次公示')
    await expect.element(card).toMatchTextContent('草稿')
    await expect.element(card).toMatchTextContent(/3月11日.*至.*3月13日.*24:00/)
    await expect.element(card).toMatchTextContent('随阶段时间调整')
  })

  it('says what the times become before the stage is moved', async () => {
    await open(
      follower({
        kind: 'moved',
        from: '2026-03-12T01:00:00.000Z',
        until: '2026-03-14T16:00:00.000Z',
      }),
    )
    await expect.element(page.getByText('「第一次公示」的公示期随之调整')).toBeVisible()
    await expect.element(page.getByText(/3月12日.*至.*3月14日.*24:00/)).toBeVisible()
  })

  it('says that it is left without times before the stage is taken away', async () => {
    await open(follower({ kind: 'gone' }))
    await expect.element(page.getByText('「第一次公示」跟随该阶段')).toBeVisible()
    await expect.element(page.getByText('删除后需要重新设定公示时间。')).toBeVisible()
  })

  it('says nothing of a stage that none follows', async () => {
    await open(<main>{follower({ kind: 'card' }, { stageId: FILLING })}</main>)
    await expect.element(page.getByRole('main')).toBeInTheDocument()
    expect(page.getByTestId('stage-publications').query()).toBeNull()
  })
})
