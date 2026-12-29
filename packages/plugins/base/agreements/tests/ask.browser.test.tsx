import { beforeEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import AskPage from '../src/client/AskPage.tsx'
import type { OwnAgreement } from '../src/client/api.ts'
import { askedOf, server } from './support/asked.tsx'
import { addressNow, renderScreen } from './support/screen.tsx'

// The page somebody goes through before any other: one thing after another,
// and then on to where they were going.

const open = async (
  asked: readonly OwnAgreement[],
  route = '/agreements?next=%2Fthings%3Ftab%3D2',
) => {
  const { client, sent } = server(asked)
  await renderScreen({
    client,
    route,
    routes: [
      { path: '/agreements', element: <AskPage /> },
      { path: '/things', element: <p data-testid="things">things</p> },
      { path: '/', element: <p data-testid="home">home</p> },
    ],
  })
  return sent
}
const key = (name: '同意' | '不同意') => page.getByRole('button', { name, exact: true })

beforeEach(() => page.viewport(1280, 800))

describe('being asked on the way in', () => {
  it('goes on to where somebody was going, whatever they say', async () => {
    const sent = await open([askedOf()])
    await expect
      .element(page.getByRole('heading', { level: 1 }))
      .toHaveTextContent('是否允许读取资料')
    await key('不同意').click()
    await expect.element(page.getByTestId('things')).toBeVisible()
    expect(addressNow()).toBe('/things?tab=2')
    expect(sent).toEqual([['things.read', { answer: 'declined' }]])
  })

  it('makes neither answer easier to give than the other', async () => {
    await open([askedOf()])
    await expect.element(key('同意')).toBeVisible()
    const [no, yes] = [key('不同意'), key('同意')].map((one) => one.element() as HTMLElement)
    const [a, b] = [no!, yes!].map((one) => one.getBoundingClientRect())
    expect([a!.width, a!.height]).toEqual([b!.width, b!.height])
    const looks = () =>
      [no!, yes!].map((one) => {
        const { backgroundColor, color, fontWeight, borderColor } = getComputedStyle(one)
        return [backgroundColor, color, fontWeight, borderColor].join(' ')
      })
    // the pointer of the case before may still be leaving one of them
    await expect.poll(() => new Set(looks()).size).toBe(1)
  })

  it('asks several one after another, and counts them', async () => {
    const other = askedOf({ code: 'things.kept', name: '保存资料' })
    const sent = await open([askedOf(), other], '/agreements')
    await expect.element(page.getByRole('img', { name: '第 1 项，共 2 项' })).toBeVisible()
    await key('同意').click()
    await expect.element(page.getByRole('img', { name: '第 2 项，共 2 项' })).toBeVisible()
    await key('同意').click()
    await expect.element(page.getByTestId('home')).toBeVisible()
    expect(sent).toEqual([
      ['things.read', { answer: 'agreed', digest: 'now' }],
      ['things.kept', { answer: 'agreed', digest: 'now' }],
    ])
  })

  it('says what is new to somebody who answered before', async () => {
    const asked = askedOf({ answer: 'agreed', answeredAt: '2026-01-02T02:24:00.000Z' })
    const facts = [
      {
        name: '发送的内容',
        lines: [
          { text: '姓名', fresh: false },
          { text: '以往的资料', fresh: true },
        ],
      },
    ]
    await open([{ ...asked, told: { ...asked.told!, facts } }])
    await expect
      .element(page.getByRole('heading', { level: 1 }))
      .toHaveTextContent('「读取资料」协议已更新')
    await expect.element(page.getByText('您此前已同意', { exact: false })).toBeVisible()
    const fresh = [...document.querySelectorAll('li[data-fresh]')].map((one) => one.textContent)
    expect(fresh).toEqual(['以往的资料新增'])
  })

  it('lets somebody go on with what they agreed to, and without what is new', async () => {
    const sent = await open([askedOf({ answer: 'agreed', holds: true })])
    // and says so before they choose
    await expect.element(page.getByText('您此前同意的内容继续有效', { exact: false })).toBeVisible()
    await key('不同意').click()
    await expect.element(page.getByTestId('things')).toBeVisible()
    expect(sent).toEqual([['things.read', { answer: 'kept', digest: 'now' }]])
  })

  it('leads on at once when there is nothing to answer', async () => {
    await open([askedOf({ answer: 'agreed', due: false })])
    await expect.element(page.getByTestId('things')).toBeVisible()
  })

  it('does not lead out of the product', async () => {
    await open([askedOf({ answer: 'agreed', due: false })], '/agreements?next=%2F%2Felsewhere.test')
    await expect.element(page.getByTestId('home')).toBeVisible()
  })

  it('has its keys in reach of a thumb, and nothing cut off', async () => {
    await page.viewport(390, 760)
    await open([askedOf()])
    await expect.element(key('同意')).toBeVisible()
    const at = key('同意').element().getBoundingClientRect()
    expect(at.bottom).toBeGreaterThan(760 - 80)
    expect(at.bottom).toBeLessThanOrEqual(760)
    expect(document.documentElement.scrollWidth).toBe(390)
  })
})
