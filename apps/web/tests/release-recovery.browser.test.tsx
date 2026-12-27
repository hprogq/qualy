import { lazy, Suspense, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { Dialog, DialogContent, DialogTitle } from '@qualy/ui/dialog'
import { UiProvider } from '@qualy/ui/provider'
import type { ReleaseProbe } from '@qualy/release-contract'
import { bootstrapMessages } from '@qualy/web-i18n/bootstrap'
import { PluginComponentBoundary } from '@qualy/web-runtime'
import { createReleaseCoordinator } from '@qualy/web-runtime/release'
import { ReleaseRecoveryGate } from '../src/release-ui.tsx'
import '../src/app.css'

// The gate as the reader meets it: a notice that lets the page go on, a
// screen that does not, in the words of the locale the root is marked
// with; and the reload is the reader's to ask for, never the page's.

const current = {
  schema: 1 as const,
  releaseId: 'A',
  mode: 'production' as const,
  clientProtocol: 1,
}
const probeFor = (releaseId: string): ReleaseProbe => ({ schema: 2, releaseId })

/** the z-index of the nearest positioned layer holding the element */
const layerOf = (element: Element): number => {
  for (let node: Element | null = element; node !== null; node = node.parentElement) {
    const style = getComputedStyle(node)
    if (style.position !== 'static' && style.zIndex !== 'auto') return Number(style.zIndex)
  }
  return 0
}

const setUp = (answer: ReleaseProbe) => {
  const reload = vi.fn()
  const coordinator = createReleaseCoordinator({
    current,
    fetch: async () => new Response(JSON.stringify(answer), { status: 200 }),
    window: new EventTarget(),
    document: Object.assign(new EventTarget(), { visibilityState: 'visible' }),
    channel: null,
    reload,
  })
  return { coordinator, reload }
}

afterEach(() => {
  delete document.documentElement.dataset['locale']
})

it('stops the page for code that something on it is drawn with, and not for the rest', async () => {
  document.documentElement.dataset['locale'] = 'zh-CN'
  const silenced = (['error', 'warn'] as const).map((kind) =>
    vi.spyOn(console, kind).mockImplementation(() => {}),
  )
  const heard = new EventTarget()
  const coordinator = createReleaseCoordinator({
    current,
    fetch: async () => new Response(JSON.stringify(probeFor('A')), { status: 200 }),
    window: heard,
    document: Object.assign(new EventTarget(), { visibilityState: 'visible' }),
    channel: null,
    reload: vi.fn(),
  })
  coordinator.start()
  /** code that does not come, as the build's own loader says it (vite's preload helper) */
  const missing = () => {
    const payload = new TypeError('Failed to fetch dynamically imported module')
    heard.dispatchEvent(Object.assign(new Event('vite:preloadError'), { payload }))
    return Promise.reject(payload)
  }
  const Window = lazy(missing)
  const Page = () => {
    const [open, setOpen] = useState(false)
    return (
      <main>
        <button onClick={() => setOpen(true)}>open it</button>
        <PluginComponentBoundary
          surface={{ kind: 'page', id: 'probe/page' }}
          fallback={() => <p>it failed</p>}
        >
          {open && (
            <Suspense fallback="on its way">
              <Window />
            </Suspense>
          )}
        </PluginComponentBoundary>
      </main>
    )
  }
  try {
    const screen = await render(
      <ReleaseRecoveryGate coordinator={coordinator} copy={bootstrapMessages}>
        <Page />
      </ReleaseRecoveryGate>,
    )
    // fetched ahead, by somebody who lets it go at that
    await missing().catch(() => {})
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(document.querySelector('[data-release-recovery]')).toBeNull()
    await screen.getByRole('button', { name: 'open it' }).click()
    await expect
      .poll(() =>
        document.querySelector('[data-release-recovery]')?.getAttribute('data-release-recovery'),
      )
      .toBe('asset-load-failed')
  } finally {
    coordinator.stop()
    for (const one of silenced) one.mockRestore()
  }
})

for (const locale of ['zh-CN', 'en-US'] as const) {
  const copy = bootstrapMessages[locale]

  describe(`in ${locale}`, () => {
    it('says a newer release is there, and lets the reader go on or reload', async () => {
      document.documentElement.dataset['locale'] = locale
      const { coordinator, reload } = setUp(probeFor('B'))
      await render(
        <ReleaseRecoveryGate coordinator={coordinator} copy={bootstrapMessages}>
          <main>the page</main>
        </ReleaseRecoveryGate>,
      )
      await expect.element(page.getByRole('main')).toBeVisible()
      await coordinator.check({ force: true })
      const notice = page.getByRole('status')
      await expect.element(notice).toBeVisible()
      expect(notice.element().getAttribute('data-release-update')).toBe('B')
      await expect.element(page.getByText(copy.updateAvailableTitle)).toBeVisible()
      // the page is still there, under the notice
      await expect.element(page.getByRole('main')).toBeVisible()
      // later: the notice goes, the page stays, nothing reloads
      await page.getByRole('button', { name: copy.later }).click()
      await expect.element(page.getByRole('status')).not.toBeInTheDocument()
      await expect.element(page.getByRole('main')).toBeVisible()
      expect(reload).not.toHaveBeenCalled()
      // the same release again is not news
      await coordinator.check({ force: true })
      expect(page.getByRole('status').elements()).toHaveLength(0)
    })

    it('reloads only when the reader asks', async () => {
      document.documentElement.dataset['locale'] = locale
      const { coordinator, reload } = setUp(probeFor('B'))
      await render(
        <ReleaseRecoveryGate coordinator={coordinator} copy={bootstrapMessages}>
          <main>the page</main>
        </ReleaseRecoveryGate>,
      )
      await coordinator.check({ force: true })
      await page.getByRole('button', { name: copy.reloadNow }).click()
      expect(reload).toHaveBeenCalledTimes(1)
    })

    it('takes the page over when a chunk is gone because the server moved on', async () => {
      document.documentElement.dataset['locale'] = locale
      const { coordinator, reload } = setUp(probeFor('B'))
      await render(
        <ReleaseRecoveryGate coordinator={coordinator} copy={bootstrapMessages}>
          <main>the page</main>
        </ReleaseRecoveryGate>,
      )
      coordinator.requireReload('release-skew', probeFor('B'))
      const screen = page.getByRole('alert')
      await expect.element(screen).toBeVisible()
      expect(screen.element().getAttribute('data-release-recovery')).toBe('release-skew')
      await expect.element(page.getByRole('heading', { name: copy.releaseSkewTitle })).toBeVisible()
      await expect.element(page.getByText(copy.releaseSkewHint)).toBeVisible()
      // out of reach, but still there: what the reader typed waits for them
      const kept = document.querySelector('main')
      expect(kept?.textContent).toBe('the page')
      expect(kept?.closest('[inert]')).not.toBeNull()
      expect(reload).not.toHaveBeenCalled()
      await page.getByRole('button', { name: copy.reloadPage }).click()
      expect(reload).toHaveBeenCalledTimes(1)
    })

    it('says a file failed to load, and does not claim an update', async () => {
      document.documentElement.dataset['locale'] = locale
      const { coordinator } = setUp(probeFor('A'))
      await render(
        <ReleaseRecoveryGate coordinator={coordinator} copy={bootstrapMessages}>
          <main>the page</main>
        </ReleaseRecoveryGate>,
      )
      coordinator.requireReload('asset-load-failed')
      const screen = page.getByRole('alert')
      await expect.element(screen).toBeVisible()
      expect(screen.element().getAttribute('data-release-recovery')).toBe('asset-load-failed')
      await expect.element(page.getByRole('heading', { name: copy.assetFailedTitle })).toBeVisible()
      expect(screen.element().textContent).not.toContain(copy.updateAvailableTitle)
    })

    it('says the server no longer speaks this page', async () => {
      document.documentElement.dataset['locale'] = locale
      const { coordinator } = setUp(probeFor('A'))
      await render(
        <ReleaseRecoveryGate coordinator={coordinator} copy={bootstrapMessages}>
          <main>the page</main>
        </ReleaseRecoveryGate>,
      )
      coordinator.notifyClientUnsupported('protocol')
      await expect
        .element(page.getByRole('heading', { name: copy.clientProtocolTitle }))
        .toBeVisible()
      await expect.element(page.getByText(copy.clientProtocolHint)).toBeVisible()
    })
  })
}

it('offers a reload for another tab language without changing this document or its copy', async () => {
  document.documentElement.dataset['locale'] = 'zh-CN'
  const { coordinator, reload } = setUp(probeFor('A'))
  await render(
    <ReleaseRecoveryGate coordinator={coordinator} copy={bootstrapMessages}>
      <main>the page</main>
    </ReleaseRecoveryGate>,
  )
  const other = new BroadcastChannel('qualy.locale')
  try {
    other.postMessage({ locale: 'en-US', source: 'tab-a' })
    await expect.element(page.getByRole('status')).toHaveAttribute('data-locale-changed', 'en-US')
    expect(document.documentElement.dataset['locale']).toBe('zh-CN')
    await expect.element(page.getByText(bootstrapMessages['zh-CN'].localeChangedHint)).toBeVisible()
    await page.getByRole('button', { name: bootstrapMessages['zh-CN'].later }).click()
    await expect.element(page.getByRole('status')).not.toBeInTheDocument()
    await expect.element(page.getByRole('main')).toBeVisible()
    expect(reload).not.toHaveBeenCalled()
  } finally {
    other.close()
  }
})

it('waits under a modal that holds the page, and answers once it closes', async () => {
  // A modal makes everything behind it inert, the notice included. Drawn
  // above the modal it looked live and answered nothing: a reader faced
  // with the sign-in lock and the update notice could press only one.
  document.documentElement.dataset['locale'] = 'zh-CN'
  const copy = bootstrapMessages['zh-CN']
  const { coordinator, reload } = setUp(probeFor('B'))
  function Locked() {
    const [open, setOpen] = useState(true)
    return (
      <Dialog open={open}>
        <DialogContent showCloseButton={false}>
          <DialogTitle>locked</DialogTitle>
          <button type="button" onClick={() => setOpen(false)}>
            unlock
          </button>
        </DialogContent>
      </Dialog>
    )
  }
  await render(
    <UiProvider scheme="light">
      <ReleaseRecoveryGate coordinator={coordinator} copy={bootstrapMessages}>
        <Locked />
      </ReleaseRecoveryGate>
    </UiProvider>,
  )
  await expect.element(page.getByRole('dialog')).toBeVisible()
  await coordinator.check({ force: true })
  await expect.poll(() => document.querySelector('[data-release-update="B"]')).not.toBeNull()
  const notice = document.querySelector<HTMLElement>('[data-release-update="B"]')!
  // hit testing skips an inert element, so the order is read off the
  // layers themselves: both stack in the root context
  expect(layerOf(notice)).toBeLessThan(layerOf(page.getByRole('dialog').element()))
  await page.getByRole('button', { name: 'unlock' }).click()
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
  await page.getByRole('button', { name: copy.reloadNow }).click()
  expect(reload).toHaveBeenCalledTimes(1)
})

it('keeps mandatory reload operable above an existing modal', async () => {
  document.documentElement.dataset['locale'] = 'zh-CN'
  const copy = bootstrapMessages['zh-CN']
  const { coordinator, reload } = setUp(probeFor('B'))
  await render(
    <UiProvider scheme="light">
      <ReleaseRecoveryGate coordinator={coordinator} copy={bootstrapMessages}>
        <main>preserved editor</main>
        <Dialog open>
          <DialogContent showCloseButton={false}>
            <DialogTitle>existing modal</DialogTitle>
            <input aria-label="unsaved" defaultValue="kept" />
          </DialogContent>
        </Dialog>
      </ReleaseRecoveryGate>
    </UiProvider>,
  )
  await expect.element(page.getByRole('dialog')).toBeVisible()
  coordinator.requireReload('release-skew', probeFor('B'))
  const button = page.getByRole('button', { name: copy.reloadPage })
  await expect.element(button).toBeVisible()
  expect(button.element().closest('[inert]')).toBeNull()
  expect(document.querySelector<HTMLInputElement>('[aria-label="unsaved"]')?.value).toBe('kept')
  await button.click()
  expect(reload).toHaveBeenCalledTimes(1)
})
