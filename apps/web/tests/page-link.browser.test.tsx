import { describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { Effect } from 'effect'
import { ObjectLink, PageLink, useOpenPage } from '@qualy/web-runtime'
import { emptyManifest, fakeClient, renderScreen } from './support/harness.tsx'

// A link that names a page by id, for a reader who may not be able to open
// that page: a link where the manifest has it, and otherwise what the caller
// said to draw instead - the words themselves by default, nothing at all
// when the caller said nothing.

const shown = () => ({
  ...emptyManifest(),
  layouts: [{ contract: 'app-shell/v1' }],
  pages: [
    { id: 'auth/users', path: '/organization/users', layout: 'app-shell/v1' },
    {
      id: 'probe/thing',
      path: '/things/:thingId',
      layout: 'app-shell/v1',
      object: { type: 'thing', param: 'thingId' },
    },
    { id: 'probe/new', path: '/things/new', layout: 'app-shell/v1' },
    // many of them on one page, which opens one when the address says which
    {
      id: 'probe/shelf',
      path: '/shelves/:shelfId/books',
      layout: 'app-shell/v1',
      object: { type: 'book', param: 'book', in: 'query' as const },
      within: { type: 'shelf', param: 'shelfId' },
    },
  ],
})

const mount = (children: React.ReactNode, route = '/') =>
  renderScreen({
    route,
    client: fakeClient({ app: { getManifest: () => Effect.succeed(shown()) } }),
    children: <div data-testid="links">{children}</div>,
  })

describe('a link to a page by its id', () => {
  it('leads to a page the reader can open', async () => {
    await mount(<PageLink page="auth/users">people</PageLink>)
    await expect
      .element(page.getByRole('link', { name: 'people' }))
      .toHaveAttribute('href', '/organization/users')
  })

  it('keeps its words, unlinked, for a page the reader cannot open', async () => {
    await mount(<PageLink page="rbac/roles">roles</PageLink>)
    await expect.element(page.getByTestId('links')).toHaveTextContent('roles')
    expect(page.getByRole('link').elements()).toHaveLength(0)
  })

  it('draws nothing at all there when told to', async () => {
    await mount(
      <>
        <PageLink page="rbac/roles" unavailable={null}>
          roles
        </PageLink>
        <PageLink page="rbac/roles" unavailable={<span>no roles</span>}>
          roles
        </PageLink>
      </>,
    )
    await expect.element(page.getByTestId('links')).toHaveTextContent('no roles')
    expect(page.getByTestId('links').element().textContent).toBe('no roles')
  })
})

describe('the thing a page is about', () => {
  function Opened() {
    const open = useOpenPage()
    const say = (place: { type: string; id: string } | undefined) =>
      place ? `${place.type} ${place.id}` : 'nothing'
    return (
      <>
        {say(open?.object)} within {say(open?.within)}
      </>
    )
  }

  it('is linked to by what it is, and only where it has a page', async () => {
    await mount(
      <>
        <ObjectLink object={{ type: 'thing', id: 'a b' }}>this one</ObjectLink>
        <ObjectLink object={{ type: 'other', id: '1' }}>that one</ObjectLink>
      </>,
    )
    await expect
      .element(page.getByRole('link', { name: 'this one' }))
      .toHaveAttribute('href', '/things/a%20b')
    await expect.element(page.getByTestId('links')).toHaveTextContent('this onethat one')
    expect(page.getByRole('link').elements()).toHaveLength(1)
  })

  // The address of one kept inside something says both. Where the reader is
  // is not a guess at it: that may be another shelf.
  it('is linked to only when what it is kept in is known too', async () => {
    await mount(
      <>
        <ObjectLink object={{ type: 'book', id: 'b 1', within: { type: 'shelf', id: '2' } }}>
          a book
        </ObjectLink>
        <ObjectLink object={{ type: 'book', id: 'b 1' }}>some book</ObjectLink>
        <ObjectLink object={{ type: 'book', id: 'b 1', within: { type: 'room', id: '2' } }}>
          a lost book
        </ObjectLink>
      </>,
      '/shelves/9/books',
    )
    await expect
      .element(page.getByRole('link', { name: 'a book' }))
      .toHaveAttribute('href', '/shelves/2/books?book=b+1')
    expect(page.getByRole('link').elements()).toHaveLength(1)
  })

  it.each([
    ['/things/7', 'thing 7 within nothing'],
    ['/things/new', 'nothing within nothing'],
    ['/organization/users', 'nothing within nothing'],
    ['/shelves/9/books', 'nothing within shelf 9'],
    ['/shelves/9/books?book=b%201&tab=x', 'book b 1 within shelf 9'],
  ])('is told by the address %s', async (route, said) => {
    await mount(<Opened />, route)
    await expect.element(page.getByTestId('links')).toHaveTextContent(said)
  })
})
