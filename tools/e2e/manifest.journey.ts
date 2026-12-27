import { describe, expect, it } from 'vitest'
import { browsing, signIn } from './support.ts'

// The manifest decides what a reader is shown, never what they may do. A
// student whose browser is handed an administrator's manifest - by a local
// override, an extension, a proxy on their own machine - is still answered as
// a student: the server resolves every page it draws from the session it was
// asked with, and every read and write is decided from the session and the
// database alone.

/** whether an answer carries anything: a list with something in it, or a count above nought */
const holdsRecords = (value: unknown): boolean =>
  Array.isArray(value)
    ? value.length > 0
    : typeof value === 'object' && value !== null
      ? Object.entries(value).some(
          ([key, inner]) =>
            (/^(total|count)$/i.test(key) && typeof inner === 'number' && inner > 0) ||
            holdsRecords(inner),
        )
      : false

/** what an administrator's pages read, asked with whatever session there is */
const ADMIN_READS = [
  '/api/iam/role-rules',
  '/api/iam/permissions',
  '/api/org/types',
  '/api/org/tree',
]

const ADMIN_PAGES = ['/organization/tree', '/organization/roles', '/organization/users']

describe('a reader handed an administrator’s manifest', () => {
  const session = browsing()

  it('is drawn none of the administrator’s pages, and refused every read and write behind them', async () => {
    const page = session.page()
    // the administrator's manifest, as the server answers it to them
    await signIn(page, 'admin')
    const handed = await (await page.request.get('/api/app/manifest')).text()
    for (const route of ADMIN_PAGES) expect(handed).toContain(route)

    await page.context().clearCookies()
    await signIn(page, 'student')
    await page.route('**/api/app/manifest', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: handed }),
    )
    // by address, and from inside a page that believes it may go there
    for (const route of ADMIN_PAGES) {
      await page.goto(route)
      await page.getByRole('heading', { name: '无法访问此页面' }).waitFor()
    }
    for (const route of ADMIN_PAGES) {
      await page.goto('/assessment/batches')
      await page.waitForFunction(
        () =>
          typeof (globalThis as { __reactRouterDataRouter?: unknown }).__reactRouterDataRouter ===
          'object',
      )
      await page.evaluate(
        (to) =>
          (
            globalThis as unknown as { __reactRouterDataRouter: { navigate: (to: string) => void } }
          ).__reactRouterDataRouter.navigate(to),
        route,
      )
      await page.getByRole('heading', { name: '无法访问此页面' }).waitFor()
    }

    // refused, or answered for the reader's own reach, which is nothing: a
    // read is the asked scope intersected with the granted one, so an
    // answer with no records in it is the right one
    for (const path of ADMIN_READS) {
      const answered = await page.request.get(path)
      const body: unknown = answered.ok() ? await answered.json() : null
      expect([path, answered.status() < 500, holdsRecords(body)]).toEqual([path, true, false])
    }

    // writes the student sends with their own session, well formed
    const probe = `manifest-probe-${String(Date.now())}`
    const role = await page.request.post('/api/iam/roles', {
      data: { name: probe, kind: 'tenant' },
    })
    expect(role.status()).toBe(403)
    expect(((await role.json()) as { _tag: string })._tag).toBe('ACCESS_DENIED')
    const type = await page.request.post('/api/org/types', { data: { name: probe } })
    expect(type.status()).toBe(403)
    expect(((await type.json()) as { _tag: string })._tag).toBe('ACCESS_DENIED')

    // and nothing was made, as the administrator reads it
    await page.unroute('**/api/app/manifest')
    await page.context().clearCookies()
    await signIn(page, 'admin')
    const roles = (await (await page.request.get('/api/iam/role-rules')).json()) as {
      roles: { name: string }[]
    }
    expect(roles.roles.map((one) => one.name)).not.toContain(probe)
    const types = (await (await page.request.get('/api/org/types')).json()) as {
      types: { name: string }[]
    }
    expect(types.types.map((one) => one.name)).not.toContain(probe)
  })
})
