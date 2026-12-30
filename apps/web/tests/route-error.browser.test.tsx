import type React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router'
import { UiProvider } from '@qualy/ui/provider'
import { RenderNetworkError, RenderResponseError } from '@qualy/web-runtime/render-network-error'
import { DocumentError, PageError, type RouteErrorProps } from '../src/rsc/route-error.tsx'
import '../src/app.css'

const mount = (router: ReturnType<typeof createMemoryRouter>) => {
  document.documentElement.dataset['locale'] = 'zh-CN'
  return render(
    <UiProvider scheme="light">
      <RouterProvider router={router} />
    </UiProvider>,
  )
}

describe('the RSC route error screen', () => {
  // A press leaves the pointer where it was, and the next test's retry
  // button can draw right under it and report its hover colour; the colours
  // asserted here are the resting ones.
  beforeEach(async () => {
    await userEvent.hover(document.documentElement, { position: { x: 1, y: 1 } })
  })

  it('holds an instant failed retry, ignores another press, and shows the server reference', async () => {
    const requestId = '2493330c-c85b-488c-a533-a95008204f42'
    let attempts = 0
    const router = createMemoryRouter([
      {
        path: '/',
        ErrorBoundary: DocumentError,
        loader: () => {
          ++attempts
          throw new RenderResponseError(503, requestId)
        },
      },
    ])
    try {
      await mount(router)
      await expect.element(page.getByText(requestId, { exact: true })).toBeVisible()
      // one press on the number selects the whole of it, ready to copy
      await page.getByText(requestId, { exact: true }).click()
      expect(window.getSelection()?.toString()).toBe(requestId)
      const button = page.getByRole('button', { name: '重试' })
      const element = button.element() as HTMLButtonElement
      element.click()
      element.click()
      await expect.element(button).toHaveAttribute('aria-busy', 'true')
      await expect.element(button).toHaveAttribute('data-retry-shake', '1')
      expect(attempts).toBe(2)
    } finally {
      router.dispose()
    }
  })
  // A failure in the server's render reaches the page carrying the request's
  // id as its digest. That id is the problem number from the first frame:
  // the html shows it before the page hydrates, and nothing replaces it with
  // a number made up in the browser afterwards.
  it('names the server render failure by its request id from the first frame', async () => {
    const requestId = '7f0c2a51-3b9e-4c8d-9a61-2f4e8b0d1c37'
    const router = createMemoryRouter([
      {
        path: '/',
        ErrorBoundary: DocumentError,
        loader: () => {
          throw Object.assign(new Error('render failed'), { digest: requestId })
        },
      },
    ])
    try {
      await mount(router)
      const reference = page.getByText(requestId, { exact: true })
      await expect.element(reference).toBeVisible()
      // and it stays the server's: no browser-made number takes its place
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(document.body.textContent).not.toMatch(/W-[a-f0-9]{24}/)
    } finally {
      router.dispose()
    }
  })
  it('leaves the error screen even when retry succeeds before a loading frame can paint', async () => {
    let attempts = 0
    const router = createMemoryRouter([
      {
        path: '/',
        ErrorBoundary: DocumentError,
        loader: () => {
          if (++attempts === 1) throw new RenderNetworkError(new Error('offline'))
          return null
        },
        Component: () => <main data-testid="instant">ready</main>,
      },
    ])
    try {
      await mount(router)
      await page.getByRole('button', { name: '重试' }).click()
      await expect.element(page.getByTestId('instant')).toBeVisible()
      expect(attempts).toBe(2)
      expect(router.state.location.pathname).toBe('/')
    } finally {
      router.dispose()
    }
  })
  it('works without the document runtime and retries the failed request with pending feedback', async () => {
    let tries = 0
    let finish!: () => void
    const arrived = new Promise<void>((resolve) => {
      finish = resolve
    })
    const router = createMemoryRouter([
      {
        path: '/',
        ErrorBoundary: () => <DocumentError homePath="/home" />,
        loader: async () => {
          // answered by something on the way that is no server of ours, and names no request
          if (++tries === 1) throw new RenderResponseError(502, undefined)
          await arrived
          return null
        },
        Component: () => <main data-testid="arrived">ready</main>,
      },
    ])
    try {
      await mount(router)
      await expect
        .poll(() =>
          document.querySelector('[data-slot="resource-state"]')?.getAttribute('data-state'),
        )
        .toBe('unavailable')
      expect(document.body.textContent).not.toContain('Unexpected Application Error')
      // The emergency surface must not need the application's style pipeline.
      const main = page.getByTestId('route-error').element()
      await expect.element(page.getByText(/^W-[a-f0-9]{24}$/)).toBeVisible()
      const css = main.querySelector('style')?.sheet
      const sheets = [...document.styleSheets].filter((sheet) => sheet !== css && !sheet.disabled)
      try {
        sheets.forEach((sheet) => (sheet.disabled = true))
        const button = page.getByRole('button', { name: '重试' }).element()
        const home = page.getByRole('link', { name: '返回首页' }).element()
        // the product's own button, restated: 36px, 8px corners, the primary
        // ground and the outline's hairline from the same tokens
        expect(getComputedStyle(button).height).toBe('36px')
        expect(getComputedStyle(button).borderRadius).toBe('8px')
        expect(getComputedStyle(button).backgroundColor).toBe('oklch(0.21 0.006 80)')
        expect(getComputedStyle(home).borderTopWidth).toBe('1px')
        expect(getComputedStyle(home).borderTopColor).toBe('oklch(0 0 0 / 0.1)')
        const mark = main.querySelector('[data-emergency-mark]')!.getBoundingClientRect()
        const body = main.querySelector('[data-slot="resource-state"]')!.getBoundingClientRect()
        const actions = main.querySelector('[data-emergency-actions]')!.getBoundingClientRect()
        const reference = main.querySelector('[data-problem-reference]')!.getBoundingClientRect()
        const frame = main.getBoundingClientRect()
        expect(Math.abs(mark.x + mark.width / 2 - (body.x + body.width / 2))).toBeLessThan(1)
        expect(Math.abs(body.x + body.width / 2 - (frame.x + frame.width / 2))).toBeLessThan(1)
        // the problem number at the foot of the screen, apart from the
        // message and the ways out, as the product's own state puts it
        const padding = parseFloat(getComputedStyle(main).paddingBottom)
        expect(reference.top).toBeGreaterThanOrEqual(actions.bottom + 24 - 1)
        expect(Math.abs(frame.bottom - padding - reference.bottom)).toBeLessThan(1)
        // the words a third of the way down the room left above the number
        const above = body.top - frame.top - padding
        const below = reference.top - 24 - body.bottom
        expect(Math.abs(below / above - 2)).toBeLessThan(0.2)
      } finally {
        sheets.forEach((sheet) => (sheet.disabled = false))
      }
      await page.getByRole('button', { name: '重试' }).click()
      await expect.poll(() => tries).toBe(2)
      await expect
        .element(page.getByRole('button', { name: '重试' }))
        .toHaveAttribute('aria-busy', 'true')
      finish()
      await expect.element(page.getByTestId('arrived')).toBeVisible()
    } finally {
      finish()
      router.dispose()
    }
  })

  // The page that stands when nothing of the product's could load - drawn
  // with a small sheet of its own - is the product's own error state, not a
  // cousin of it. Measured side by side, property by property: a change to
  // either that the other does not follow fails here.
  it('draws the fallback exactly as the product draws its own error state', async () => {
    const failing = (Boundary: React.ComponentType<RouteErrorProps>) =>
      createMemoryRouter([
        {
          path: '/',
          ErrorBoundary: () => <Boundary homePath="/home" />,
          loader: () => {
            throw new RenderResponseError(503, '2493330c-c85b-488c-a533-a95008204f42')
          },
        },
      ])
    const look = (root: Element) => {
      const of = (selector: string) => getComputedStyle(root.querySelector(selector)!)
      const heading = of('h1')
      const said = of('[data-slot="resource-state"] p')
      const retry = getComputedStyle(page.getByRole('button', { name: '重试' }).element())
      const home = getComputedStyle(page.getByRole('link', { name: '返回首页' }).element())
      const mark = root.querySelector('[data-slot="resource-state"] svg')!.getBoundingClientRect()
      const actions = page.getByRole('link', { name: '返回首页' }).element().getBoundingClientRect()
      const number = root.querySelector('[data-problem-reference]')!
      const reference = number.getBoundingClientRect()
      const numbered = getComputedStyle(number)
      const frame = root.getBoundingClientRect()
      return {
        heading: [heading.fontSize, heading.fontWeight, heading.lineHeight, heading.color],
        said: [said.fontSize, said.lineHeight, said.color],
        retry: [
          retry.height,
          retry.borderRadius,
          retry.backgroundColor,
          retry.color,
          retry.fontSize,
          retry.fontWeight,
        ],
        home: [
          home.height,
          home.borderRadius,
          home.borderTopWidth,
          home.borderTopColor,
          home.color,
        ],
        font: heading.fontFamily.replaceAll('"', '').replaceAll("'", ''),
        mark: [Math.round(mark.width), Math.round(mark.height)],
        // the problem number at the foot, well clear of the ways out, in both
        reference: [numbered.fontSize, numbered.color],
        referenceClear: reference.top >= actions.bottom + 24 - 1,
        referenceAtFoot: Math.round(frame.bottom - reference.bottom),
      }
    }
    const product = failing(PageError)
    let theirs: ReturnType<typeof look>
    try {
      const drawn = await mount(product)
      await expect.element(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expect.element(page.getByText('2493330c-c85b-488c-a533-a95008204f42')).toBeVisible()
      theirs = look(document.querySelector('[data-testid="route-error"]')!)
      await drawn.unmount()
    } finally {
      product.dispose()
    }
    const fallback = failing(DocumentError)
    try {
      await mount(fallback)
      const main = page.getByTestId('route-error').element()
      await expect.element(page.getByRole('heading', { level: 1 })).toBeVisible()
      // with nothing of the product's sheet: only what the page brings
      const own = main.querySelector('style')?.sheet
      const sheets = [...document.styleSheets].filter((sheet) => sheet !== own && !sheet.disabled)
      try {
        sheets.forEach((sheet) => (sheet.disabled = true))
        expect(look(main)).toEqual(theirs)
      } finally {
        sheets.forEach((sheet) => (sheet.disabled = false))
      }
    } finally {
      fallback.dispose()
    }
  })

  it('keeps the shell on a page failure and never describes an ordinary TypeError as offline', async () => {
    const report = vi.spyOn(console, 'error').mockImplementation(() => {})
    const router = createMemoryRouter(
      [
        {
          Component: () => (
            <>
              <header data-testid="shell">Qualy</header>
              <Outlet />
            </>
          ),
          children: [
            {
              path: '/broken',
              loader: () => {
                throw new TypeError('private server implementation')
              },
              ErrorBoundary: () => <PageError homePath="/" />,
            },
            { path: '/', Component: () => <p data-testid="home">home</p> },
          ],
        },
      ],
      { initialEntries: ['/broken'] },
    )
    try {
      await mount(router)
      await expect
        .poll(() =>
          document.querySelector('[data-slot="resource-state"]')?.getAttribute('data-state'),
        )
        .toBe('failed')
      const shell = page.getByTestId('shell').element()
      expect(document.body.textContent).not.toContain('private server implementation')
      await page.getByRole('link', { name: '返回首页' }).click()
      await expect.element(page.getByTestId('home')).toBeVisible()
      expect(page.getByTestId('shell').element()).toBe(shell)
    } finally {
      router.dispose()
      report.mockRestore()
    }
  })

  // What to do about a lost connection is said; there is nobody to quote a number to.
  it('tells of a lost connection without a number, and without what the network said', async () => {
    const router = createMemoryRouter([
      {
        path: '/',
        ErrorBoundary: DocumentError,
        loader: () => {
          throw new RenderNetworkError(new TypeError('private network detail'))
        },
      },
    ])
    try {
      await mount(router)
      await expect
        .poll(() =>
          document.querySelector('[data-slot="resource-state"]')?.getAttribute('data-state'),
        )
        .toBe('offline')
      expect(document.querySelector('[data-problem-reference]')).toBeNull()
      expect(document.body.textContent).not.toContain('private network detail')
    } finally {
      router.dispose()
    }
  })

  it('offers the way home from anywhere but home', async () => {
    const router = createMemoryRouter(
      [
        {
          path: '*',
          ErrorBoundary: () => <PageError homePath="/home" />,
          loader: () => {
            throw new RenderResponseError(503, undefined)
          },
        },
      ],
      { initialEntries: ['/home'] },
    )
    try {
      await mount(router)
      await expect.element(page.getByRole('button', { name: '重试' })).toBeVisible()
      expect(page.getByRole('link').elements()).toHaveLength(0)
      await router.navigate('/elsewhere')
      await expect
        .element(page.getByRole('link', { name: '返回首页' }))
        .toHaveAttribute('href', '/home')
    } finally {
      router.dispose()
    }
  })

  it('offers a way home instead of a retry for a missing route', async () => {
    const router = createMemoryRouter([
      {
        path: '/',
        ErrorBoundary: DocumentError,
        loader: () => {
          throw new Response('private response body', { status: 404 })
        },
      },
    ])
    try {
      await mount(router)
      await expect
        .poll(() =>
          document.querySelector('[data-slot="resource-state"]')?.getAttribute('data-state'),
        )
        .toBe('missing')
      expect(page.getByRole('button', { name: '重试' }).elements()).toHaveLength(0)
      expect(document.body.textContent).not.toContain('private response body')
    } finally {
      router.dispose()
    }
  })
})
