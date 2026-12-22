import { queryKeyOf } from '@qualy/web-runtime/query-key'

// How the reader left the panel: open or put away, and how wide.
//
// Kept in a cookie rather than in the browser's storage, so the server draws
// the document with the panel already where the reader left it. Read from
// storage, the panel could only appear after the page had taken the html
// over, and the page beside it narrowed under the reader's eyes.

export const FEATURE = 'assistant.conversation'

export const DOCK_COOKIE = 'qualy-assistant'
/** where the server's reading of the cookie is handed to the first frame */
export const DOCK_KEY = queryKeyOf('assistant', 'dock')

export interface Dock {
  readonly open: boolean
  readonly width: number
}

export const MIN_WIDTH = 360
export const MAX_WIDTH = 640
export const DEFAULT_DOCK: Dock = { open: false, width: 400 }

export const widthOf = (n: number) => Math.round(Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, n)))

/** the dock a cookie header names; the default for anything it cannot read */
export function dockOf(header: string | undefined): Dock {
  const value = (header ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${DOCK_COOKIE}=`))
    ?.slice(DOCK_COOKIE.length + 1)
  const match = /^(open|closed)\.(\d{3})$/.exec(value ?? '')
  if (match === null) return DEFAULT_DOCK
  return { open: match[1] === 'open', width: widthOf(Number(match[2])) }
}

export function keepDock(dock: Dock) {
  const secure = location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${DOCK_COOKIE}=${dock.open ? 'open' : 'closed'}.${String(widthOf(dock.width))}; Path=/; SameSite=Lax; Max-Age=31536000${secure}`
}
