import { Effect } from 'effect'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { DeadlineChoice } from '../src/client/deadline/DeadlineChoice.tsx'
import { deadlineSet, useDeadline, withinSent } from '../src/client/deadline/use-deadline.ts'
import { SupplementDialog, type WordedSupplement } from '../src/client/review/SupplementDialog.tsx'
import type { ResponseRule, ResponseWithin } from '../src/review/terms.ts'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// Choosing until when somebody has to answer: every whole day the round
// allows, the end of reviewing in place of the days it cuts off, and what
// goes out with the act that asks.

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

const rule = (over: Partial<ResponseRule> = {}): ResponseRule => ({
  terms: { min: 1, max: 7, preset: 3 },
  until: null,
  over: false,
  ...over,
})

function Harness({
  asked,
  initial,
  told,
}: {
  asked: ResponseRule | null
  initial?: ResponseWithin
  told: (sent: { within?: ResponseWithin }, ready: boolean) => void
}) {
  const deadline = useDeadline(asked, initial)
  told(withinSent(deadline), deadlineSet(deadline))
  return deadline === null ? (
    <p>no deadlines</p>
  ) : (
    <div style={{ width: 460, padding: 20 }}>
      <DeadlineChoice deadline={deadline} overdue="then refused" noTime="no time left" />
    </div>
  )
}

const mount = async (asked: ResponseRule | null, initial?: ResponseWithin) => {
  const told = vi.fn()
  await renderScreen({
    client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
    children: <Harness asked={asked} told={told} {...(initial === undefined ? {} : { initial })} />,
  })
  return { last: () => told.mock.calls.at(-1) as [{ within?: ResponseWithin }, boolean] }
}

const words = (name: string) => page.getByRole('radio', { name, exact: true })
const seat = () => document.querySelector('[data-testid="deadline"]')

beforeEach(() => page.viewport(1000, 800))

describe('the choice of a deadline', () => {
  it('lists every day while they fit, starts on the usual one, and says the instant', async () => {
    const { last } = await mount(rule())
    expect(page.getByRole('radio').elements()).toHaveLength(7)
    await expect.element(words('3 天')).toBeChecked()
    expect(last()).toEqual([{ within: { kind: 'days', days: 3 } }, true])
    await words('5 天').click()
    expect(last()[0]).toEqual({ within: { kind: 'days', days: 5 } })
    // five days from now, on the reader's own clock
    const due = new Date(Date.now() + 5 * DAY)
    await expect
      .element(page.getByText(new RegExp(`${due.getMonth() + 1}月${due.getDate()}日 .* 截止$`)))
      .toBeVisible()
    await expect.element(page.getByText('then refused')).toBeVisible()
  })

  it('offers the end of reviewing in place of the days it cuts off', async () => {
    const until = Date.now() + 2 * DAY + 5 * HOUR
    const { last } = await mount(rule({ until }))
    expect(page.getByRole('radio').elements()).toHaveLength(3)
    // the usual three days are past it: the longest there is, instead
    await expect.element(words('2 天')).toBeChecked()
    await words('至审核阶段结束').click()
    expect(last()).toEqual([{ within: { kind: 'review-end' } }, true])
    // the mark stands at the very end of the way there
    const pieces = [...document.querySelectorAll('[data-slot="strip"] > span')]
    expect(pieces.at(-1)?.getAttribute('data-tone')).toBe('due')
    await expect.element(page.getByText(/^审核阶段 .* 结束$/)).toBeVisible()
  })

  it('counts up and down where there are more days than stand side by side', async () => {
    const until = Date.now() + 12 * DAY
    const { last } = await mount(rule({ terms: { min: 2, max: 20, preset: 5 }, until }))
    expect(page.getByRole('radio').elements()).toHaveLength(0)
    const days = page.getByRole('spinbutton', { name: '天数' })
    await expect.element(days).toHaveValue('5')
    await page.getByRole('button', { name: '增加一天' }).click()
    expect(last()[0]).toEqual({ within: { kind: 'days', days: 6 } })
    await days.fill('11')
    expect(last()[0]).toEqual({ within: { kind: 'days', days: 11 } })
    // past the end of reviewing there is nothing to count to
    await days.fill('15')
    expect(last()[0]).toEqual({ within: { kind: 'days', days: 11 } })
    const toEnd = page.getByRole('button', { name: '至审核阶段结束' })
    await toEnd.click()
    await expect.element(toEnd).toHaveAttribute('aria-pressed', 'true')
    expect(last()[0]).toEqual({ within: { kind: 'review-end' } })
  })

  it('goes back to what was chosen, and to the usual one where that is not on offer any more', async () => {
    await mount(rule(), { kind: 'days', days: 6 })
    expect(seat()?.getAttribute('data-within')).toBe('6')
  })

  it('takes another where the one chosen before is not on offer any more', async () => {
    await mount(rule({ until: Date.now() + 4 * DAY + HOUR }), { kind: 'days', days: 6 })
    expect(seat()?.getAttribute('data-within')).toBe('3')
  })

  it('says why nobody can be asked once too little is left, and lets nothing out', async () => {
    const { last } = await mount(rule({ until: Date.now() + HOUR }))
    await expect.element(page.getByText('no time left')).toBeVisible()
    expect(last()).toEqual([{}, false])
  })

  it('asks nothing in a round that sets no deadlines, and sends nothing', async () => {
    const { last } = await mount(null)
    await expect.element(page.getByText('no deadlines')).toBeVisible()
    expect(last()).toEqual([{}, true])
  })
})

describe('asking for more material', () => {
  const open = async (asked: ResponseRule | null, revisits = false) => {
    const sent = vi.fn((_worded: WordedSupplement) => {})
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
      children: (
        <SupplementDialog
          open
          instanceId="33333333-3333-4333-8333-333333333333"
          stage={{ route: 'normal', stageId: 'class' }}
          rule={asked}
          revisits={revisits}
          onClose={() => {}}
          onConfirm={(worded) => sent(worded)}
        />
      ),
    })
    await page.getByRole('textbox', { name: '补充要求及原因' }).fill('证书照片反光，无法辨识')
    await page.getByRole('textbox', { name: '补充项名称' }).fill('获奖证书')
    return sent
  }
  const send = () => page.getByRole('button', { name: /^发送请求/ })

  it('sends how long there is to answer with the ask', async () => {
    const sent = await open(rule())
    await expect.element(page.getByText('逾期未补充的，按未通过处理。')).toBeVisible()
    await words('2 天').click()
    await send().click()
    expect(sent).toHaveBeenCalledWith({
      instructions: '证书照片反光，无法辨识',
      requirements: [{ label: '获奖证书', kind: 'file', required: true }],
      within: { kind: 'days', days: 2 },
    })
  })

  it('says that a decision being reconsidered stands if nothing comes back', async () => {
    await open(rule(), true)
    await expect.element(page.getByText('逾期未补充的，维持原结论。')).toBeVisible()
  })

  it('cannot be sent once too little of the reviewing is left', async () => {
    await open(rule({ until: Date.now() + HOUR }))
    await expect
      .element(page.getByText('审核阶段剩余时间不足 1 天，不能要求补充材料。'))
      .toBeVisible()
    await expect.element(send()).toBeDisabled()
  })

  it('goes out without one where the round sets none', async () => {
    const sent = await open(null)
    expect(seat()).toBeNull()
    await send().click()
    expect(Object.keys(sent.mock.calls[0]![0])).toEqual(['instructions', 'requirements'])
  })
})
