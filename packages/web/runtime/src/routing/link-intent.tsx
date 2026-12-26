import { useEffect } from 'react'
import { askEarly } from './early-pages.ts'

/** how long a pointer rests on a link before its page is asked for */
const REST_MS = 60

/** the address a link leads to, for one the router would follow */
const leadsTo = (target: EventTarget | null): string | undefined => {
  if (!(target instanceof Element)) return undefined
  const link = target.closest<HTMLAnchorElement>('a[href]')
  if (link === null || link.hasAttribute('download')) return undefined
  if (link.target !== '' && link.target !== '_self') return undefined
  return link.href
}

/**
 * Hears where a reader is about to go, for every link there is: a pointer at
 * rest on one, the focus on one, and the press itself, which comes a moment
 * before the click - all there is of it on a touch screen.
 */
export function LinkIntent() {
  useEffect(() => {
    const sparing =
      (navigator as { connection?: { readonly saveData?: boolean } }).connection?.saveData === true
    let timer: ReturnType<typeof setTimeout> | undefined
    let over: string | undefined
    const rest = (event: Event) => {
      const href = leadsTo(event.target)
      if (href === over) return
      over = href
      clearTimeout(timer)
      if (href !== undefined) timer = setTimeout(() => askEarly(href), REST_MS)
    }
    const press = (event: PointerEvent) => {
      if (event.button !== 0) return
      const href = leadsTo(event.target)
      if (href !== undefined) askEarly(href)
    }
    const passive = { capture: true, passive: true } as const
    if (!sparing) {
      document.addEventListener('mouseover', rest, passive)
      document.addEventListener('focusin', rest, passive)
    }
    document.addEventListener('pointerdown', press, passive)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('mouseover', rest, passive)
      document.removeEventListener('focusin', rest, passive)
      document.removeEventListener('pointerdown', press, passive)
    }
  }, [])
  return null
}
