import { afterEach, describe, expect, it, vi } from 'vitest'
import { page as host } from 'vitest/browser'
import { earlyPressesScript } from '../src/rsc/early-presses.ts'
import { lastResortScript, orLastResort } from '../src/rsc/last-resort.ts'

// The page every document brings along for when nothing of the product can be drawn
// (src/rsc/last-resort.ts).
//
// It takes the place of a whole document, so each of these has one of its own: a frame
// holding the html a server sent, in which the scripts run as they do in a page, from
// their text and before anything of react's.

const NUMBER = '2493330c-c85b-488c-a533-a95008204f42'

const frames: HTMLIFrameElement[] = []
afterEach(() => {
  for (const frame of frames.splice(0)) frame.remove()
})

/** a document as it stands before its scripts have come */
const html = async ({
  start = 'Promise.resolve()',
  home,
  numbered = true,
  root = 'data-release="r_1" data-mode="light"',
}: {
  readonly start?: string
  readonly home?: string
  readonly numbered?: boolean
  readonly root?: string
} = {}) => {
  const frame = document.createElement('iframe')
  frame.dataset['testid'] = 'document'
  frame.style.cssText = 'width: 900px; height: 700px; border: 0'
  frames.push(frame)
  const number = numbered ? NUMBER : undefined
  const resort = lastResortScript({ locale: 'zh-CN', number, home })
  const come = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }))
  frame.srcdoc = `<!doctype html><html lang="zh-CN" ${root}><head><title>参评名单 - Qualy</title><style>h1{color:red}</style><script>${earlyPressesScript}(document.documentElement)</script></head><body><h1>参评名单</h1><button>新增</button><script>${resort};${orLastResort(start)}</script></body></html>`
  document.body.append(frame)
  await come
  const page = frame.contentDocument!
  return {
    page,
    window: frame.contentWindow! as Window & typeof globalThis,
    title: () => page.querySelector('h1')?.textContent,
    /** what can be pressed on it */
    ways: () => [...page.querySelectorAll('a, button')].map((one) => one.textContent),
  }
}

describe('the page a document brings along', () => {
  it('is not seen while there is no need for it', async () => {
    const { page, title } = await html()
    expect(title()).toBe('参评名单')
    expect(page.querySelector('[data-qualy-emergency]')).toBeNull()
  })

  it('is put up where the scripts of the page do not come', async () => {
    const { page, title, ways } = await html({
      start: 'Promise.reject(new TypeError("Failed to fetch"))',
      home: '/home',
    })
    // whoever is on their way elsewhere has gone by then
    expect(title()).toBe('参评名单')
    await vi.waitFor(() => expect(title()).toBe('页面加载失败'), { timeout: 3_000 })
    expect(page.title).toBe('页面加载失败 - Qualy')
    expect(ways()).toEqual(['重试', '返回首页'])
    expect(page.querySelector('[data-problem-reference] code')?.textContent).toBe(NUMBER)
    // it is told to whoever does not see it, and nothing is left of the page before
    expect(page.activeElement).toBe(page.querySelector('h1'))
    expect(page.querySelectorAll('style')).toHaveLength(1)
    expect(page.documentElement.lang).toBe('zh-CN')
  })

  it('leads nowhere but here where this is home, and has no number where there was none', async () => {
    const { page, window, ways } = await html({ numbered: false })
    window.qualyLastResort!.show()
    expect(ways()).toEqual(['重试'])
    expect(page.querySelector('[data-problem-reference]')).toBeNull()
  })

  it('keeps the appearance of the page it takes the place of, whatever has become of that', async () => {
    const { page, window } = await html({ root: 'data-release="r_1" data-mode="dark"' })
    const root = page.documentElement
    // the router's own page brings an html of its own
    for (const { name } of [...root.attributes]) root.removeAttribute(name)
    window.qualyLastResort!.show()
    const main = page.querySelector('main')!
    expect(window.getComputedStyle(main).backgroundColor).toBe('oklch(0.17 0.006 80)')
    expect(root.lang).toBe('zh-CN')
  })

  it('answers the first press on it, though the page it was put over kept them', async () => {
    const { page, window } = await html({ home: '/home' })
    const heard: [what: string | null, kept: boolean][] = []
    page.addEventListener('click', (event) => {
      heard.push([(event.target as Element).textContent, event.defaultPrevented])
      event.preventDefault()
    })
    const inside = host.frameLocator(host.getByTestId('document'))
    await inside.getByRole('button', { name: '新增' }).click()
    window.qualyLastResort!.show()
    await inside.getByRole('link', { name: '重试' }).click()
    expect(heard).toEqual([
      ['新增', true],
      ['重试', false],
    ])
  })

  it('stays away from a browser that has been told it cannot run the scripts', async () => {
    const { window, title } = await html({ root: 'data-browser-unsupported' })
    window.qualyLastResort!.show()
    expect(title()).toBe('参评名单')
  })
})
