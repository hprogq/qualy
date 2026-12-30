/** The parser-blocking document setup. This function must not close over imports. */
export function prepareDocument(
  root: HTMLElement,
  entranceKey?: string,
  notice?: readonly [plain: string, secure: string, channel: string, storageKey: string],
  themeCookie?: string,
): boolean {
  if (
    !('noModule' in document.createElement('script')) ||
    !window.fetch ||
    !window.AbortController ||
    !window.ReadableStream ||
    !window.TextDecoder ||
    !window.URL ||
    !Object.hasOwn ||
    !window.CSS ||
    !CSS.supports ||
    !CSS.supports('--qualy', '0')
  ) {
    root.setAttribute('data-browser-unsupported', '')
    return false
  }
  // The old page knows this is an in-app sign-in/out transition. Read its
  // visual intent before first paint; hydration keeps the same visible HTML.
  try {
    if (entranceKey !== undefined) {
      const raw = sessionStorage.getItem(entranceKey)
      sessionStorage.removeItem(entranceKey)
      if (raw !== null) {
        const intent = JSON.parse(raw)
        const age = Date.now() - intent.at
        // asked for by its address, or led to from there: home is where the server
        // says it is, and whoever has something to answer first is sent to that
        const visit = performance.getEntriesByType('navigation')[0]
        const led = visit instanceof PerformanceNavigationTiming && visit.redirectCount > 0
        if (
          typeof intent.at === 'number' &&
          age >= 0 &&
          age < 600_000 &&
          (intent.target === undefined ||
            led ||
            intent.target === `${location.pathname}${location.search}`)
        ) {
          const from = intent.from === 'narrow' || intent.from === 'wide' ? intent.from : ''
          root.setAttribute('data-document-entrance', from)
          // the page that was left goes out over this one (entrance.ts)
          if (from !== '') {
            const sheet = new CSSStyleSheet()
            sheet.replaceSync('@view-transition{navigation:auto}')
            document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
          }
        }
      }
    }
  } catch {}
  let choice: string | null = null
  try {
    choice = localStorage.getItem('qualy.theme')
  } catch {}
  const dark =
    choice === 'dark' || (choice !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
  root.setAttribute('data-mode', dark ? 'dark' : 'light')
  root.setAttribute('data-mantine-color-scheme', dark ? 'dark' : 'light')
  if (dark) root.classList.add('dark')
  root.style.colorScheme = dark ? 'dark' : 'light'
  // The server draws the next document by what was chosen (theme-choice.ts). What it
  // was told goes with the storage: chosen before it was asked, or cleared since.
  if (themeCookie !== undefined)
    try {
      const said = document.cookie.split('; ').find((part) => part.startsWith(`${themeCookie}=`))
      const now = `${themeCookie}=${choice === 'light' || choice === 'dark' ? choice : 'system'}`
      if (said === undefined ? !now.endsWith('=system') : said !== now)
        document.cookie = `${now}; Path=/; Max-Age=31536000; SameSite=Lax`
    } catch {}
  // An external sign-in ended in an HTTP redirect. Tell existing documents
  // before hydration, without placing an identity or credential in the hint.
  if (notice !== undefined)
    try {
      const [plain, secure, channelName, storageKey] = notice
      const names = document.cookie.split(';').map((part) => part.trim().split('=')[0])
      const found = [plain, secure].filter((name) => names.includes(name))
      for (const name of found)
        document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax${name === secure ? '; Secure' : ''}`
      if (found.length > 0) {
        const stamp = `${Date.now()}:${Math.random().toString(36).slice(2)}`
        try {
          localStorage.setItem(storageKey, stamp)
        } catch {}
        if (typeof BroadcastChannel !== 'undefined') {
          const channel = new BroadcastChannel(channelName)
          channel.postMessage({ type: 'external-changed', stamp })
          channel.close()
        }
      }
    } catch {}
  // Login-provider images can complete before their React component is
  // hydrated. Record their state without running or inlining uploaded SVG.
  const imageFinished = (event: Event) => {
    const image = event.target
    if (!(image instanceof HTMLImageElement) || !image.hasAttribute('data-login-glyph-image'))
      return
    const glyph = image.parentElement
    if (glyph?.hasAttribute('data-login-glyph-state')) {
      glyph.setAttribute('data-login-glyph-state', event.type === 'load' ? 'loaded' : 'error')
    }
  }
  root.addEventListener('load', imageFinished, true)
  root.addEventListener('error', imageFinished, true)
  return true
}

export const earlyDocumentScript = prepareDocument.toString()
