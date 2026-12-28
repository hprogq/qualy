import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { renderToString } from 'react-dom/server'
import { hydrateRoot } from 'react-dom/client'
import { ThemeProvider, useTheme } from '@qualy/web-runtime'
import { THEME_COOKIE, THEME_KEY, themeChoiceOf } from '@qualy/web-runtime/theme-choice'
import { prepareDocument } from '../src/rsc/early-document.ts'

// The appearance somebody chose, in a document a server drew: what says which of them
// was chosen says so in the html, and goes on saying it as the page takes over.

const told = () =>
  document.cookie
    .split('; ')
    .find((part) => part.startsWith(`${THEME_COOKIE}=`))
    ?.slice(THEME_COOKIE.length + 1)
const forget = () => {
  localStorage.removeItem(THEME_KEY)
  document.cookie = `${THEME_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`
}
beforeEach(forget)
afterEach(forget)

describe('what the browser says of it to the server', () => {
  /** the first script of a page, over an element of its own */
  const begin = () =>
    prepareDocument(document.createElement('html'), undefined, undefined, THEME_COOKIE)

  it('is said by the first script of a page, for whoever chose before it was asked', () => {
    localStorage.setItem(THEME_KEY, 'dark')
    begin()
    expect(told()).toBe('dark')
    localStorage.setItem(THEME_KEY, 'light')
    begin()
    expect(told()).toBe('light')
  })

  it('is taken back where the browser has forgotten it, and not said where nobody chose', () => {
    begin()
    expect(told()).toBeUndefined()
    document.cookie = `${THEME_COOKIE}=dark; Path=/; SameSite=Lax`
    begin()
    expect(told()).toBe('system')
  })

  it('is one of three things, whatever a cookie holds', () => {
    expect(['light', 'dark', 'system', 'blue', '', undefined].map(themeChoiceOf)).toEqual([
      'light',
      'dark',
      'system',
      'system',
      'system',
      'system',
    ])
  })
})

describe('a document drawn for the choice', () => {
  const seen: string[] = []
  function Choice() {
    const { choice, resolved, setChoice } = useTheme()
    seen.push(`${choice}/${resolved}`)
    return (
      <button type="button" onClick={() => setChoice('light')}>
        {choice}
      </button>
    )
  }

  it('shows it from the html on, and never another', async () => {
    localStorage.setItem(THEME_KEY, 'dark')
    const page = (
      <ThemeProvider drawn="dark">
        <Choice />
      </ThemeProvider>
    )
    const host = document.createElement('div')
    document.body.append(host)
    host.innerHTML = renderToString(page)
    expect(host.textContent).toBe('dark')
    seen.length = 0
    const errors: unknown[] = []
    const root = hydrateRoot(host, page, { onRecoverableError: (error) => errors.push(error) })
    try {
      await expect.poll(() => document.documentElement.dataset['mode']).toBe('dark')
      expect([...new Set(seen)]).toEqual(['dark/dark'])
      expect(errors).toEqual([])
      // and the next one is drawn for what is chosen now
      host.querySelector('button')!.click()
      await expect.poll(() => host.textContent).toBe('light')
      expect(told()).toBe('light')
    } finally {
      root.unmount()
      host.remove()
      document.documentElement.classList.remove('dark')
    }
  })
})
