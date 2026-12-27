import { Effect } from 'effect'
import { expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import type { PersonContext } from '@qualy/ui-contract'
import PersonActs from '../src/client/PersonActs.tsx'
import PersonActsAside from '../src/client/PersonActsAside.tsx'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'
import { act, framed, PERSON, trailServer } from './support/trail.tsx'

// Somebody's part of the trail, among the sides of them: what was done to
// their account, or what they did, each read from the trail by the person
// rather than sifted on the page; and the latest of it beside who they are.

const context = (over: Partial<PersonContext> = {}): PersonContext => ({
  userId: PERSON,
  name: '张三',
  onSection: () => {},
  onChanged: () => {},
  ...over,
})
const show = (children: React.ReactNode, over: Record<string, unknown>) =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      audit: trailServer(over),
    }),
    children,
  })
const lines = () => page.getByTestId('act-line')

it('asks for what was done to them, and for what they did once that is chosen', async () => {
  const list = vi.fn((_: { query: Record<string, string> }) =>
    Effect.succeed(framed([act('a1')], { actions: [] })),
  )
  await show(<PersonActs context={context()} />, { listAuditActs: list })
  await expect.element(lines()).toMatchTextContent(/李老师.*编辑用户.*邮箱/)
  // it is all about them: their name on every line says nothing
  expect(lines().element().textContent).not.toContain('张三')
  expect(list.mock.lastCall?.[0].query).toMatchObject({
    targetKind: 'auth.user',
    targetId: PERSON,
  })
  await page.getByRole('tab', { name: '该用户的操作' }).click()
  await expect.poll(() => list.mock.lastCall?.[0].query['actorId']).toBe(PERSON)
  expect(list.mock.lastCall?.[0].query).not.toHaveProperty('targetId')
  await expect.element(lines()).toMatchTextContent('张三')
})

it('says that there is nothing yet, each half in its own words', async () => {
  await show(<PersonActs context={context()} />, {
    listAuditActs: framed([], { actions: [] }),
  })
  await expect.element(page.getByText('暂无涉及该用户的操作')).toBeVisible()
  await page.getByRole('tab', { name: '该用户的操作' }).click()
  await expect.element(page.getByText('该用户暂无操作记录')).toBeVisible()
})

it('tells the latest beside who they are, and leads to all of it', async () => {
  const onSection = vi.fn()
  await show(<PersonActsAside context={context({ onSection })} />, {
    listAuditActs: framed([act('a1')], { actions: [] }),
  })
  await expect.element(page.getByText('编辑用户', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: '查看全部' }).click()
  expect(onSection).toHaveBeenCalledWith('audit/acts')
})
