import FormulaTemplatesPage from '../src/client/FormulaTemplatesPage.tsx'
import { Effect } from 'effect'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { parametersOf, speakPlain } from './support/language.tsx'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The formulas other people offer: all of them by name beside the page, one to
// be read on it, and one thing to do, which is to start one's own from it.
// Nothing here follows a source, which this product deliberately does not do.

const id = (at: string) => `01920000-0000-7000-8000-0000000000${at}`
const [FIRST, SECOND, OTHER, FORMULA, COPY] = [id('a1'), id('a2'), id('a3'), id('c1'), id('b1')]

// every shape the reader has to render without losing a character: quotes of
// both kinds, comments, numbers, words in Chinese, and the three characters a
// page that built HTML out of this would swallow
const RICH_SOURCE = `# what a batch pays for a place
# a & b < c > d, which is text and not markup

when level is national: give 8
when level is school: refuse "一等奖" 与 '二等奖' ${'$'}{level}
give 2
`

const template = (over: Record<string, unknown> = {}) => ({
  versionId: SECOND,
  functionId: FORMULA,
  functionName: '竞赛加分',
  description: '按获奖等级给分',
  versionNo: 2,
  releaseName: '第二版',
  publishedAt: '2026-02-01T00:00:00.000Z',
  authorUserId: id('d1'),
  authorName: '张老师',
  parameters: parametersOf({
    level: { type: 'string', enum: ['national', 'school'], title: '等级' },
  }),
  sourceStatus: 'active',
  ...over,
})

const another = template({
  versionId: OTHER,
  functionId: id('c2'),
  functionName: '志愿时长',
  description: null,
  releaseName: '初版',
  authorName: null,
})

const detail = (over: Record<string, unknown> = {}) => ({
  ...template(),
  language: 'plain',
  source: 'give 3\n',
  examples: [
    { name: '国家级', input: { level: 'national' }, expected: '8' },
    { name: '校级', input: { level: 'school' }, expected: '2' },
  ],
  releaseNotes: null,
  newestVersionNo: 2,
  versionCount: 2,
  copyCount: 1,
  ...over,
})

const pageOf = (items: readonly unknown[], over: Record<string, unknown> = {}) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 200,
  ...over,
})

let leave = () => {}
beforeAll(() => {
  leave = speakPlain()
})
afterAll(() => leave())
beforeEach(() => page.viewport(1280, 800))
afterEach(() => page.viewport(1280, 800))

const PAGES = [
  { id: 'assessment-formula/templates', path: '/templates' },
  { id: 'assessment-formula/editor', path: '/formulas/:functionId' },
].map((one) => ({ ...one, layout: 'admin' }))

const open = (route = '/templates', client: Record<string, unknown> = {}) =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
      assessmentFormula: {
        listFormulaTemplates: pageOf([template(), another]),
        getFormulaTemplate: ({ params }: { params: { versionId: string } }) =>
          Effect.succeed({
            template: detail(
              params.versionId === FIRST
                ? { versionId: FIRST, versionNo: 1, releaseName: '第一版', source: 'give 1\n' }
                : {},
            ),
          }),
        listFormulaTemplateVersions: pageOf([
          {
            versionId: SECOND,
            versionNo: 2,
            releaseName: '第二版',
            releaseNotes: '校级由 1 分改为 2 分',
            publishedAt: '2026-02-01T00:00:00.000Z',
          },
          {
            versionId: FIRST,
            versionNo: 1,
            releaseName: '第一版',
            releaseNotes: null,
            publishedAt: '2026-01-01T00:00:00.000Z',
          },
        ]),
        listFormulaTemplateCopies: pageOf([
          {
            functionId: COPY,
            name: '学院竞赛加分',
            status: 'active',
            versionNo: 1,
            releaseName: '第一版',
          },
        ]),
        ...client,
      },
    }),
    routes: [
      { path: '/templates', element: <FormulaTemplatesPage /> },
      { path: '/formulas/:functionId', element: <div data-testid="editor">editor</div> },
    ] as never,
    route,
  })

const rows = () => page.getByTestId('template-row')
const contents = () => page.getByRole('navigation', { name: '公式模板' })
/** the lines a reader can copy, without the numbers beside them */
const code = () =>
  [...document.querySelectorAll('[data-testid="template-source"] code')]
    .map((one) => one.textContent ?? '')
    .join('\n')

describe('the formulas other people offer', () => {
  it('stand side by side, and by name with who offers each', async () => {
    await open()
    await expect.element(rows().first()).toMatchTextContent(/竞赛加分.*按获奖等级给分/)
    await expect.element(rows().first()).toMatchTextContent(/张老师.*第二版/)
    await expect.element(contents().getByText('张老师')).toBeVisible()
    // a template does not depend on its author's row
    await expect.element(rows().nth(1)).toMatchTextContent(/志愿时长.*初版/)
  })

  it('open one in place of the table, and come back by the way they went', async () => {
    await open()
    await contents().getByText('竞赛加分').click()
    await expect.element(page.getByTestId('template-source')).toMatchTextContent('give 3')
    expect(addressNow()).toBe(`/templates?template=${SECOND}`)
    await expect.element(page.getByTestId('formula-parameters')).toMatchTextContent('等级')
    await contents().getByText('全部模板').click()
    await expect.element(rows().first()).toBeVisible()
    expect(addressNow()).toBe('/templates')
  })

  it('are looked for by name, and gone through a page at a time', async () => {
    const list = vi.fn(({ query }: { query: Record<string, string> }) =>
      Effect.succeed(
        query['search'] === undefined
          ? pageOf([template()], { total: 460, page: Number(query['page']) })
          : pageOf([another]),
      ),
    )
    await open('/templates?page=2', { listFormulaTemplates: list })
    const pager = page.getByTestId('formula-pager')
    await expect.element(pager).toHaveAttribute('data-page', '2')
    await pager.getByRole('button', { name: '3', exact: true }).click()
    await expect.element(pager).toHaveAttribute('data-page', '3')
    await page.getByRole('searchbox').fill('志愿')
    await expect
      .poll(() => list.mock.lastCall?.[0].query)
      .toEqual({ page: '1', limit: '200', search: '志愿' })
    await expect.element(rows()).toMatchTextContent('志愿时长')
    expect(addressNow()).not.toContain('page=')
    await userEvent.keyboard('{Escape}')
  })

  it('say so when there are none', async () => {
    await open('/templates', { listFormulaTemplates: pageOf([]) })
    await expect.element(page.getByTestId('template-list-empty')).toBeVisible()
  })
})

describe('one of them', () => {
  it('gives the examples of its author, each with what it comes to', async () => {
    await open(`/templates?template=${SECOND}`)
    await page.getByRole('tab', { name: /示例/ }).click()
    const examples = page.getByTestId('template-example')
    await expect.element(examples.first()).toMatchTextContent(/国家级.*8.*等级.*national/)
    expect(examples.elements()).toHaveLength(2)
  })

  it('shows the version that is pressed, and stays the same formula', async () => {
    await open(`/templates?template=${SECOND}`)
    await page.getByRole('tab', { name: /版本/ }).click()
    const versions = page.getByTestId('template-versions').getByRole('button')
    await expect.element(versions.first()).toHaveAttribute('aria-current', 'true')
    await expect.element(versions.first()).toMatchTextContent('校级由 1 分改为 2 分')
    await versions.nth(1).click()
    await expect.poll(code).toBe('give 1')
    expect(addressNow()).toBe(`/templates?template=${FIRST}`)
    // still among its versions, and still the line of the contents
    await expect.element(versions.nth(1)).toHaveAttribute('aria-current', 'true')
    await expect
      .element(contents().getByRole('button', { name: /竞赛加分/ }))
      .toHaveAttribute('aria-current', 'page')
  })

  it('names what this reader has started from it, and that there is a newer version', async () => {
    await open(`/templates?template=${SECOND}`)
    await page.getByRole('tab', { name: /我的副本/ }).click()
    const copies = page.getByTestId('template-copies').getByRole('link')
    await expect.element(copies).toMatchTextContent(/学院竞赛加分.*第一版.*更新的版本/)
    await copies.click()
    await expect.poll(addressNow).toBe(`/formulas/${COPY}`)
  })

  it('becomes a formula of my own, named what I meant to call it', async () => {
    const copied = vi.fn((_: { payload: unknown }) => Effect.succeed({ function: { id: COPY } }))
    await open(`/templates?template=${SECOND}`, { copyFormulaTemplate: copied })
    await page.getByTestId('template-copy').click()
    // prefilled from the source, and the reader's to change
    const name = page.getByRole('textbox', { name: '公式名称' })
    await expect.element(name).toHaveValue('竞赛加分')
    await name.fill('我的竞赛加分')
    await page.getByTestId('template-copy-confirm').click()
    await expect.poll(addressNow).toBe(`/formulas/${COPY}`)
    expect(copied.mock.calls[0]?.[0].payload).toEqual({
      name: '我的竞赛加分',
      description: '按获奖等级给分',
    })
  })

  // A copy the server refused says so under the fields, the way every other
  // form here does, and leaves the reader where they were.
  it('says a refused copy the way every form says a refusal', async () => {
    await open(`/templates?template=${SECOND}`, {
      copyFormulaTemplate: () => Effect.fail(apiError('ASSESSMENT_FORMULA_TEMPLATE_NOT_FOUND')),
    })
    await page.getByTestId('template-copy').click()
    await page.getByTestId('template-copy-confirm').click()
    const refusal = page.getByRole('dialog').getByTestId('feedback')
    await expect.element(refusal).toHaveAttribute('data-tone', 'error')
    expect(addressNow()).toBe(`/templates?template=${SECOND}`)
  })

  it('reads its source out exactly, whatever the highlighter makes of it', async () => {
    await open(`/templates?template=${SECOND}`, {
      getFormulaTemplate: { template: detail({ source: RICH_SOURCE }) },
    })
    await expect.element(page.getByTestId('template-source')).toBeVisible()
    const whole = RICH_SOURCE.replace(/\n$/, '')
    await expect.poll(code).toBe(whole)
    // and once the colour is here, the text is exactly the source still
    await expect
      .poll(
        () => document.querySelectorAll('[data-testid="template-source"] code span[style]').length,
        { timeout: 20_000 },
      )
      .toBeGreaterThan(0)
    expect(code()).toBe(whole)
    // the angle brackets are characters, not elements somebody built
    expect(document.querySelectorAll('[data-testid="template-source"] code div')).toHaveLength(0)
  }, 30_000)
})

describe('in the hand', () => {
  it('they are one list, and one of them a part at a time', async () => {
    await page.viewport(390, 844)
    await open()
    await rows().first().getByRole('button').click()
    await expect.poll(code).toBe('give 3')
    await page.getByRole('tab', { name: /示例/ }).click()
    await expect.element(page.getByTestId('template-example').first()).toBeVisible()
    await page.getByRole('tab', { name: /版本/ }).click()
    await page.getByTestId('template-versions').getByRole('button').nth(1).click()
    await expect.poll(addressNow).toBe(`/templates?template=${FIRST}`)
    // the other version, among the versions still
    await expect
      .element(page.getByTestId('template-versions').getByRole('button').nth(1))
      .toHaveAttribute('aria-current', 'true')
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
  })

  it('keep every page within the narrowest window', async () => {
    await page.viewport(320, 740)
    await open('/templates?page=999', {
      listFormulaTemplates: pageOf([template()], { page: 4, total: 700 }),
    })
    const pager = page.getByTestId('formula-pager')
    await expect.element(pager).toHaveAttribute('data-page', '4')
    for (const button of pager.getByRole('button').elements()) {
      const bounds = button.getBoundingClientRect()
      expect(bounds.left).toBeGreaterThanOrEqual(0)
      expect(bounds.right).toBeLessThanOrEqual(320)
    }
  })
})
