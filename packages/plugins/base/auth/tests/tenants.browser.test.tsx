import { Effect } from 'effect'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { RECENT_TENANT_COOKIE } from '@qualy/auth-contract/recent-tenant'
import TenantsPage, { type RenderedTenants } from '../src/client/TenantsPage.tsx'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// Where a tenant is chosen. Choosing one is going to its address, so what is
// asked here is where the page goes, and what it keeps for next time.

/** an address in this very document, so that going there does not end the test */
const at = (slug: string) => `${window.location.href.split('#')[0]!}#${slug}`

const LAW = { name: '法学院', address: at('law') }
const ARTS = { name: '艺术学院', address: at('arts') }
const MANY = Array.from({ length: 12 }, (_, n) => ({ name: `第 ${n} 学院`, address: at(`n${n}`) }))

const show = (rendered?: RenderedTenants, listed = vi.fn()) =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      auth: { listTenants: listed },
    }),
    route: '/',
    children: <TenantsPage {...(rendered === undefined ? {} : { rendered })} />,
  })

const offered = () => page.getByTestId('tenant')
const names = () =>
  offered()
    .elements()
    .map((one) => one.querySelector('span')!.textContent)
const kept = () =>
  document.cookie
    .split('; ')
    .find((one) => one.startsWith(`${RECENT_TENANT_COOKIE}=`))
    ?.slice(RECENT_TENANT_COOKIE.length + 1)

beforeEach(() => {
  document.cookie = `${RECENT_TENANT_COOKIE}=; path=/; max-age=0`
  window.location.hash = ''
})

describe('choosing a tenant', () => {
  it('goes to the address of the one that is pressed, and remembers it', async () => {
    await show({ tenants: [LAW, ARTS], recent: null })
    await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('选择机构')
    expect(names()).toEqual(['法学院', '艺术学院'])
    await page.getByRole('link', { name: /艺术学院/ }).click()
    expect(window.location.hash).toBe('#arts')
    expect(decodeURIComponent(kept()!)).toBe(ARTS.address)
    // one press is enough: another goes nowhere else
    await page.getByRole('link', { name: /法学院/ }).click({ force: true })
    expect(window.location.hash).toBe('#arts')
  })

  it('is a page of links, which lead there without its code', async () => {
    await show({ tenants: [LAW, ARTS], recent: null })
    await expect
      .element(page.getByRole('link', { name: /法学院/ }))
      .toHaveAttribute('href', LAW.address)
  })

  it('puts the one chosen before first, and says so', async () => {
    await show({ tenants: [LAW, ARTS], recent: ARTS.address })
    await expect.element(offered().first().getByText('上次选择')).toBeVisible()
    expect(names()).toEqual(['艺术学院', '法学院'])
  })

  it('stands even for one, and does not go there by itself', async () => {
    await show({ tenants: [LAW], recent: null })
    await expect.element(offered()).toBeVisible()
    expect(window.location.hash).toBe('')
  })

  it('finds one of many by its name', async () => {
    await show({ tenants: MANY, recent: null })
    const search = page.getByRole('searchbox')
    await userEvent.type(search, '11')
    await expect.poll(names).toEqual(['第 11 学院'])
    await userEvent.type(search, 'x')
    await expect.poll(names).toEqual([])
    await expect.element(page.getByText('没有匹配的机构')).toBeVisible()
    await page.getByRole('button', { name: '清除' }).click()
    await expect.element(search).toHaveValue('')
    await expect.element(search).toHaveFocus()
    expect(names()).toHaveLength(MANY.length)
  })

  it('leaves what is over the list where it is, however few are found', async () => {
    await show({ tenants: MANY, recent: null })
    const search = page.getByRole('searchbox')
    await expect.element(search).toBeVisible()
    const top = () => search.element().getBoundingClientRect().top
    const before = top()
    await userEvent.type(search, '11')
    await expect.poll(names).toEqual(['第 11 学院'])
    expect(top()).toBe(before)
    await userEvent.type(search, 'x')
    await expect.element(page.getByText('没有匹配的机构')).toBeVisible()
    expect(top()).toBe(before)
  })

  it('asks for no name where all of them are in sight', async () => {
    await show({ tenants: [LAW, ARTS], recent: null })
    await expect.element(offered().first()).toBeVisible()
    expect(page.getByRole('searchbox').elements()).toHaveLength(0)
  })

  it('asks for the list itself where the server could not read it', async () => {
    const listed = vi.fn(() => Effect.succeed({ tenants: [LAW] }))
    await show({ tenants: undefined, recent: null }, listed)
    await expect.element(offered().getByText('法学院')).toBeVisible()
    expect(listed).toHaveBeenCalled()
  })

  it('says that the list could not be read, and reads it again when asked', async () => {
    let broken = true
    const listed = vi.fn(() =>
      broken ? Effect.fail(apiError('TENANTS_UNREAD')) : Effect.succeed({ tenants: [LAW] }),
    )
    await show({ tenants: undefined, recent: null }, listed)
    const again = page.getByTestId('tenants-unread').getByRole('button')
    await expect.element(again).toBeVisible()
    broken = false
    await again.click()
    await expect.element(offered().getByText('法学院')).toBeVisible()
  })

  it('says what to do where there is none to choose', async () => {
    await show({ tenants: [], recent: null })
    await expect.element(page.getByTestId('tenants-none')).toBeInTheDocument()
    expect(offered().elements()).toHaveLength(0)
  })
})
