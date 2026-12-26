import { afterEach, describe, expect, it, vi } from 'vitest'
import { drawnFor, FOLDS, settleWidth, WIDTH_COOKIE } from '@qualy/ui/drawn-width'

// Which window a document is drawn for, and what becomes of one that was
// drawn for another.

const asked = (over: Partial<Parameters<typeof drawnFor>[0]> = {}) =>
  drawnFor({ cookie: undefined, userAgent: null, mobile: null, ...over })

describe('the window a document is drawn for', () => {
  it('is the one the browser last said it has', () => {
    expect(asked({ cookie: '390' })).toEqual({ px: 390, said: true })
    expect(asked({ cookie: '390', mobile: '?0', userAgent: 'Macintosh' }).px).toBe(390)
  })

  it('is told from the browser by its name where it has not said, or said no width', () => {
    const phone = { px: 390, said: false }
    expect(asked({ mobile: '?1' })).toEqual(phone)
    expect(asked({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)' })).toEqual(
      phone,
    )
    expect(asked({ userAgent: 'Mozilla/5.0 (Linux; Android 16; Pixel) Mobile Safari' })).toEqual(
      phone,
    )
    expect(asked({ userAgent: 'Mozilla/5.0 (Linux; Android 16; Tablet) Safari' }).px).toBe(820)
    for (const cookie of [undefined, '', 'wide', '-4', '3.5', '99999999'])
      expect(asked({ cookie, userAgent: 'Macintosh' })).toEqual({ px: 1440, said: false })
  })
})

describe('a document as it arrives', () => {
  afterEach(() => vi.unstubAllGlobals())

  const arrive = (drawn: number | null, now: number, over: { cookies?: boolean } = {}) => {
    const kept = new Map<string, string>()
    let cookies = drawn === null ? '' : `${WIDTH_COOKIE}=${String(drawn)}`
    const reload = vi.fn()
    vi.stubGlobal('window', { innerWidth: now })
    vi.stubGlobal('location', { href: 'http://localhost/rounds', reload })
    vi.stubGlobal('document', {
      get cookie() {
        return cookies
      },
      set cookie(line: string) {
        if (over.cookies !== false) cookies = line.split(';')[0]!
      },
    })
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => kept.set(key, value),
    })
    const marks = new Map<string, string>()
    if (drawn !== null) marks.set('data-width', String(drawn))
    const root = {
      getAttribute: (name: string) => marks.get(name) ?? null,
      setAttribute: (name: string, value: string) => marks.set(name, value),
    } as unknown as HTMLElement
    const settle = () => settleWidth(root, WIDTH_COOKIE, FOLDS)
    return { settle, reload, marks, cookie: () => cookies }
  }

  it('says its width for the next one, and is shown where it was drawn for such a window', () => {
    const page = arrive(1440, 1300)
    expect(page.settle()).toBe(false)
    expect(page.cookie()).toBe('qualy-width=1300')
    expect(page.reload).not.toHaveBeenCalled()
    // nobody had said a width: both layouts came, and there is nothing to draw again
    const first = arrive(null, 390)
    expect(first.settle()).toBe(false)
    expect(first.cookie()).toBe('qualy-width=390')
  })

  it('is drawn again, unseen, where it was drawn for a window on the other side of a fold', () => {
    const page = arrive(1440, 390)
    expect(page.settle()).toBe(true)
    expect(page.reload).toHaveBeenCalledOnce()
    expect(page.marks.has('data-redrawing')).toBe(true)
    // once: were it to come out the same again, it is shown
    expect(page.settle()).toBe(false)
    expect(page.reload).toHaveBeenCalledOnce()
  })

  it('is shown as it is where the browser keeps nothing', () => {
    const page = arrive(1440, 390, { cookies: false })
    expect(page.settle()).toBe(false)
    expect(page.reload).not.toHaveBeenCalled()
  })
})
