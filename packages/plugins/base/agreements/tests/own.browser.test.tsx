import { beforeEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import OwnPage from '../src/client/OwnPage.tsx'
import type { OwnAgreement } from '../src/client/api.ts'
import { askedOf, server } from './support/asked.tsx'
import { renderScreen } from './support/screen.tsx'

// Everything somebody said yes or no to, under their own account, and saying
// otherwise there.

const open = async (all: readonly OwnAgreement[]) => {
  const said = server(all)
  await renderScreen({
    client: said.client,
    route: '/',
    routes: [{ path: '/', element: <OwnPage /> }],
  })
  return said
}
const agreed = askedOf({
  answer: 'agreed',
  answeredAt: '2026-01-02T02:24:00.000Z',
  holds: true,
  due: false,
})
const declined = { ...agreed, answer: 'declined', holds: false } as const
const turned = () => page.getByRole('switch', { name: '读取资料' })

beforeEach(() => page.viewport(1280, 800))

describe('one’s own agreements', () => {
  it('says what ends before one is turned off', async () => {
    const { sent } = await open([agreed])
    await expect.element(turned()).toBeChecked()
    await turned().click()
    const asked = page.getByRole('alertdialog')
    await expect.element(asked.getByText('关闭后不再读取。')).toBeVisible()
    await asked.getByRole('button', { name: '取消' }).click()
    expect(sent).toEqual([])
    await expect.element(turned()).toBeChecked()

    await turned().click()
    await asked.getByRole('button', { name: '关闭', exact: true }).click()
    await expect.element(turned()).not.toBeChecked()
    expect(sent).toEqual([['things.read', { answer: 'declined' }]])
  })

  it('shows once more what one is before it is turned on', async () => {
    const { sent } = await open([declined])
    await turned().click()
    const asked = page.getByRole('dialog')
    await expect.element(asked.getByText('三年')).toBeVisible()
    expect(sent).toEqual([])
    await asked.getByRole('button', { name: '同意' }).click()
    await expect.element(asked).not.toBeInTheDocument()
    await expect.element(turned()).toBeChecked()
    expect(sent).toEqual([['things.read', { answer: 'agreed', digest: 'now' }]])
  })

  it('counts one that does not go on without another answer as not chosen', async () => {
    await open([{ ...agreed, holds: false, due: true }])
    await expect.element(turned()).not.toBeChecked()
    await expect.element(page.getByRole('button', { name: '该协议有更新，点击阅读' })).toBeVisible()
  })

  it('goes on with what was agreed to, and has the rest to be read and agreed to', async () => {
    const { sent } = await open([{ ...agreed, answer: 'kept' }])
    await expect.element(turned()).toBeChecked()
    const asked = page.getByRole('dialog')
    await page.getByRole('button', { name: '该协议有更新，点击阅读' }).click()
    await asked.getByRole('button', { name: '同意' }).click()
    await expect.element(asked).not.toBeInTheDocument()
    expect(sent).toEqual([['things.read', { answer: 'agreed', digest: 'now' }]])
    // and then there is nothing left of it to agree to
    await page.getByRole('button', { name: '查看协议' }).click()
    await expect.element(asked.getByText('三年')).toBeVisible()
    expect(asked.getByRole('button', { name: '同意' }).elements()).toHaveLength(0)
  })

  it('can still be turned off where it applies no more', async () => {
    const { sent } = await open([{ ...agreed, told: null }])
    await expect.element(turned()).toBeChecked()
    expect(page.getByRole('button', { name: '查看协议' }).elements()).toHaveLength(0)
    await turned().click()
    await page.getByRole('alertdialog').getByRole('button', { name: '关闭', exact: true }).click()
    await expect.element(turned()).not.toBeChecked()
    await expect.element(turned()).toBeDisabled()
    expect(sent).toHaveLength(1)
  })

  it('is nothing to choose for whoever is asked nothing', async () => {
    await open([])
    await expect.element(page.getByText('暂无需要您同意的协议')).toBeVisible()
  })

  it('opens from below in the hand', async () => {
    await page.viewport(390, 760)
    await open([declined])
    await turned().click()
    const risen = page.getByRole('dialog')
    await expect.element(risen.getByText('三年')).toBeVisible()
    await risen.getByRole('button', { name: '同意' }).click()
    await expect.element(turned()).toBeChecked()
    expect(document.documentElement.scrollWidth).toBe(390)
  })
})
