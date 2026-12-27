import { describe, expect, it, vi } from 'vitest'
import { page as browser, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { LinkIntent } from '@qualy/web-runtime'
import { ComingPage } from '@qualy/web-runtime/coming-page'

// A page on its way into frames that stand, and a link to the page that is
// open already.

describe('a page on its way', () => {
  it('has its outline there until it lands, and then takes its place at once', async () => {
    let land: (page: string) => void = () => undefined
    const page = new Promise<string>((resolve) => {
      land = resolve
    })
    const drawn = await render(<ComingPage outline="its outline" page={page} />)
    expect(drawn.container.textContent).toBe('its outline')
    const landed = performance.now()
    land('the page')
    await vi.waitFor(() => expect(drawn.container.textContent).toBe('the page'), { interval: 10 })
    // react keeps what a boundary waited for back for 300 ms; this does not
    expect(performance.now() - landed).toBeLessThan(200)
    // gone back to, it is there from the first frame
    await drawn.unmount()
    const again = await render(<ComingPage outline="its outline" page={page} />)
    expect(again.container.textContent).toBe('the page')
  })
})

describe('a link to where the reader is', () => {
  it('leads nowhere, and is still heard by whoever closes on it', async () => {
    const here = `${window.location.pathname}${window.location.search}`
    const heard: string[] = []
    const router = createMemoryRouter([
      {
        path: '*',
        element: (
          <>
            <LinkIntent />
            <a href={here} onClick={() => heard.push('here')}>
              Here
            </a>
            <a href={`${window.location.pathname}?somewhere=else`}>There</a>
          </>
        ),
      },
    ])
    await render(<RouterProvider router={router} />)
    const followed: boolean[] = []
    // the last to hear it, and nothing here leaves the page the test runs in
    const last = (event: MouseEvent) => {
      followed.push(!event.defaultPrevented)
      event.preventDefault()
    }
    window.addEventListener('click', last)
    try {
      await userEvent.click(browser.getByRole('link', { name: 'Here' }))
      await userEvent.click(browser.getByRole('link', { name: 'There' }))
    } finally {
      window.removeEventListener('click', last)
    }
    expect(heard).toEqual(['here'])
    expect(followed).toEqual([false, true])
  })
})
