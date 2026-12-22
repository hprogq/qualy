// Whose clock a server-drawn document reads its times on.
//
// A time read on the device's own zone is said twice: once by the server,
// which does not know the device, and again once the page has taken the html
// over. The browser keeps its zone in a cookie for the next document, so the
// server draws the same wall the reader's clock shows and the first frame
// does not move. Until the browser has said it - a first visit - the server
// draws on UTC and the page settles on the device's zone after taking over.

export const DOCUMENT_ZONE_COOKIE = 'qualy-zone'

/** a zone named in a request, when it is one this host can read; otherwise nothing */
export function readableDocumentZone(zone: string | undefined): string | undefined {
  if (zone === undefined || zone.length === 0 || zone.length > 64) return undefined
  if (!/^[A-Za-z0-9_+\-/]+$/.test(zone)) return undefined
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone
  } catch {
    return undefined
  }
}
