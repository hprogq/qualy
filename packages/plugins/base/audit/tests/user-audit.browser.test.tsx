import UserAuditPage from '../src/client/UserAuditPage.tsx'
import { Effect } from 'effect'
import { expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { addressNow, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'
import { act, framed, PERSON, trailServer } from './support/trail.tsx'

// One person's part of the trail, on their record: what was done to their
// account by default, what they did one press away, each read from the
// trail by the person rather than filtered on the screen.

const open = (over: Record<string, unknown> = {}, search = '') =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      audit: trailServer(over),
    }),
    path: '/users/:userId/audit',
    route: `/users/${PERSON}/audit${search}`,
    children: <UserAuditPage />,
  })

const lines = () => page.getByTestId('act-line')

it('asks for what was done to the person, and for what they did once that is chosen', async () => {
  const list = vi.fn((_: { query: Record<string, string> }) =>
    Effect.succeed(framed([act('a1')], { actions: [] })),
  )
  await open({ listAuditActs: list })
  await expect.element(lines()).toMatchTextContent(/李老师.*编辑用户.*邮箱/)
  // the page is about them: their name on every line says nothing
  expect(lines().element().textContent).not.toContain('张三')
  expect(list.mock.lastCall?.[0].query).toMatchObject({
    targetKind: 'auth.user',
    targetId: PERSON,
  })
  await page.getByRole('radio', { name: '该用户的操作' }).click()
  await expect.poll(addressNow).toBe(`/users/${PERSON}/audit?view=by`)
  await expect.poll(() => list.mock.lastCall?.[0].query['actorId']).toBe(PERSON)
  expect(list.mock.lastCall?.[0].query).not.toHaveProperty('targetId')
  await expect.element(lines()).toMatchTextContent('张三')
})

it('reads the earlier ones after the first, and opens one beside the page', async () => {
  await open({
    listAuditActs: ({ query }: { query: { page: string } }) =>
      Effect.succeed(
        framed([act(`a${query.page}`, { targets: [query.page] })], {
          actions: [],
          total: 60,
          page: Number(query.page),
        }),
      ),
  })
  await expect.element(lines().first()).toBeVisible()
  await page.getByRole('button', { name: '加载更多' }).click()
  await expect.poll(() => lines().elements().length).toBe(2)
  await lines().first().click()
  await expect.element(page.getByTestId('act-drawer')).toMatchTextContent('编辑用户')
})

it('says that there is nothing yet, each half in its own words', async () => {
  const empty = { listAuditActs: framed([], { actions: [] }) }
  const screen = await open(empty)
  await expect.element(page.getByText('暂无涉及该用户的操作')).toBeVisible()
  await screen.unmount()
  await open(empty, '?view=by')
  await expect.element(page.getByText('该用户暂无操作记录')).toBeVisible()
})
