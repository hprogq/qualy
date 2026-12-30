import { StrictMode, type ReactNode } from 'react'
import {
  createMemoryRouter,
  RouterProvider,
  Outlet,
  useLoaderData,
  useLocation,
  useNavigate,
  useRouteError,
  useRouteLoaderData,
} from 'react-router'
import { render } from 'vitest-browser-react'
import { locators, type Locator } from 'vitest/browser'
import {
  DataRouterLeaveGuard,
  RouteMetadata,
  Failure,
  useLoadFailure,
  type Manifest,
  ThemeProvider,
  RuntimeProvider,
  emptyComponentRegistry,
  useTheme,
  type ComponentRegistry,
  type LiveChannelsOptions,
} from '@qualy/web-runtime'
import { UiProvider } from '@qualy/ui/provider'
import {
  bootLayoutPreferences,
  layoutPreferenceKey,
  layoutPreferenceSpec,
  layoutPreferenceVersion,
  type LayoutPreferences,
} from '@qualy/ui/layout-preference-spec'
import { bootColumnWidths } from '@qualy/ui/column-widths-boot'
import { Effect } from 'effect'
import type { ClientUnsupportedReason } from '@qualy/release-contract'
import { toast } from '@qualy/ui/toast'
import { refusingLiveServer, type FakeLiveServer } from './live.ts'

export {
  fakeLiveServer,
  refusingLiveServer,
  type FakeLiveServer,
  type FakeLiveSocket,
} from './live.ts'

declare module 'vitest/browser' {
  interface LocatorSelectors {
    /**
     * The pane a reading that failed, or found nothing, is said in. Its
     * words are spoken from a live region of their own, so the pane is found
     * by what it is rather than by a status role.
     */
    getByResourceState(): Locator
    /** what a `data-` attribute marks: a line by whom it is about, a mark by what it shows */
    getByData(name: string, value?: string): Locator
  }
}

locators.extend({
  getByResourceState() {
    return 'css=[data-slot="resource-state"]'
  },
  getByData(name, value) {
    return `css=[data-${name}${value === undefined ? '' : `="${value}"`}]`
  },
})

// What a screen needs to exist at all: a client, a manifest, a locale and a
// router, assembled the way the host assembles them.
//
// A package rather than the host's own test folder, and it imports NO plugin
// and no generated aggregate - that is the whole point. A test about one
// plugin's screen brings its own components and its own catalogs; a test
// about the product as a whole brings the real aggregate's. A harness that
// reached for `virtual:qualy/plugins` itself would make every single-plugin
// test a whole-composition test, and a third party could not use it at all.
//
// The stylesheet is the host's, passed in for the same reason: a screen
// asserted unstyled is a screen nobody sees - overlay positioning, icon
// sizing and responsive layout all behave differently without it - but which
// stylesheet that is belongs to whoever is rendering.

export interface FakeManifest {
  viewer: 'anonymous' | 'authenticated'
  /** who a signed-in manifest is for; a page recovers a lost session only for the same one */
  identity?: string
  layouts: { contract: string }[]
  pages: { id: string; path: string; layout: string }[]
  collections: Record<string, unknown[]>
  slots: Record<string, { id: string; order: number }[]>
  /** what the whole page reads, by the key of the plugin providing it (a tenant's terms) */
  context: Record<string, unknown>
}

// anonymous unless a test says otherwise: a session that stops working is
// only noticed under a signed-in manifest, and a screen test that answers
// AUTH_REQUIRED on purpose is not asking for that
export const emptyManifest = (): FakeManifest => ({
  viewer: 'anonymous',
  layouts: [],
  pages: [],
  collections: {},
  slots: {},
  context: {},
})

// A client is a tree of functions returning effects and the query utils bind
// them by enumerating keys, so the stub is a plain object rather than a proxy:
// a proxy answers every property, and the binding step then fails somewhere
// far from the cause.
//
// A stub value becomes a succeeding effect; a stub function is used as given,
// so a test that wants to fail returns `Effect.fail(...)` itself.
/** a stub tree the runtime hands every plugin, whatever api it asks for */
export function fakeClient(stubs: Record<string, Record<string, unknown>>): FakeClient {
  const namespaces: Record<string, Record<string, unknown>> = {}
  for (const [namespace, methods] of Object.entries(stubs)) {
    const entries: Record<string, unknown> = {}
    for (const [name, value] of Object.entries(methods)) {
      entries[name] = typeof value === 'function' ? value : () => Effect.succeed(value)
    }
    namespaces[namespace] = entries
  }
  return namespaces
}

export type FakeClient = Record<string, Record<string, unknown>>

/**
 * The client with more in every manifest's document context than the test
 * stubbed: what a neighbouring plugin would have every page read, such as a
 * tenant's words, in the language the screen is rendered in. What the test's
 * own manifest carries wins.
 */
export function withDocumentContext(
  client: FakeClient,
  context: Record<string, unknown>,
): FakeClient {
  const app = client['app']
  const ask = app?.['getManifest']
  if (typeof ask !== 'function') return client
  return {
    ...client,
    app: {
      ...app,
      getManifest: (...args: unknown[]) =>
        Effect.map(
          (ask as (...args: unknown[]) => Effect.Effect<FakeManifest>)(...args),
          (manifest) => ({ ...manifest, context: { ...context, ...manifest.context } }),
        ),
    },
  }
}

// same bridge the app mounts: the widget library follows the product
// theme's resolved scheme and holds no scheme state of its own
function WidgetBridge({ children }: { children: ReactNode }) {
  const { resolved } = useTheme()
  return <UiProvider scheme={resolved}>{children}</UiProvider>
}

/**
 * A failure shaped the way the derived client surfaces one.
 *
 * The client decodes a declared failure into its tagged class, so the code is
 * `_tag` and the payload sits on the instance rather than under `data`.
 * Building it here means formatError takes the same path it does in
 * production instead of a shape only the tests produce.
 */
export function apiError(code: string, data?: Record<string, unknown>) {
  return Object.assign(new Error(code), { _tag: code }, data ?? {})
}

/** Run the document's actual pre-paint script before a component fixture mounts. */
export function bootTestLayoutPreferences(values: Partial<LayoutPreferences> = {}) {
  localStorage.setItem(
    layoutPreferenceKey,
    JSON.stringify({ version: layoutPreferenceVersion, values }),
  )
  runTestLayoutBootstrap()
}

export function runTestLayoutBootstrap() {
  // a document begins with nothing of another's on its root
  for (const key of Object.keys(layoutPreferenceSpec)) {
    document.documentElement.style.removeProperty(`--q-${key}`)
  }
  bootLayoutPreferences(document.documentElement)
  bootColumnWidths(document.documentElement)
}

export function renderScreen({
  client,
  registry,
  children,
  routes,
  route = '/',
  path,
  // headless chromium reports en-US, so a test that wants translated copy
  // says so through the same stored preference a user's toggle writes
  locale = 'zh-CN',
  storage = {},
  layoutPreferences = {},
  live,
  liveTiming,
  onClientUnsupported,
}: {
  client: FakeClient
  /**
   * What is said by code rather than by the screen: the api failures this
   * screen may meet. A plugin's own, for a test about that plugin's screen;
   * the whole aggregate's, for a test about the product. Everything else a
   * screen says itself, and what its server sends arrives already said.
   */
  /**
   * The renderers this screen may resolve, by surface.
   *
   * Partial: a test names the tables it cares about - usually one slot - and
   * the rest are empty, which is the honest state for a screen rendered on
   * its own.
   */
  registry?: Partial<ComponentRegistry>
  children?: ReactNode
  /**
   * More than one screen, mounted at their real paths.
   *
   * A link from one page to another only leads anywhere if the destination is
   * a route, so a test about navigation mounts every page it can reach rather
   * than the one it starts on.
   */
  routes?: {
    path: string
    element: ReactNode
    /** what stands there where it fails */
    errorElement?: ReactNode
    /** pages a layout renders in its outlet, as the app nests them under a shell */
    children?: { path?: string; element: ReactNode }[]
  }[]
  route?: string
  path?: string
  locale?: 'zh-CN' | 'en-US'
  /** what this browser already keeps, as a visitor who has been here before */
  storage?: Record<string, string>
  layoutPreferences?: Partial<LayoutPreferences>
  /**
   * The server's half of every live channel the screen opens. Without one,
   * every channel is refused, and the screen keeps to its polling cadence.
   */
  live?: FakeLiveServer
  /** the live channels' waits, for a case that cannot wait them out */
  liveTiming?: LiveChannelsOptions['timing']
  /** told when the page can no longer talk to the server, as the release coordinator is */
  onClientUnsupported?: (reason: ClientUnsupportedReason) => void
}) {
  // every screen starts from a fresh browser: view modes and toggles the
  // product persists must not leak from one test into the next (styled
  // layouts genuinely hide things in a remembered mode)
  localStorage.clear()
  bootTestLayoutPreferences(layoutPreferences)
  for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, value)
  // the shell's boot script marks the root with the locale it resolved and
  // every message reads the mark; here the harness stands in for the script
  document.documentElement.dataset['locale'] = locale
  // the toast queue is module-global: a success said in one test would
  // replay into the next screen's toaster and stand over its top bar
  toast.dismiss()
  // A screen receives a document projection, just like an RSC response.
  // The harness models full document navigation with a new provider/cache;
  // ordinary router navigation keeps them, as it does in the product.
  let generation = 0
  const openDocument = async (href: string, options: { replace: boolean }) => {
    generation++
    await router.navigate(href, options)
  }
  function TestDocument() {
    const data = useLoaderData<{ manifest: Manifest; generation: number }>()
    return (
      <RuntimeProvider
        key={data.generation}
        manifest={data.manifest}
        clientFor={() => client}
        navigateDocument={openDocument}
        webSocket={(live ?? refusingLiveServer()).webSocket}
        {...(liveTiming === undefined ? {} : { liveTiming })}
        {...(onClientUnsupported === undefined ? {} : { onClientUnsupported })}
        registry={{ ...emptyComponentRegistry(), ...registry }}
      >
        <DataRouterLeaveGuard>
          <RouteMetadata>
            <Address />
            <Outlet />
          </RouteMetadata>
        </DataRouterLeaveGuard>
      </RuntimeProvider>
    )
  }
  function DocumentFailure() {
    const failure = useLoadFailure().of(useRouteError())
    const navigate = useNavigate()
    const location = useLocation()
    return (
      <Failure {...failure} fullscreen onRetry={() => void navigate(location, { replace: true })} />
    )
  }
  function Subject() {
    const data = useRouteLoaderData('test:document') as { generation: number }
    const { pathname } = useLocation()
    // A standalone fixture supplies only this screen, not the destination
    // document. Explicit route fixtures supply both sides when needed.
    if (
      path === undefined &&
      data.generation > 0 &&
      pathname !== new URL(route, 'http://test').pathname
    )
      return null
    return <>{children}</>
  }
  const entries = routes?.map((entry) => ({
    ...entry,
    children: entry.children?.map((child) =>
      child.path === undefined ? { index: true as const, element: child.element } : child,
    ),
  })) ?? [
    ...(path === undefined ? [{ index: true as const, element: <Subject /> }] : []),
    {
      path: path ?? '*',
      element: <Subject />,
    },
  ]
  const router = createMemoryRouter(
    [
      {
        id: 'test:document',
        path: '/',
        shouldRevalidate: () => true,
        HydrateFallback: () => null,
        loader: async ({ request }) => ({
          manifest: await Effect.runPromise(
            (client['app']!['getManifest'] as () => Effect.Effect<Manifest>)(),
            { signal: request.signal },
          ),
          generation,
        }),
        Component: TestDocument,
        ErrorBoundary: DocumentFailure,
        children: routes === undefined ? entries : [...entries, { path: '*', element: null }],
      },
    ],
    { initialEntries: [route] },
  )
  return render(
    <StrictMode>
      <ThemeProvider>
        <WidgetBridge>
          <RouterProvider router={router} />
        </WidgetBridge>
      </ThemeProvider>
    </StrictMode>,
  )
}

/**
 * The address, where a test can read it.
 *
 * The router is a memory router, so `window.location` says nothing about
 * where the screen thinks it is. Screens that keep state in the query - which
 * record is open, which panel is showing - are only testable against the
 * address itself: asserting that a panel is on screen says nothing about
 * whether a reload or a back press would find it.
 */
function Address() {
  const location = useLocation()
  return (
    <span data-testid="address" style={{ display: 'none' }}>
      {`${location.pathname}${location.search}`}
    </span>
  )
}

/** what the address holds right now, for a test that just pressed something */
export const addressNow = () => document.querySelector('[data-testid="address"]')?.textContent ?? ''

/** an answer that comes when the test says so: `read` waits for `come` */
export const later = <A,>(answer: A) => {
  let come = () => {}
  const there = new Promise<void>((go) => {
    come = go
  })
  return {
    read: () => Effect.promise(() => there.then(() => answer)),
    come: () => come(),
  }
}

/** where some of what is on the page stands, to be asked again once more of it is there */
export const standing = (...of: readonly Locator[]) =>
  of.map((one) => Math.round(one.element().getBoundingClientRect().top))
