import TerminologyPage from '../src/client/TerminologyPage.tsx'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { Effect } from 'effect'
import { later } from '@qualy/testkit/browser'
import { termRef } from '@qualy/settings-contract'
import { useTerm } from '../src/client/terms.ts'
import { TERMS_CONTEXT } from '../src/terms-context.ts'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The terminology screen and the hook every other screen reads through:
// what the tenant said wins, what it left blank falls back, and a save
// carries the version it read and brings the page's words up to date.

const term = termRef('probe/person-id')

const terminology = (override: Record<string, string> = {}, version = 0) => ({
  // what the server answers: the declarations' words, already said
  categories: [{ id: 'probe/people', label: '用户与登录', order: 10 }],
  terms: [
    {
      id: term.id,
      categoryId: 'probe/people',
      label: '人员编号',
      description: '在本机构内识别人员的业务编号',
      seenIn: '用户资料和名单',
      order: 10,
      maxLength: 64,
      defaults: { 'zh-CN': '学工号', 'en-US': 'Student/staff ID' },
      override,
      version,
    },
  ],
})

function Probe() {
  const word = useTerm(term)
  return <span data-testid="word">{word}</span>
}

describe('the tenant word for a term', () => {
  it('is the word the page was opened with', async () => {
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              context: { [TERMS_CONTEXT]: { [term.id]: '统一编号' } },
            }),
        },
      }),
      children: <Probe />,
    })
    await expect.element(page.getByTestId('word')).toHaveTextContent('统一编号')
  })

  it("stands the term's id in where nothing provides the words", async () => {
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
      children: <Probe />,
    })
    await expect.element(page.getByTestId('word')).toHaveTextContent(term.id)
  })
})

const NUMBER = '人员编号'
const field = (language: string) =>
  page.getByRole('region', { name: NUMBER }).getByRole('textbox', { name: new RegExp(language) })
const save = () => page.getByRole('button', { name: '保存', exact: true })

const open = (
  settings: Record<string, unknown>,
  {
    route = '/terms',
    trail = false,
    manifest = vi.fn(() =>
      Effect.succeed({
        ...emptyManifest(),
        ...(trail ? { slots: { 'audit/act-log': [{ id: 'audit/act-log', order: 0 }] } } : {}),
      }),
    ),
  } = {},
) =>
  renderScreen({
    client: fakeClient({ app: { getManifest: manifest }, settings }),
    route,
    path: '/terms',
    children: <TerminologyPage />,
  })

const saved = (version = 3) =>
  vi.fn((_: { params: unknown; payload: unknown }) =>
    Effect.succeed({ id: term.id, override: {}, version }),
  )

describe('the terminology screen', () => {
  beforeEach(() => page.viewport(1280, 800))

  it('has a line to each language before the words are here, where they are going to stand', async () => {
    const terms = later(terminology())
    await open({ getTerminology: terms.read })
    const first = () => {
      const [line] = page.getByText('简体中文').elements()
      return line!.getBoundingClientRect().left
    }
    await expect.element(page.getByText('简体中文').first()).toBeVisible()
    const before = first()
    terms.come()
    await expect.element(field('简体中文')).toBeVisible()
    expect(first()).toBe(before)
  })

  it('waits with as many terms as there are, which every page knows', async () => {
    for (const many of [1, 2]) {
      const terms = later(terminology())
      const words = Object.fromEntries(['a', 'b'].slice(0, many).map((id) => [id, id]))
      const { unmount } = await open(
        { getTerminology: terms.read },
        {
          manifest: vi.fn(() =>
            Effect.succeed({ ...emptyManifest(), context: { [TERMS_CONTEXT]: words } }),
          ),
        },
      )
      await expect.element(page.getByText('简体中文').first()).toBeVisible()
      expect(page.getByText('简体中文').elements()).toHaveLength(many)
      expect(page.getByText('English').elements()).toHaveLength(many)
      await unmount()
    }
  })

  it("has a line to each language, with the product's own word beside it", async () => {
    await open({ getTerminology: () => Effect.succeed(terminology({ 'zh-CN': '工号' }, 1)) })
    await expect.element(field('简体中文')).toHaveValue('工号')
    await expect.element(field('English')).toHaveAttribute('placeholder', 'Student/staff ID')
    const lines = page.getByTestId('term').element().querySelectorAll('label')
    const tops = [...lines].map((line) => line.getBoundingClientRect().top)
    expect(tops).toHaveLength(2)
    expect(tops[1]).toBeGreaterThan(tops[0]! + 30)
    await expect.element(page.getByTestId('term')).toMatchTextContent(/显示位置：用户资料和名单/)
    // nothing is changed: there is nothing to save
    expect(save().elements()).toHaveLength(0)
  })

  it('saves what was typed under the version it read, and lets the other pages know', async () => {
    const put = saved()
    const manifest = vi.fn(() => Effect.succeed(emptyManifest()))
    await open(
      { getTerminology: () => Effect.succeed(terminology({}, 2)), putTerm: put },
      { manifest: manifest },
    )
    await field('简体中文').fill('统一编号')
    await field('English').fill('ID')
    await expect.element(page.getByRole('status')).toMatchTextContent('2 处修改未保存')
    const asked = manifest.mock.calls.length
    await save().click()
    await vi.waitFor(() => expect(put).toHaveBeenCalledOnce())
    // and the words every other screen reads come again with the manifest
    await vi.waitFor(() => expect(manifest.mock.calls.length).toBeGreaterThan(asked))
    expect(put.mock.calls[0]![0]).toEqual({
      params: { namespace: 'probe', name: 'person-id' },
      payload: { version: 2, override: { 'zh-CN': '统一编号', 'en-US': 'ID' } },
    })
    await expect.poll(() => save().elements().length).toBe(0)
  })

  it("goes back to the product's own words, or to what was saved", async () => {
    const put = saved()
    await open({
      getTerminology: () => Effect.succeed(terminology({ 'zh-CN': '工号' }, 1)),
      putTerm: put,
    })
    await field('简体中文').fill('编号')
    await page.getByRole('button', { name: '放弃修改' }).click()
    await expect.element(field('简体中文')).toHaveValue('工号')
    await page.getByRole('button', { name: '恢复默认' }).click()
    await expect.element(field('简体中文')).toHaveValue('')
    await save().click()
    await vi.waitFor(() =>
      expect(put.mock.calls[0]?.[0]).toMatchObject({
        payload: { version: 1, override: { 'zh-CN': '', 'en-US': '' } },
      }),
    )
  })

  it('keeps the edited word and explains a concurrent change', async () => {
    const read = vi.fn(() => Effect.succeed(terminology({}, 2)))
    await open({
      getTerminology: read,
      putTerm: () => Effect.fail(apiError('SETTING_VERSION_CONFLICT')),
    })
    await field('简体中文').fill('保留我的修改')
    await save().click()
    await expect.element(page.getByText(/已被其他人修改/)).toBeVisible()
    await expect.element(field('简体中文')).toHaveValue('保留我的修改')
    await vi.waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(1))
  })

  it('tells what was changed before to whoever may read the trail', async () => {
    const settings = { getTerminology: () => Effect.succeed(terminology()) }
    const screen = await open(settings)
    await expect.element(field('简体中文')).toBeVisible()
    expect(page.getByText('变更记录').elements()).toHaveLength(0)
    await screen.unmount()
    await open(settings, { trail: true })
    await page
      .getByRole('navigation', { name: '术语库' })
      .getByRole('button', { name: '变更记录' })
      .click()
    await expect.poll(addressNow).toBe('/terms?view=log')
  })

  // Words that could not be read said the server's sentence and a retry,
  // whatever the reason; ones the reader may not read are not worth a retry,
  // and the answer is a pane under the page's own title.
  it('says words the reader may not read as that, with no retry', async () => {
    await open({ getTerminology: () => Effect.fail(apiError('ACCESS_DENIED')) })
    const state = page.getByTestId('terminology-page').getByResourceState()
    await expect.element(state).toHaveAttribute('data-state', 'denied')
    await expect.element(state.getByRole('heading', { level: 2 })).toBeVisible()
    expect(state.getByRole('button', { name: '重试' }).elements()).toHaveLength(0)
  })
})

it('is written in the hand as it is at a desk, within the window', async () => {
  await page.viewport(390, 844)
  const put = saved()
  await open({ getTerminology: () => Effect.succeed(terminology({}, 2)), putTerm: put })
  await field('简体中文').fill('统一编号')
  await expect.element(page.getByTestId('term')).toMatchTextContent(/默认用词：学工号/)
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
  await save().click()
  await vi.waitFor(() => expect(put).toHaveBeenCalledOnce())
  await page.viewport(1280, 800)
})

it('stands the terms under what they belong to where the contents are not beside them', async () => {
  const { categories, terms } = terminology()
  const two = {
    categories: [...categories, { id: 'probe/units', label: '组织', order: 20 }],
    terms: [...terms, { ...terms[0]!, id: 'probe/unit', categoryId: 'probe/units', label: '单位' }],
  }
  await page.viewport(390, 844)
  await open({ getTerminology: () => Effect.succeed(two) })
  const headings = () =>
    page
      .getByTestId('terminology-page')
      .getByRole('heading', { level: 2 })
      .elements()
      .map((one) => one.textContent)
  await expect.poll(headings).toEqual(['用户与登录', '组织'])
  // a desk has their names in the contents
  await page.viewport(1280, 800)
  await expect.poll(headings).toEqual([])
})
