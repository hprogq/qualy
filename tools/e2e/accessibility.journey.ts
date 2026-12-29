import { describe, expect, it } from 'vitest'
import { graveViolations } from './axe.ts'
import { browsing, press, signIn, stack } from './support.ts'

// The key screens, as axe-core reads them against WCAG 2.1 A and AA, signed
// in as the people who use them (axe.ts).

const BATCH = stack.round
const SCREENS: readonly {
  name: string
  who?: 'student' | 'counsellor' | 'lead' | 'admin'
  route: string
}[] = [
  { name: 'sign-in', route: '/login' },
  { name: 'batches', who: 'student', route: '/assessment/batches' },
  { name: 'my overview', who: 'student', route: `/assessment/batches/${BATCH}` },
  { name: 'my entries', who: 'student', route: `/assessment/batches/${BATCH}/my-entries` },
  {
    name: 'what was done to my entries',
    who: 'student',
    route: `/assessment/batches/${BATCH}/my-entries?open=log`,
  },
  { name: 'my result', who: 'student', route: `/assessment/batches/${BATCH}/my-result` },
  { name: 'batch overview', who: 'counsellor', route: `/assessment/batches/${BATCH}` },
  { name: 'review queue', who: 'counsellor', route: `/assessment/batches/${BATCH}/reviews` },
  { name: 'items', who: 'lead', route: `/assessment/batches/${BATCH}/items` },
  { name: 'stages', who: 'lead', route: `/assessment/batches/${BATCH}/phases` },
  { name: 'results', who: 'lead', route: `/assessment/batches/${BATCH}/results` },
  { name: 'claims', who: 'lead', route: `/assessment/batches/${BATCH}/claims` },
  { name: 'statistics', who: 'lead', route: `/assessment/batches/${BATCH}/statistics` },
  {
    name: 'statistics of the reviews',
    who: 'lead',
    route: `/assessment/batches/${BATCH}/statistics?tab=reviews`,
  },
  { name: 'office records', who: 'lead', route: `/assessment/batches/${BATCH}/record` },
  { name: 'staff', who: 'lead', route: `/assessment/batches/${BATCH}/access` },
  { name: 'settings', who: 'lead', route: `/assessment/batches/${BATCH}/settings` },
  { name: 'organization tree', who: 'admin', route: '/organization/tree' },
]

describe('the key screens, to assistive technology', () => {
  const session = browsing({ context: { bypassCSP: true } })

  for (const screen of SCREENS) {
    it(`has no serious or critical WCAG violation: ${screen.name}`, async () => {
      const page = session.page()
      if (screen.who !== undefined) await signIn(page, screen.who)
      await page.goto(screen.route)
      // not network idle: a batch page keeps its event stream open
      await page.getByRole('heading').first().waitFor()
      await page.waitForTimeout(1500)
      expect(await graveViolations(page, screen.name)).toEqual([])
    })
  }

  it('has no serious or critical WCAG violation: review desk', async () => {
    const page = session.page()
    await signIn(page, 'counsellor')
    // whichever claim waits: its address is another one in every baseline
    await page.goto(`/assessment/batches/${BATCH}/reviews`)
    await press(
      page.getByTestId('claims-table').locator('[data-row]').first(),
      page.getByTestId('bench'),
    )
    await page.waitForTimeout(1500)
    expect(await graveViolations(page, 'review desk')).toEqual([])
  })
})
