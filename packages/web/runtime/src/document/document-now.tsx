'use client'
import { createContext, useContext, useEffect, type ReactNode } from 'react'
import { DOCUMENT_ZONE_COOKIE } from './document-zone.ts'
import { useHydrating } from './hydrating.ts'

// What time it is, as a server-drawn document says it
// (docs/adr/0012-rsc-data-mode.md).
//
// A page that says "today" or "3 hours left" from the clock says it twice:
// once in the server's render and once as the browser takes the html over.
// Read from two clocks a moment apart, the two can disagree - a row that was
// today on the server is yesterday in the browser just after midnight - and
// the browser's first frame is then not the html. So that first frame reads
// the moment the server drew the document, and every render after it reads
// the browser's clock, as before. Nothing ticks here: a page that keeps time
// keeps its own timer.

const Rendered = createContext<{ at: number | undefined; zone: string | undefined }>({
  at: undefined,
  zone: undefined,
})

/** the moment the server drew this document, for the clock reads under it */
export function DocumentNow({
  at,
  zone,
  children,
}: {
  at: number | undefined
  /** the zone the server drew device-clock times on; UTC when it did not know */
  zone?: string | undefined
  children: ReactNode
}) {
  // The device names its zone for the next document. Written only when it
  // differs, so an unchanged zone costs no write on every load.
  useEffect(() => {
    let own: string | undefined
    try {
      own = new Intl.DateTimeFormat().resolvedOptions().timeZone
    } catch {
      return
    }
    if (own === undefined || own === zone) return
    document.cookie = `${DOCUMENT_ZONE_COOKIE}=${encodeURIComponent(own)}; path=/; max-age=31536000; samesite=lax`
  }, [zone])
  return <Rendered value={{ at, zone }}>{children}</Rendered>
}

/** when the server drew this document, by its own clock; undefined where none did */
export const useRenderedAt = (): number | undefined => useContext(Rendered).at

/** now, as this render may say it: the server's moment while hydrating, the clock after */
export function useDocumentNow(): number {
  const hydrating = useHydrating()
  const rendered = useContext(Rendered).at
  return hydrating && rendered !== undefined ? rendered : Date.now()
}

/**
 * The zone a time on the reader's own clock is read on in this render: the
 * one the server drew it on while the page takes the html over, the device's
 * own (left unnamed) after. The two are the same once the device has said its
 * zone, so the first frame does not move.
 */
export function useDocumentZone(): string | undefined {
  const hydrating = useHydrating()
  const zone = useContext(Rendered).zone
  return hydrating ? (zone ?? 'UTC') : undefined
}
