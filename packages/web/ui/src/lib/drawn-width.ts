// How wide the window is that a server draws a document for
// (docs/adr/0012-rsc-data-mode.md).
//
// Where a phone and a desk want different trees, somebody has to choose
// before there is a window to measure. So a browser keeps its width in a
// cookie, as it keeps its time zone, and the next document is drawn for it:
// one layout, the right one, in the first frame. A browser that has not said
// is told from what it calls itself, and gets both layouts with the
// stylesheet to choose between them (components/at-width.tsx).
//
// Free of React: the server reads a request with it, and the script that
// runs before the first paint is built from it.

export const WIDTH_COOKIE = 'qualy-width'

/** every width a layout folds at; a window that crosses one is another window */
export const FOLDS = [480, 560, 600, 640, 768, 1024, 1200, 1280] as const

export interface DrawnFor {
  readonly px: number
  /** the browser said so itself; otherwise it is a guess from its name */
  readonly said: boolean
}

/** a phone, a tablet and a desk, for a browser that has not said its width */
const GUESSED = { phone: 390, tablet: 820, desk: 1440 } as const

/** the width a request is drawn for */
export const drawnFor = (asked: {
  readonly cookie: string | undefined
  readonly userAgent: string | null
  /** `sec-ch-ua-mobile`, where the browser sends one */
  readonly mobile: string | null
}): DrawnFor => {
  const said = asked.cookie === undefined ? NaN : Number(asked.cookie)
  if (Number.isInteger(said) && said >= 200 && said <= 20_000) return { px: said, said: true }
  const name = asked.userAgent ?? ''
  const px =
    asked.mobile === '?1' || /iPhone|iPod|Android.*Mobile|Mobile.*Firefox/.test(name)
      ? GUESSED.phone
      : /iPad|Android/.test(name)
        ? GUESSED.tablet
        : GUESSED.desk
  return { px, said: false }
}

/**
 * Before the first paint: says the width for the next document, and has this
 * one drawn again where it was drawn for a window on the other side of a
 * fold - another window of the same browser was the last to say. Once for a
 * width and an address, however they come out. True when the page is about
 * to be replaced, and nothing of it is to be shown.
 *
 * Runs as text, before any module: it must not close over anything.
 */
export function settleWidth(root: HTMLElement, cookie: string, folds: readonly number[]): boolean {
  const now = window.innerWidth
  if (!(now > 0)) return false
  const drawn = Number(root.getAttribute('data-width') ?? NaN)
  if (drawn !== now) document.cookie = `${cookie}=${now}; Path=/; Max-Age=31536000; SameSite=Lax`
  if (!(drawn > 0) || !folds.some((fold) => drawn < fold !== now < fold)) return false
  try {
    const mark = `${now} ${location.href}`
    if (sessionStorage.getItem(cookie) === mark) return false
    if (!document.cookie.split('; ').includes(`${cookie}=${now}`)) return false
    sessionStorage.setItem(cookie, mark)
  } catch {
    return false
  }
  root.setAttribute('data-redrawing', '')
  location.reload()
  return true
}

/** goes on saying it for as long as the page is open, and stops when told to */
export const keepSayingWidth = (): (() => void) => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const resized = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      document.cookie = `${WIDTH_COOKIE}=${String(window.innerWidth)}; Path=/; Max-Age=31536000; SameSite=Lax`
    }, 150)
  }
  window.addEventListener('resize', resized)
  return () => {
    clearTimeout(timer)
    window.removeEventListener('resize', resized)
  }
}

/** the same, as a line of the document's first script */
export const settleWidthScript = `(${settleWidth.toString()})(root,${JSON.stringify(WIDTH_COOKIE)},${JSON.stringify(FOLDS)})`
