import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { createBrowserRouter, Link, Outlet, RouterProvider } from 'react-router'
import { type Manifest, LinkIntent } from '@qualy/web-runtime'
import { withEarlyPages } from '@qualy/web-runtime/early-pages'
import { placePages } from '../../../packages/web/runtime/src/routing/placed-pages.ts'

// What a press on a link means, from its first moment to the page it was for
// (@qualy/web-runtime, routing/link-intent.tsx).

const settle = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))
const manifest: Manifest = {
  viewer: 'authenticated',
  pages: ['here', 'there', 'slow'].map((id) => ({ id, path: `/${id}`, layout: 'app/v1' })),
  layouts: [{ contract: 'app/v1' }],
  slots: {},
  collections: {},
  context: {},
}

const release: (() => void)[] = []
const open = async () => {
  window.history.replaceState(null, '', '/here')
  const frame = (
    <>
      <LinkIntent />
      {['here', 'there', 'slow'].map((name) => (
        <Link key={name} to={`/${name}`}>
          to {name}
        </Link>
      ))}
      <Outlet />
    </>
  )
  const router = createBrowserRouter([
    {
      element: frame,
      children: [
        { path: '/here', element: <h1>here</h1> },
        { path: '/there', element: <h1>there</h1> },
        {
          path: '/slow',
          element: <h1>slow</h1>,
          loader: () => new Promise<null>((resolve) => release.push(() => resolve(null))),
        },
      ],
    },
  ])
  const screen = await render(<RouterProvider router={router} />)
  await expect.element(screen.getByRole('heading')).toHaveTextContent('here')
  return { router, link: (name: string) => screen.getByRole('link', { name: `to ${name}` }) }
}

let ran: string
beforeEach(() => {
  ran = window.location.href
})
afterEach(() => {
  for (const one of release.splice(0)) one()
  window.history.replaceState(null, '', ran)
})

describe('a press on a link', () => {
  it('is what decides where a reader ends up, the last of a few quick ones', async () => {
    const { router, link } = await open()
    await link('slow').click()
    await expect.poll(() => router.state.navigation.state).toBe('loading')
    // where they are still: they would rather stay, and are not taken away after all
    await link('here').click()
    await expect.poll(() => router.state.navigation.state).toBe('idle')
    for (const one of release.splice(0)) one()
    await settle(50)
    expect(router.state.location.pathname).toBe('/here')
  })

  it('leads nowhere from the page it is of, while no other is on its way', async () => {
    const { router, link } = await open()
    const before = router.state.location.key
    await link('here').click()
    await settle(30)
    expect(router.state.location.key).toBe(before)
  })

  it('asks for its page once, though a finger is followed by a pointer and a focus', async () => {
    const { link } = await open()
    placePages(manifest)
    const ahead = vi.fn(async (_request: Request) => new Response('drawn'))
    const pages = withEarlyPages({
      ahead,
      fetch: async () => new Response('asked for'),
      decode: (stream: ReadableStream<Uint8Array>) => new Response(stream).text(),
    })
    const there = link('there').element()
    const says = (type: string, Kind: typeof MouseEvent | typeof PointerEvent = MouseEvent) =>
      there.dispatchEvent(new Kind(type, { bubbles: true, button: 0 }))
    says('pointerdown', PointerEvent)
    expect(ahead).toHaveBeenCalledOnce()
    // the router takes it with the click, and then come the rest of what a tap says
    await pages.fetch(new Request(ahead.mock.calls[0]![0].url))
    says('mouseover')
    there.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    await settle(120)
    expect(ahead).toHaveBeenCalledOnce()
  })
})
