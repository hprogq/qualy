import { type SheafShape, sheafOnScreen } from '@qualy/ui/sheaf/shape'

/** One-shot visual intent; contains no account or session information. */
export const DOCUMENT_ENTRANCE_KEY = 'qualy.document-entrance'

/** What the next document is told, and reads before its first paint (early-document.ts). */
export interface DocumentEntrance {
  readonly at: number
  /** the address that was asked for; the server may lead on from it */
  readonly target?: string
  /** the page left stood on a sheet of this shape, and the next one comes out of it */
  readonly from?: SheafShape
}

/**
 * The picture of this page goes out over the next one instead of being gone with
 * its first frame. Asked for by the page that is left and by the one that comes
 * (early-document.ts), each time: any other navigation is none of this.
 */
const fadeOver = () => {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync('@view-transition{navigation:auto}')
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
}

/** Carry an in-app identity transition across the deliberately new document. */
export function prepareDocumentEntrance(href?: string): void {
  try {
    const target = href === undefined ? undefined : new URL(href, window.location.href)
    if (target !== undefined && target.origin !== window.location.origin) return
    const from = sheafOnScreen()
    const entrance: DocumentEntrance = {
      at: Date.now(),
      ...(target === undefined ? {} : { target: `${target.pathname}${target.search}` }),
      ...(from === undefined ? {} : { from }),
    }
    sessionStorage.setItem(DOCUMENT_ENTRANCE_KEY, JSON.stringify(entrance))
    if (from !== undefined) fadeOver()
  } catch {}
}
