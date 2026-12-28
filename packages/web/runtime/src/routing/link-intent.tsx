import { useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigation, useNavigationType } from 'react-router'
import { askEarly } from './early-pages.ts'
import { arrived, keepPlaces } from './places.ts'
import { pageShown } from './revisit.ts'
import { walked } from './trail.ts'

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

/** whether that is where the reader stands: the same page, showing the same thing of itself */
const isHere = (href: string): boolean => {
  const { pathname, search, hash, origin } = new URL(href)
  const here = window.location
  return origin === here.origin && pathname === here.pathname && search === here.search && !hash
}

/**
 * Hears where a reader is about to go, for every link there is: a pointer at
 * rest on one, the focus on one, and the press itself, which comes a moment
 * before the click - all there is of it on a touch screen.
 *
 * A link to where they are leads nowhere. The rail's own item for the page
 * that is open is one, and the router takes the press for a page asked for
 * again: everything on it was read and drawn anew under the reader's eyes.
 * Not while another page is on its way: pressed then, it is where they want to
 * stay after all, and the one on its way is let go of. Left alone, it was the
 * last but one of a few quick presses that decided where they ended up.
 *
 * It stands in the document through all of its pages, and so also says which of
 * them is on screen (revisit.ts), by which addresses the reader came (trail.ts) and
 * how far down each of them they were (places.ts).
 */
export function LinkIntent() {
  const { pathname, search, key } = useLocation()
  const how = useNavigationType()
  useLayoutEffect(() => pageShown(pathname), [pathname])
  useLayoutEffect(() => {
    walked(how, key, pathname + search)
    arrived(how, key, pathname)
  }, [how, key, pathname, search])
  useEffect(keepPlaces, [])
  const leaving = useNavigation().state !== 'idle'
  const going = useRef(false)
  useLayoutEffect(() => {
    going.current = leaving
  }, [leaving])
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
      if (href !== undefined && !isHere(href))
        timer = setTimeout(() => askEarly(href, false), REST_MS)
    }
    const press = (event: PointerEvent) => {
      if (event.button !== 0) return
      const href = leadsTo(event.target)
      // a finger brings a pointer to rest and a focus after it, on what it has
      // pressed already: the page asked for by then would be asked for twice
      clearTimeout(timer)
      over = href
      if (href !== undefined && !isHere(href)) askEarly(href, true)
    }
    const stay = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return
      const href = leadsTo(event.target)
      // whoever else hears the press - a drawer that closes on it - still does
      if (href !== undefined && isHere(href) && !going.current) event.preventDefault()
    }
    const passive = { capture: true, passive: true } as const
    if (!sparing) {
      document.addEventListener('mouseover', rest, passive)
      document.addEventListener('focusin', rest, passive)
    }
    document.addEventListener('pointerdown', press, passive)
    document.addEventListener('click', stay, { capture: true })
    return () => {
      clearTimeout(timer)
      document.removeEventListener('mouseover', rest, passive)
      document.removeEventListener('focusin', rest, passive)
      document.removeEventListener('pointerdown', press, passive)
      document.removeEventListener('click', stay, { capture: true })
    }
  }, [])
  return null
}
