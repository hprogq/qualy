import type { Browser, Locator, Page } from 'playwright'
import { LIVE_CLOSE, LIVE_SUBPROTOCOL } from '@qualy/api-kit/live-socket'
import { RECENT_LOGIN_METHOD_COOKIE } from '@qualy/auth-contract/recent-method'
import { SLOT_REFERENCE_PATH, slotReferenceHref } from '@qualy/ui-contract'
import { collectWebPlugins } from '@qualy/web-build/collect'
import { acceptAccessPaint } from './access-paint.ts'
import { acceptEntries } from './entries.ts'
import { pageFirstScreen } from './first-screens.ts'
import {
  hydrated,
  inPage,
  manifestOf,
  pageOf,
  signedInContext,
  sessionOf,
  signIn,
} from './reader.ts'
import { IDENTITY_HEADER, PROTOCOL_HEADER, RELEASE_HEADER } from './requests.ts'
import { LANGUAGE } from '../support/formula-chain.ts'
import { entrance, accounts, check, type Scratch, site } from './run.ts'

// What a page may do under the policy and the reader's grants.

export const underPolicy = async (browser: Browser) => {
  const context = await browser.newContext()
  await context.addCookies([{ name: RECENT_LOGIN_METHOD_COOKIE, value: 'local', url: site }])
  const page = await context.newPage()
  const violations: string[] = []
  page.on('console', (message) => {
    if (
      /Content Security Policy|Refused to|Hydration failed|script tag while rendering/i.test(
        message.text(),
      )
    )
      violations.push(message.text())
  })
  page.on('pageerror', (error) => violations.push(error.message))
  await page.addInitScript(`
    window.__violations = []
    document.addEventListener('securitypolicyviolation', (event) => {
      window.__violations.push(event.violatedDirective + ' ' + event.blockedURI)
    })
    window.__loginPaint = { first: null, replaced: false, opacity: 1, watching: true }
    const sample = () => {
      const state = window.__loginPaint
      if (!state.watching) return
      const shell = document.querySelector('[data-testid="auth-shell"]')
      if (state.first === null && shell !== null) state.first = shell
      if (state.first !== null && !state.first.isConnected) state.replaced = true
      let node = document.querySelector('[data-testid="sign-in-tile"], [data-testid="sign-in-primary"]')
      while (node !== null && node !== shell) {
        state.opacity = Math.min(state.opacity, Number(getComputedStyle(node).opacity))
        node = node.parentElement
      }
      requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  `)
  const response = await page.goto(`${site}/login`)
  const markup = await response!.text()
  check('draws the recent login method in the initial HTML', markup.includes('data-last="true"'))
  const bootstrap = markup.match(
    /<script\b[^>]*>((?:(?!<\/script>)[\s\S])*var root=document\.documentElement;[\s\S]*?)<\/script>/,
  )?.[1]
  check(
    'emits the first-paint bootstrap compactly',
    bootstrap !== undefined && !bootstrap.includes('\n'),
  )
  const noticeStyle = markup.match(/<style>([^<]*#qualy-browser-notice[^<]*)<\/style>/)?.[1]
  check(
    'emits browser notice styles without line breaks',
    noticeStyle !== undefined && !noticeStyle.includes('\n'),
  )
  const policy = response?.headers()['content-security-policy'] ?? ''
  check(
    'sends an enforced policy that names a nonce',
    /script-src 'self' 'nonce-[^']+'/.test(policy),
    policy,
  )
  await hydrated(page)
  const paint = await inPage<{ replaced: boolean; opacity: number }>(
    page,
    `(() => {
    const state = window.__loginPaint
    state.watching = false
    return { replaced: state.replaced, opacity: state.opacity }
  })()`,
  )
  check(
    'hydrates the remembered login without remounting or replaying an entrance',
    !paint.replaced && paint.opacity === 1,
    paint,
  )
  const seen = await inPage<{
    mode: string | null
    flight: boolean
    unsigned: number
    violations: string[]
  }>(
    page,
    `({
      mode: document.documentElement.getAttribute('data-mode'),
      flight: Array.isArray(self.__FLIGHT_DATA),
      unsigned: [...document.scripts].filter((script) => !script.src && !script.nonce).length,
      violations: window.__violations,
    })`,
  )
  check(
    'runs the theme before first paint under the policy',
    seen.mode === 'light' || seen.mode === 'dark',
    seen,
  )
  check('runs the payload the html streamed under the policy', seen.flight, seen)
  check('signs every inline script it wrote', seen.unsigned === 0, seen)
  check('meets no policy violation', seen.violations.length === 0 && violations.length === 0, {
    page: seen.violations,
    console: violations,
  })
  // a navigation of the hydrated page, not a new document
  await inPage(page, 'window.__same = true')
  await inPage(page, "void window.__reactRouterDataRouter.navigate('/login?view=more')")
  await page.waitForURL(/view=more/, { timeout: 5_000 }).catch(() => {})
  const same = await inPage<boolean>(page, 'window.__same === true')
  check('navigates as the same document', same && page.url().includes('view=more'), page.url())
  await context.close()
}

export const grantSurfaces = async (browser: Browser, scratch: Scratch, batch: string) => {
  const { id: userId, primary_org_node_id: orgNodeId } = await scratch.row<{
    id: string
    primary_org_node_id: string
  }>('select id, primary_org_node_id from users where email = $1', [accounts.student.email])
  const cookie = await signIn('admin')
  const write = async <A>(method: string, path: string, input: object): Promise<A> => {
    const response = await fetch(`${site}/api${path}`, {
      method,
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify(input),
    })
    if (!response.ok)
      throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`)
    return (await response.json()) as A
  }
  const { id: roleId } = await write<{ id: string }>('POST', '/iam/roles', {
    name: 'RSC review grant',
    kind: 'org',
  })
  const none = { allow: [], forbid: [] }
  await write('PATCH', '/iam/role-rules', {
    permissions: { allow: [{ roleId, code: 'assessment.review.process' }], forbid: [] },
    userTypes: { ...none, everybody: [{ roleId, on: true }] },
    orgTypes: { ...none, everywhere: [{ roleId, on: true }] },
    appointments: none,
  })
  const rules = await fetch(`${site}/api/iam/role-rules`, { headers: { cookie } })
  const { roles } = (await rules.json()) as { roles: { id: string; version: number }[] }
  const { version } = roles.find(({ id }) => id === roleId)!
  await write('PUT', `/iam/roles/${roleId}/status`, { version, status: 'active' })
  await write('POST', `/assessment/batches/${batch}/access/temporary`, {
    who: { people: [userId] },
    roleId,
    at: { kind: 'named', unitIds: [orgNodeId] },
    until: null,
    note: null,
    from: null,
  })

  await acceptAccessPaint({
    context: await signedInContext(browser, 'admin'),
    address: `${site}/assessment/batches/${batch}/access`,
    check,
  })

  // whoever holds it reads where it was given on the page of their own roles
  const student = await signIn('student')
  const own = '/account/roles'
  const html = await (await fetch(site + own, { headers: { cookie: student } })).text()
  check(
    'the batch grant presenter renders its own element in the first HTML',
    html.includes(`data-testid="grant-origin-batch" data-batch-id="${batch}"`),
  )
  const release = await pageOf()
  const headersOf = async (whose: string) => ({
    cookie: whose,
    [RELEASE_HEADER]: release.release,
    [PROTOCOL_HEADER]: release.protocol,
    [IDENTITY_HEADER]: (await manifestOf(whose)).identity!,
  })
  const [headers, studentHeaders] = [await headersOf(cookie), await headersOf(student)]
  // a side another plugin draws of a person, which waits to be opened
  const side = { kind: 'slot', slot: 'iam/person-section', id: 'rbac/permissions' } as const
  const sideHref = slotReferenceHref(side)
  const sideAnswer = await fetch(site + sideHref, { headers })
  const sideFlight = await sideAnswer.text()
  check(
    'an authorized slot endpoint returns a private component reference',
    sideAnswer.ok &&
      sideAnswer.headers.get('cache-control') === 'private, no-store' &&
      sideAnswer.headers.get('content-type')?.startsWith('text/x-component') === true,
  )
  // Compare import rows observed on the dedicated endpoints. The row index
  // belongs to each response, so only the reference metadata is compared.
  const reference = (body: string) => /^[\da-f]+:(I.+)$/m.exec(body)?.[1]
  const flightOf = async (address: string, whose: Record<string, string>) => {
    const answer = await fetch(site + address, {
      headers: { ...whose, accept: 'text/x-component' },
    })
    return { status: answer.status, ok: answer.ok, text: await answer.text() }
  }
  const batchHref = slotReferenceHref({
    kind: 'slot',
    slot: 'iam/resource-grant-renderer',
    id: 'assessment/batch-grant',
  })
  const batchMarker = reference(
    await (await fetch(site + batchHref, { headers: studentHeaders })).text(),
  )
  const ownFlight = await flightOf(`${own}.rsc?_routes=qualy%3Adocument`, studentHeaders)
  check(
    'the Flight of a page with grants carries the renderer they need',
    ownFlight.ok && batchMarker !== undefined && ownFlight.text.includes(batchMarker),
    { status: ownFlight.status, selectedReference: batchMarker !== undefined },
  )
  const sideMarker = reference(sideFlight)
  const people = '/organization/users'
  const peopleFlight = await flightOf(
    `${people}.rsc?person=${userId}&_routes=qualy%3Adocument`,
    headers,
  )
  check(
    'the Flight of a person omits the side nobody opened',
    peopleFlight.ok && sideMarker !== undefined && !peopleFlight.text.includes(sideMarker),
    { status: peopleFlight.status, sideReference: sideMarker !== undefined },
  )

  const denied = await fetch(site + sideHref, { headers: studentHeaders })
  check(
    'the slot endpoint checks the current viewer\u2019s authorization',
    denied.status === 404 && denied.headers.get('cache-control') === 'private, no-store',
  )
  // one of them is theirs and one is not: each is answered for itself
  const mixed = await fetch(
    site +
      slotReferenceHref(side, {
        kind: 'slot',
        slot: 'iam/resource-grant-renderer',
        id: 'assessment/batch-grant',
      }),
    { headers: studentHeaders },
  )
  const mixedFlight = await mixed.text()
  check(
    'an item that is not the viewer\u2019s is refused beside the ones that are',
    mixed.ok &&
      batchMarker !== undefined &&
      mixedFlight.includes(batchMarker) &&
      sideMarker !== undefined &&
      !mixedFlight.includes(sideMarker) &&
      mixedFlight.includes('"denied"'),
    { status: mixed.status },
  )

  const watched = async (page: Page) => {
    const loaded: string[] = []
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('request', (request) => {
      const url = new URL(request.url())
      if (url.pathname === SLOT_REFERENCE_PATH) loaded.push(url.search)
    })
    return { loaded, errors }
  }
  const comes = (what: Locator) =>
    what.waitFor({ timeout: 10_000 }).then(
      () => true,
      () => false,
    )
  const holder = await signedInContext(browser, 'student', { timezoneId: 'America/Los_Angeles' })
  try {
    const page = await holder.newPage()
    const { loaded, errors } = await watched(page)
    await page.goto(site + own)
    await hydrated(page)
    // the grant over the acceptance batch, of however many the person holds
    const linked = await comes(
      page
        .locator(`[data-testid="grant-origin-batch"][data-batch-id="${batch}"]`)
        .getByText('RSC acceptance'),
    )
    check(
      'GrantOrigin hydrates the batch from its seeded renderer',
      linked && loaded.length === 0 && errors.length === 0,
      { loaded, errors },
    )
  } finally {
    await holder.close()
  }
  const context = await signedInContext(browser, 'admin', { timezoneId: 'America/Los_Angeles' })
  try {
    const page = await context.newPage()
    const { loaded, errors } = await watched(page)
    await page.goto(`${site}${people}?person=${userId}`, { waitUntil: 'networkidle' })
    await hydrated(page)
    const before = loaded.length
    const sidesOf = (searches: readonly string[]) =>
      searches.filter((search) =>
        new URLSearchParams(search).getAll('slot').includes('iam/person-section'),
      )
    // ahead of any press, and all of them in one request
    const ahead = sidesOf(loaded)
    const tab = page
      .getByTestId('person-panel')
      .getByRole('tab', { name: /^(?:Permissions|权限)$/ })
    await tab.click()
    const drawn = await comes(page.getByTestId('person-permissions'))
    // what draws what stands in it may still be asked for, and no side again
    const asked = loaded.slice(before)
    check(
      'the sides of somebody are fetched together, before one of them is opened',
      ahead.length === 1 &&
        new URLSearchParams(ahead[0]).getAll('id').includes(side.id) &&
        drawn &&
        sidesOf(asked).length === 0 &&
        errors.length === 0,
      { loaded, asked, errors },
    )
  } finally {
    await context.close()
  }
}

export const guardedNavigation = async (browser: Browser, batch: string) => {
  const context = await signedInContext(browser, 'admin', { ahead: false })
  const address = `/assessment/batches/${batch}`
  const settings = `${address}/settings`
  try {
    const page = await context.newPage()
    const navigate = (target: string | number) =>
      inPage(page, `void window.__reactRouterDataRouter.navigate(${JSON.stringify(target)})`)
    const overviewLanded = async () => {
      await page.waitForURL(site + address)
      await page.getByTestId('batch-note').waitFor()
    }
    // React registers the guard after the edit commits. Wait for that same
    // registration before asking the browser to traverse history.
    const dirty = () =>
      page.waitForFunction(
        () =>
          !(globalThis as unknown as { dispatchEvent(event: Event): boolean }).dispatchEvent(
            new Event('beforeunload', { cancelable: true }),
          ),
        undefined,
        { timeout: 5_000 },
      )
    await page.goto(site + address)
    await hydrated(page)
    await page.locator(`[data-testid="workspace-rail"] a[href="${settings}"]`).click()
    await page.waitForURL(site + settings)
    const name = page.getByRole('textbox', { name: /^(批次名称|Batch name)$/ })
    await name.waitFor()
    await navigate(address)
    await overviewLanded()
    await navigate(-1)
    await page.waitForURL(site + settings)
    const draft = 'RSC acceptance edit'
    await name.fill(draft)
    await dirty()
    const question = page
      .getByRole('alertdialog')
      .or(page.getByRole('dialog'))
      .filter({
        hasText: /离开此页|Leave this page/,
      })
    const stay = question.getByRole('button', { name: /继续编辑|Keep editing/ })
    for (const step of [-1, 1]) {
      await navigate(step)
      await question.waitFor({ timeout: 10_000 })
      await stay.click()
      await question.waitFor({ state: 'hidden' })
      check(
        `a dirty editor blocks history ${step < 0 ? 'back' : 'forward'}`,
        page.url() === site + settings && (await name.inputValue()) === draft,
      )
    }
    await navigate(settings + '?guard-probe=1')
    await page.waitForURL(site + settings + '?guard-probe=1')
    const preventsUnload = await inPage<boolean>(
      page,
      "(() => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented })()",
    )
    check(
      'a query-only navigation keeps the draft and a reload still warns',
      (await name.inputValue()) === draft && preventsUnload && !(await question.isVisible()),
    )

    const refuse = async (route: import('playwright').Route) => {
      if (route.request().method() !== 'PATCH') return route.continue()
      await route.fulfill({ status: 503, contentType: 'application/json', body: '{}' })
    }
    const api = site + '/api' + address
    await page.route(api, refuse)
    await navigate(address)
    const save = question.getByRole('button', { name: /保存(?:后|并)离开|Save and leave/ })
    await save.click()
    await question.waitFor({ state: 'hidden' })
    check(
      'a refused save leaves the editor and draft in place',
      page.url().includes(settings) && (await name.inputValue()) === draft,
    )
    await page.unroute(api, refuse)
    await navigate(address)
    await save.click()
    await overviewLanded()
    await navigate(settings)
    await page.waitForURL(site + settings)
    check(
      'saving continues the held navigation and persists the edit',
      (await name.inputValue()) === draft,
    )
    await name.fill('RSC acceptance discarded edit')
    await dirty()
    await navigate(address)
    await question.getByRole('button', { name: /放弃修改|Discard/ }).click()
    await overviewLanded()
    await navigate(settings)
    await page.waitForURL(site + settings)
    check(
      'discard continues the held navigation without writing',
      (await name.inputValue()) === draft,
    )

    await name.fill('RSC acceptance preserved draft')
    await dirty()
    const original = await name.elementHandle()
    // a page nobody was on yet: the one just left is kept, and asks the server nothing
    const elsewhere = `${address}/phases`
    await page.route(
      (url) => url.pathname === elsewhere + '.rsc',
      (route) =>
        route.continue({ headers: { ...route.request().headers(), [RELEASE_HEADER]: 'r-older' } }),
    )
    await navigate(elsewhere)
    await question.getByRole('button', { name: /放弃修改|Discard/ }).click()
    await page.locator('[data-release-recovery]').waitFor({ timeout: 10_000 })
    const preserved = await original.evaluate((element) => {
      const input = element as unknown as {
        isConnected: boolean
        closest(selector: string): object | null
        value: string
      }
      return (
        input.isConnected &&
        input.closest('[inert]') !== null &&
        input.value === 'RSC acceptance preserved draft'
      )
    })
    check(
      'an obsolete release keeps the same dirty editor under the recovery screen',
      preserved && page.url() === site + settings,
    )
  } finally {
    await context.close()
  }
}

export const frozenLiveChannels = async (browser: Browser, batch: string) => {
  const context = await signedInContext(browser, 'admin')
  try {
    const page = await context.newPage()
    const channel = page.waitForEvent('websocket', {
      predicate: (socket) => new URL(socket.url()).pathname.includes(batch),
      timeout: 10_000,
    })
    await page.goto(`${site}/assessment/batches/${batch}`)
    const socket = await channel
    const closed = socket.waitForEvent('close', { timeout: 10_000 }).then(
      () => true,
      () => false,
    )
    await context.request.post(`${site}/api/auth/local/local/login`, { data: accounts.student })
    const dial = await inPage<{ code: number; frames: number }>(
      page,
      `new Promise((resolve) => {
      const socket = new WebSocket(${JSON.stringify(socket.url())}, ${JSON.stringify(LIVE_SUBPROTOCOL)})
      let frames = 0
      const timeout = setTimeout(() => { socket.close(); resolve({ code: 0, frames }) }, 5000)
      socket.addEventListener('message', () => frames++)
      socket.addEventListener('close', (event) => {
        clearTimeout(timeout)
        resolve({ code: event.code, frames })
      })
    })`,
    )
    check(
      'an old RSC tab cannot rejoin a batch stream as the new viewer',
      dial.code === LIVE_CLOSE.identityChanged && dial.frames === 0,
      dial,
    )
    const peer = await context.newPage()
    await peer.goto(`${site}/assessment/batches`)
    await inPage(
      peer,
      `(() => {
      const channel = new BroadcastChannel('qualy:session')
      channel.postMessage({ type: 'changed' })
      channel.close()
    })()`,
    )
    const state = await page
      .getByTestId('session-recovery')
      .getAttribute('data-state', { timeout: 10_000 })
    const disconnected = await closed
    check(
      'freezing an RSC tab disconnects its already-open live channel',
      state === 'switched' && disconnected,
      { state, disconnected },
    )
  } finally {
    await context.close()
  }
}

export const pluginEntries = async (browser: Browser, scratch: Scratch, batchId: string) => {
  const { userId, typeId, orgNodeId } = await scratch.row<{
    userId: string
    typeId: string
    orgNodeId: string
  }>(
    'select id as "userId", user_type_id as "typeId", primary_org_node_id as "orgNodeId" from users where email = $1',
    [accounts.student.email],
  )
  const { roleId } = await scratch.row<{ roleId: string }>(
    'select id as "roleId" from roles where code = $1',
    ['org-manager'],
  )
  const cookie = await sessionOf('admin')
  const made = async <Made>(address: string, input: object): Promise<Made> => {
    const response = await fetch(`${site}/api/assessment/${address}`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify(input),
    })
    if (!response.ok) {
      throw new Error(`could not create an entry's ${address}: ${response.status}`)
    }
    return (await response.json()) as Made
  }
  const name = 'RSC entry acceptance'
  const { function: formula } = await made<{ function: { id: string } }>('formula-functions', {
    name,
    language: LANGUAGE,
  })
  const dictionary = await made<{ dictionaryId: string }>('dictionaries', {
    orgNodeId,
    name,
    columns: ['Name'],
  })
  const plugins = await collectWebPlugins()
  await acceptEntries({
    site,
    expectedPages: plugins.flatMap((plugin) =>
      plugin.surfaces.flatMap(({ surface }) => (surface.kind === 'page' ? [surface.id] : [])),
    ),
    viewers: [
      {
        name: 'anonymous',
        context: (width) => browser.newContext({ viewport: { width, height: 900 } }),
      },
      {
        name: 'at the entrance',
        at: entrance,
        context: (width) => browser.newContext({ viewport: { width, height: 900 } }),
      },
      ...(['admin', 'student'] as const).map((who) => ({
        name: who,
        context: (width: number) => signedInContext(browser, who, { width }),
      })),
    ],
    records: {
      batchId: { id: batchId },
      userId: { id: userId },
      typeId: { id: typeId },
      roleId: { id: roleId },
      functionId: { id: formula.id },
      dictionaryId: { id: dictionary.dictionaryId },
      // This fixture has no published formula, no regulation that was read and
      // no submitted review: these cover the page of one that is not there.
      versionId: { id: '00000000-0000-4000-8000-000000000001', missing: true },
      charterId: { id: '00000000-0000-4000-8000-000000000003', missing: true },
      instanceId: { id: '00000000-0000-4000-8000-000000000002', missing: true },
    },
    // nobody here has anything to answer: `askedFirst` is about somebody who has
    leadOn: ['agreements/ask'],
    hydrated,
    check,
  })
}

/**
 * A page that stands before every other for whoever has something to answer.
 *
 * The server itself leads them to it from wherever they were going, and draws
 * it: nobody sees the page they asked for first, or an empty one. Once it is
 * answered they go on to where they were going, and it is not in the way again.
 */
export const askedFirst = async (browser: Browser) => {
  const cookie = await sessionOf('admin')
  const write = async <Answer>(address: string, input: object) => {
    const response = await fetch(`${site}/api${address}`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify(input),
    })
    if (!response.ok) {
      throw new Error(`${address}: ${response.status} ${await response.text()}`)
    }
    return (await response.json()) as Answer
  }
  // the institution opens something everybody in it is asked about
  const opening = {
    kind: 'enable',
    capabilities: ['assessment.check'],
    details: { legalName: 'Acceptance', department: 'Records', contact: 'records@example.edu' },
  }
  const { digest } = await write<{ digest: string }>('/llm/settings/preview', opening)
  await write('/llm/settings/change', { ...opening, digest, accepted: true })

  const going = '/account/profile?from=acceptance'
  await pageFirstScreen(browser, {
    name: 'a page that asks before any other',
    who: 'student',
    address: going,
    content: 'agreements-ask',
    reads: [/^\/iam\/self\/agreements(?:\?|$)/],
  })
  const context = await signedInContext(browser, 'student')
  const page = await context.newPage()
  const at = () => new URL(page.url())
  const there = ({ pathname, search }: URL) => pathname + search === going
  try {
    await page.goto(site + going)
    await hydrated(page)
    check(
      'leads whoever has something to answer to where it is asked',
      at().pathname === '/agreements' && at().searchParams.get('next') === going,
      { at: page.url() },
    )
    const next: string[] = []
    page.on('request', (request) => {
      const { pathname } = new URL(request.url())
      if (pathname === '/account/profile.rsc') next.push(request.url())
    })
    await page.locator('[data-say="declined"]').click()
    const on = await page.waitForURL(there, { timeout: 5_000 }).then(
      () => true,
      () => false,
    )
    check('lets them go on to where they were going', on, { at: page.url() })
    // going there twice breaks off the page that is arriving
    await page.waitForLoadState('networkidle')
    check('and asks for that page once', next.length === 1, next)
    await page.goto(site + going)
    check('is not in the way again once it is answered', there(at()), { at: page.url() })
  } finally {
    await context.close()
  }
  // whoever runs the place is a person like any other
  const running = await signedInContext(browser, 'admin')
  try {
    const opened = await running.newPage()
    await opened.goto(`${site}/organization/users`)
    check(
      'asks an administrator as it asks everybody',
      new URL(opened.url()).pathname === '/agreements',
      {
        at: opened.url(),
      },
    )
  } finally {
    await running.close()
  }
}
