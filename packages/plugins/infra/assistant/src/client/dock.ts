import { queryKeyOf } from '@qualy/web-runtime/query-key'
import type { OpenPage } from '@qualy/web-runtime/open-page'
import type { ManifestPage } from '@qualy/plugin-ui-registry/service'

// How the reader left the panel: open or put away, beside the page or over
// it, how wide, and which conversation was in it.
//
// Kept in a cookie rather than in the browser's storage, so the server draws
// the document with the panel already where the reader left it. Read from
// storage, the panel could only appear after the page had taken the html
// over, and the page beside it narrowed under the reader's eyes.

export const FEATURE = 'assistant.conversation'

export const DOCK_COOKIE = 'qualy-assistant'
/** where the server's reading of the cookie is handed to the first frame */
export const DOCK_KEY = queryKeyOf('assistant', 'dock')

/** a sheet of its own beside the page's, or half a sheet over the foot of it */
export type Form = 'dock' | 'half'
export interface Dock {
  readonly open: boolean
  readonly width: number
  /** what the reader chose; without it, by how much room there is */
  readonly form?: Form | undefined
  /** the corner it rests in while it lies over the page, where that is not the right one */
  readonly side?: 'left' | undefined
  readonly conversation?: string | undefined
}

export const MIN_WIDTH = 360
export const MAX_WIDTH = 640
export const DEFAULT_DOCK: Dock = { open: false, width: 416 }

export const widthOf = (n: number) => Math.round(Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, n)))

/** the dock a cookie header names; the default for anything it cannot read */
export function dockOf(header: string | undefined): Dock {
  const value = (header ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${DOCK_COOKIE}=`))
    ?.slice(DOCK_COOKIE.length + 1)
  const match =
    /^(open|closed)\.(\d{3})(?:\.(dock|half))?(?:\.(left))?(?:\.([0-9a-f-]{36}))?$/.exec(
      value ?? '',
    )
  if (match === null) return DEFAULT_DOCK
  return {
    open: match[1] === 'open',
    width: widthOf(Number(match[2])),
    ...(match[3] ? { form: match[3] as Form } : {}),
    ...(match[4] ? { side: 'left' } : {}),
    ...(match[5] ? { conversation: match[5] } : {}),
  }
}

/** the cookie's value for a dock */
export const dockValue = ({ open, width, form, side, conversation }: Dock) =>
  [open ? 'open' : 'closed', String(widthOf(width)), form, side, conversation]
    .filter(Boolean)
    .join('.')

/** where a conversation's whole thread is kept, for the panel and the server alike */
/** it was deleted, in another window or by its time, and is not one of theirs */
export const isMissing = (error: unknown): boolean => {
  const { _tag, reason } = (error ?? {}) as { readonly _tag?: unknown; readonly reason?: unknown }
  return _tag === 'ASSISTANT_REFUSED' && reason === 'missing'
}
export const threadKey = (id: string) => ['assistant', 'thread', id] as const

/** the page somebody has open, as the server is asked about it */
export const whereOf = (
  pages: readonly Pick<ManifestPage, 'id' | 'object'>[],
  open: OpenPage | undefined,
): { readonly page: string; readonly params: Readonly<Record<string, string>> } | undefined => {
  if (!open) return undefined
  const { id, object } = open
  // one that is opened over a page is named in the query, and not in the path
  const { param, in: at } = pages.find((page) => page.id === id)?.object ?? {}
  return {
    page: id,
    params: { ...open.params, ...(at && param && object ? { [param]: object.id } : {}) },
  }
}
