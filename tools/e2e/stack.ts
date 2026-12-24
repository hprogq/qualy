import fs from 'node:fs'
import path from 'node:path'
import type { Page } from 'playwright'

// The deployment e2e-stack.ts started and the way into it, with nothing of
// the test runner in it: the journeys use it through support.ts, and the
// Lighthouse runner (tools/quality/lighthouse.ts) signs in with it too.

const repoRoot = path.resolve(import.meta.dirname, '../..')

interface Stack {
  readonly base: string
  readonly release: string
  /** the selection in its review, which the journeys walk */
  readonly round: string
  /** the student a visitor signs in as, as others read them */
  readonly student: { readonly displayName: string; readonly businessNo: string }
  readonly accounts: Record<string, { readonly email: string; readonly password: string }>
}

export const stack: Stack = (() => {
  const file = path.join(repoRoot, '.qualy/e2e/stack.json')
  if (!fs.existsSync(file)) {
    throw new Error(
      'no .qualy/e2e/stack.json: start the deployment with node tools/quality/e2e-stack.ts up',
    )
  }
  return JSON.parse(fs.readFileSync(file, 'utf8')) as Stack
})()

export type Account = 'admin' | 'student' | 'classLead' | 'counsellor' | 'lead'

/**
 * Fills in and sends the sign-in form on the sign-in page the browser is on,
 * and leaves what happens next to the caller.
 */
export const submitSignIn = async (page: Page, who: Account) => {
  const account = stack.accounts[who]
  if (account === undefined) throw new Error(`the stack has no ${who} account`)
  // the ways in may be listed first, on a narrow screen always; the list is
  // drawn by the server, and a press before the page has taken it over is lost
  const byPassword = page.getByRole('button', { name: '邮箱密码' })
  const email = page.getByLabel('邮箱', { exact: true })
  await email.or(byPassword).first().waitFor()
  for (let press = 0; press < 15 && !(await email.isVisible()); press += 1) {
    await byPassword.click({ timeout: 2_000 }).catch(() => {})
    await email.waitFor({ timeout: 2_000 }).catch(() => {})
  }
  await email.fill(account.email)
  await page.getByLabel('密码', { exact: true }).fill(account.password)
  await page.getByRole('button', { name: '登录', exact: true }).click()
}

/**
 * Signs in with an email and password, as a person does on the sign-in page -
 * from the front door, or (`here`) on the sign-in page the browser was
 * already sent to.
 */
export const signIn = async (page: Page, who: Account, options: { here?: boolean } = {}) => {
  if (options.here !== true) await page.goto('/')
  await submitSignIn(page, who)
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 60_000 })
}
