import { useContext } from 'react'
import { expect, it } from 'vitest'
import { render } from 'vitest-browser-react'
import {
  createMemoryRouter,
  Link,
  Outlet,
  RouterProvider,
  UNSAFE_RouteContext,
  useNavigation,
  useParams,
  useSearchParams,
} from 'react-router'
import { PageBox } from '@qualy/web-runtime/page-box'

// Where a page is among the routes, as it is told (routing/steady-route.tsx).

it('is the same place while a move is on its way, and another once it has arrived', async () => {
  // everything of the router's a page reads its place from
  const places = new Set<unknown>()
  const Page = () => {
    const { id } = useParams()
    const [search] = useSearchParams()
    places.add(useContext(UNSAFE_RouteContext))
    return (
      <>
        <h1>{`${id} ${search.get('tab') ?? ''}`.trim()}</h1>
        <Link to="/slow">away</Link>
      </>
    )
  }
  let moving = 0
  const Frame = () => {
    if (useNavigation().state !== 'idle') moving += 1
    return <Outlet />
  }
  let arrive = () => {}
  const page = (
    <PageBox>
      <Page />
    </PageBox>
  )
  const router = createMemoryRouter(
    [
      {
        element: <Frame />,
        children: [
          { path: '/things/:id', element: page },
          {
            path: '/slow',
            element: <h1>slow</h1>,
            loader: () => new Promise<null>((resolve) => (arrive = () => resolve(null))),
          },
        ],
      },
    ],
    { initialEntries: ['/things/1'] },
  )
  const screen = await render(<RouterProvider router={router} />)
  const title = screen.getByRole('heading')
  await expect.element(title).toHaveTextContent('1')
  expect(places.size).toBe(1)
  void router.navigate('/slow')
  await expect.poll(() => moving).toBeGreaterThan(0)
  // the router made its own anew for that, and the page is where it was
  expect(places.size).toBe(1)
  await router.navigate('/things/1?tab=files')
  await expect.element(title).toHaveTextContent('1 files')
  expect(places.size).toBe(1)
  await router.navigate('/things/2')
  await expect.element(title).toHaveTextContent('2')
  expect(places.size).toBe(2)
  // what is under it goes by where the page is now
  void router.navigate('/things/2/../3', { relative: 'path' })
  await expect.element(title).toHaveTextContent('3')
  await screen.getByRole('link', { name: 'away' }).click()
  arrive()
  await expect.element(title).toHaveTextContent('slow')
})
