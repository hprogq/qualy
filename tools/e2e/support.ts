import fs from 'node:fs'
import path from 'node:path'
import {
  chromium,
  devices,
  webkit,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Locator,
  type Page,
} from 'playwright'
import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest'
import { stack } from './stack.ts'

// What every journey shares: the deployment e2e-stack.ts started, one browser
// per file, a fresh context per journey, and - when a journey fails - its
// trace, a screenshot, and the console and network as they happened, under
// .qualy/e2e/artifacts/<journey>/. A journey drives the product the way a
// person does; nothing here reaches past the browser.

const artifacts = path.resolve(import.meta.dirname, '../../.qualy/e2e/artifacts')

export { signIn, stack, submitSignIn, type Account } from './stack.ts'

/** a phone, as the product's phone layout is meant for */
export const PHONE = devices['iPhone 13']

/**
 * A browser for this file and a context per journey, with its evidence kept
 * when the journey fails. `engine` is WebKit for a phone: the phone layout's
 * users are on Safari.
 */
export const browsing = (
  options: {
    engine?: 'chromium' | 'webkit'
    device?: typeof PHONE
    context?: BrowserContextOptions
  } = {},
) => {
  let browser: Browser
  let context: BrowserContext
  const logs: string[] = []
  const state = { page: undefined as Page | undefined }

  beforeAll(async () => {
    browser = await (options.engine === 'webkit' ? webkit : chromium).launch()
  })
  afterAll(async () => {
    await browser.close()
  })
  beforeEach(async () => {
    logs.length = 0
    context = await browser.newContext({
      baseURL: stack.base,
      locale: 'zh-CN',
      // the local edge's certificate is its own
      ignoreHTTPSErrors: true,
      ...options.device,
      ...options.context,
    })
    await context.tracing.start({ screenshots: true, snapshots: true })
    const page = await context.newPage()
    page.on('console', (message) => logs.push(`console ${message.type()}: ${message.text()}`))
    page.on('response', (response) => {
      if (new URL(response.url()).pathname.startsWith('/api/')) {
        logs.push(`${String(response.status())} ${response.request().method()} ${response.url()}`)
      }
    })
    page.on('requestfailed', (request) =>
      logs.push(
        `failed ${request.method()} ${request.url()}: ${request.failure()?.errorText ?? ''}`,
      ),
    )
    state.page = page
  })
  // here and not in a hook of the failure: those run once this has closed the page
  afterEach(async ({ task }) => {
    if (task.result?.state === 'fail') {
      const dir = path.join(artifacts, task.name.replace(/[^\w一-龥-]+/g, '-'))
      fs.mkdirSync(dir, { recursive: true })
      await state
        .page!.screenshot({ path: path.join(dir, 'screen.png'), fullPage: true })
        .catch(() => {})
      await context.tracing.stop({ path: path.join(dir, 'trace.zip') }).catch(() => {})
      fs.writeFileSync(path.join(dir, 'log.txt'), `${logs.join('\n')}\n`)
    }
    await context.tracing.stop().catch(() => {})
    await context.close()
  })
  return {
    /** the page of the journey now running */
    page: (): Page =>
      state.page ??
      (() => {
        throw new Error('no page outside a journey')
      })(),
  }
}

/**
 * Presses something and waits for what it brings, pressing again while it has
 * not: a page the server drew is there before it answers, and a press in
 * between is lost. For presses that may be repeated, as a person would.
 */
export const press = async (target: Locator, brings: Locator) => {
  for (let time = 0; time < 15 && !(await brings.first().isVisible()); time += 1) {
    await target.click({ timeout: 2_000 }).catch(() => {})
    await brings
      .first()
      .waitFor({ timeout: 2_000 })
      .catch(() => {})
  }
  await brings.first().waitFor()
}

/** opens one question of the round on the page its claims are filed on */
export const openQuestion = async (page: Page, title: string) => {
  await page.goto(`/assessment/batches/${stack.round}/my-entries`)
  await press(
    page
      .getByRole('navigation', { name: '申报目录' })
      .getByRole('button', { name: title, exact: true }),
    page
      .getByRole('region', { name: title, exact: true })
      .getByRole('heading', { name: title, exact: true }),
  )
}

/** the claims listed on the page they are filed on */
export const claims = (page: Page) => page.getByTestId('mine-body').locator('[data-claim]')

/** opens the demonstration's student in the reviewer's list of people, found by their number */
export const openStudentInQueue = async (page: Page) => {
  await page.goto(`/assessment/batches/${stack.round}/reviews?view=person`)
  const { businessNo } = stack.student
  const rows = page.getByTestId('queue-index-row')
  const student = rows.filter({ hasText: businessNo })
  const search = page.getByPlaceholder('查找姓名或学号').filter({ visible: true })
  await rows.first().waitFor()
  for (let time = 0; time < 15 && (await rows.count()) !== 1; time += 1) {
    await search.fill('')
    await search.fill(businessNo)
    await page.waitForTimeout(500)
  }
  const chosen = student.and(page.locator('[aria-current]'))
  await press(student, chosen)
  // the claims beside it are the student's alone once there are as many as it says
  const claims = Number(await chosen.getAttribute('data-count'))
  await expect
    .poll(() => page.getByTestId('inbox-row').filter({ visible: true }).count(), {
      timeout: 20_000,
    })
    .toBe(claims)
}
