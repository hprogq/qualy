import { Effect } from 'effect'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { RECENT_INSTITUTION_COOKIE } from '@qualy/auth-contract/recent-institution'
import InstitutionsPage, { type RenderedInstitutions } from '../src/client/InstitutionsPage.tsx'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// Where an institution is chosen. Choosing one is going to its address, so
// what is asked here is where the page goes, and what it keeps for next time.

/** an address in this very document, so that going there does not end the test */
const at = (slug: string) => `${window.location.href.split('#')[0]!}#${slug}`

const LAW = { name: '法学院', address: at('law') }
const ARTS = { name: '艺术学院', address: at('arts') }

const show = (rendered?: RenderedInstitutions, listed = vi.fn()) =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      auth: { listInstitutions: listed },
    }),
    route: '/',
    children: <InstitutionsPage {...(rendered === undefined ? {} : { rendered })} />,
  })

const field = () => page.getByRole('combobox', { name: '机构' })
const go = () => page.getByRole('button', { name: '继续' })
const kept = () =>
  document.cookie
    .split('; ')
    .find((one) => one.startsWith(`${RECENT_INSTITUTION_COOKIE}=`))
    ?.slice(RECENT_INSTITUTION_COOKIE.length + 1)

beforeEach(() => {
  document.cookie = `${RECENT_INSTITUTION_COOKIE}=; path=/; max-age=0`
  window.location.hash = ''
})

describe('choosing an institution', () => {
  it('goes to the address of the one that was found by its name, and remembers it', async () => {
    await show({ institutions: [LAW, ARTS], recent: null })
    // nothing is chosen for anybody who has never been here
    await expect.element(field()).toHaveValue('')
    await expect.element(go()).toBeDisabled()
    await field().click()
    await userEvent.type(field(), '艺术')
    await expect.element(page.getByRole('option', { name: /法学院/ })).not.toBeInTheDocument()
    await page.getByRole('option', { name: /艺术学院/ }).click()
    await expect.element(field()).toHaveValue('艺术学院')
    await go().click()
    expect(window.location.hash).toBe('#arts')
    expect(decodeURIComponent(kept()!)).toBe(ARTS.address)
    // one press is enough, and the page says that it is on its way
    await expect.element(go()).toBeDisabled()
  })

  it('offers the one chosen before, and the only one there is', async () => {
    await show({ institutions: [LAW, ARTS], recent: ARTS.address })
    await expect.element(field()).toHaveValue('艺术学院')
    await expect.element(go()).toBeEnabled()
  })

  it('stands even for one, which is chosen already and not gone to by itself', async () => {
    await show({ institutions: [LAW], recent: null })
    await expect.element(field()).toHaveValue('法学院')
    await expect.element(go()).toBeEnabled()
    expect(window.location.hash).toBe('')
  })

  it('asks for the list itself where the server could not read it', async () => {
    const listed = vi.fn(() => Effect.succeed({ institutions: [LAW] }))
    await show({ institutions: undefined, recent: null }, listed)
    await expect.element(field()).toHaveValue('法学院')
    expect(listed).toHaveBeenCalled()
  })

  it('says what to do where there is none to choose', async () => {
    await show({ institutions: [], recent: null })
    await expect.element(page.getByTestId('institutions-none')).toBeInTheDocument()
    expect(field().elements()).toHaveLength(0)
  })
})
