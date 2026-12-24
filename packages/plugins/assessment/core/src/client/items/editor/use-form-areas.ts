import { useCallback, useEffect, useRef, type RefObject } from 'react'

import { areaOf, type EditorArea, type EditorProblem } from './draft/problem.ts'

// Which part of a question's form is being read, and going to one.
//
// The form is one page of parts, so the list beside it can only say which
// part is in view by watching the form scroll. A part taken there by a press
// is the current one from the press on, even near the foot of the form,
// where a short last part never reaches the top.

/** how far under the top a part may start and still be the one being read */
const READING_LINE = 72
/** longer than the browser takes to glide anywhere in a form */
const GLIDE_MS = 700
/** what is left above a part once it has been gone to */
const HEADROOM = 16

/** how far down the form stands, and how it is laid out while it does */
interface Stand {
  readonly top: number
  /** how far it can scroll at all */
  readonly room: number
  /** where in it the part begins */
  readonly seat: number
}

/** the place in the form a reader was taken to */
interface Stop {
  readonly element: HTMLElement
  readonly at: 'start' | 'center'
  readonly area: EditorArea
  /** until when a glide there may still be under way */
  readonly until: number
  /** how the form stood on getting there, or null on the way */
  stood: Stand | null
}

const standOf = (port: HTMLElement, element: HTMLElement): Stand => ({
  top: port.scrollTop,
  room: port.scrollHeight - port.clientHeight,
  seat: port.scrollTop + element.getBoundingClientRect().top - port.getBoundingClientRect().top,
})

/** how far down the form stands once it was taken there, within what it can scroll */
const topOf = (port: HTMLElement, { element, at }: Pick<Stop, 'element' | 'at'>): number => {
  const box = element.getBoundingClientRect()
  const room = port.getBoundingClientRect()
  const lead = at === 'start' ? HEADROOM : Math.max(HEADROOM, (room.height - box.height) / 2)
  const wanted = port.scrollTop + box.top - room.top - lead
  return Math.min(Math.max(0, wanted), port.scrollHeight - port.clientHeight)
}

/** the same place, but for what a browser rounds */
const near = (one: number, other: number) => Math.abs(one - other) <= 2

/**
 * Whether the reader is where they were left. A form that grew or shrank may
 * have been moved along by the browser itself, which keeps in place what is
 * on the screen; only a form that moved and is laid out as before was moved
 * by somebody.
 */
const isLeft = (now: Stand, before: Stand): boolean =>
  near(now.top, before.top) || !near(now.room, before.room) || !near(now.seat, before.seat)

const stillness = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** the control a row is changed by, for a problem that is about the row itself */
const CONTROL =
  '[aria-invalid="true"], input:not([disabled]), textarea:not([disabled]), button:not([disabled])'

const seatOfProblem = (port: HTMLElement, problem: EditorProblem): HTMLElement | null => {
  const { entity, block } = problem
  const rowOf = (selector: string) => port.querySelector<HTMLElement>(selector)
  const row =
    entity?.kind === 'parameter'
      ? rowOf(`[data-parameter-row="${CSS.escape(entity.parameter)}"]`)
      : entity?.kind === 'recognition'
        ? rowOf(`[data-parameter-row][data-handle="${CSS.escape(entity.handle)}"]`)
        : entity?.kind === 'field'
          ? rowOf(`[data-field-key="${CSS.escape(entity.key)}"]`)
          : entity?.kind === 'stage'
            ? rowOf(`[data-stage-key="${CSS.escape(entity.key)}"]`)
            : null
  return row ?? rowOf(`[data-block="${block}"]`) ?? rowOf(`[data-area="${areaOf(problem)}"]`)
}

export function useFormAreas({
  viewport,
  shape,
  onArea,
}: {
  /** the element the form scrolls in */
  viewport: RefObject<HTMLElement | null>
  /** which parts the form has at the moment, which is what moves under the reader */
  shape: string
  onArea: (area: EditorArea) => void
}) {
  const report = useRef(onArea)
  useEffect(() => {
    report.current = onArea
  })
  const said = useRef<EditorArea | null>(null)
  const say = useCallback((area: EditorArea) => {
    if (said.current === area) return
    said.current = area
    report.current(area)
  }, [])
  // where the reader was taken last, until they move on from it
  const taken = useRef<Stop | null>(null)

  useEffect(() => {
    const port = viewport.current
    if (port === null) return
    const read = () => {
      const stop = taken.current
      if (stop !== null && stop.element.isConnected) {
        // Told by where the form stands, never by how soon the scroll is
        // heard of: a busy page hears of it late, and a part near the foot
        // would then be read as the one above it or below.
        const now = standOf(port, stop.element)
        if (near(now.top, topOf(port, stop))) {
          stop.stood = now
          say(stop.area)
          return
        }
        // the parts passed on the way there are not read
        if (stop.stood === null && performance.now() < stop.until) return
        if (stop.stood !== null && isLeft(now, stop.stood)) return
        taken.current = null
      }
      const parts = [...port.querySelectorAll<HTMLElement>('[data-area]')]
      const top = port.getBoundingClientRect().top
      const foot = port.scrollTop > 0 && port.scrollTop + port.clientHeight >= port.scrollHeight - 2
      const here = foot
        ? parts.at(-1)
        : (parts.findLast((one) => one.getBoundingClientRect().top - top <= READING_LINE) ??
          parts[0])
      if (here !== undefined) say(here.dataset['area'] as EditorArea)
    }
    // A form can be laid out anew without a scroll to tell of it; the next one
    // is the reader's, and has to be held against how the form is by then.
    const laidOut = new ResizeObserver(() => {
      const stop = taken.current
      if (stop === null || stop.stood === null) return
      const now = standOf(port, stop.element)
      if (isLeft(now, stop.stood)) stop.stood = now
    })
    read()
    port.addEventListener('scroll', read, { passive: true })
    laidOut.observe(port)
    for (const child of port.children) laidOut.observe(child)
    return () => {
      port.removeEventListener('scroll', read)
      laidOut.disconnect()
    }
  }, [viewport, shape, say])

  const bring = useCallback(
    (to: Pick<Stop, 'element' | 'at' | 'area'>, glide: boolean) => {
      const port = viewport.current
      if (port === null) return
      const smooth = glide && !stillness()
      port.scrollTo({ top: topOf(port, to), behavior: smooth ? 'smooth' : 'auto' })
      taken.current = {
        ...to,
        until: performance.now() + GLIDE_MS,
        stood: smooth ? null : standOf(port, to.element),
      }
      say(to.area)
    },
    [viewport, say],
  )

  /** bring a part to the top of the form */
  const goTo = useCallback(
    (area: EditorArea, { glide = true }: { glide?: boolean } = {}) => {
      const part = viewport.current?.querySelector<HTMLElement>(`[data-area="${area}"]`)
      if (part === null || part === undefined) return
      bring({ element: part, at: 'start', area }, glide)
    },
    [viewport, bring],
  )

  /** bring the row a problem is about into view, and put the reader on what changes it */
  const goToProblem = useCallback(
    (problem: EditorProblem, { focus }: { focus: boolean }) => {
      const port = viewport.current
      const seat = port === null ? null : seatOfProblem(port, problem)
      if (seat === null) return
      // a block with many cells marks the ones a problem is about
      const cell = seat.querySelector<HTMLElement>(`[data-wanting="${CSS.escape(problem.code)}"]`)
      bring({ element: cell ?? seat, at: 'center', area: areaOf(problem) }, true)
      if (!focus) return
      const control =
        cell ?? (seat.matches(CONTROL) ? seat : seat.querySelector<HTMLElement>(CONTROL))
      control?.focus({ preventScroll: true })
    },
    [viewport, bring],
  )

  /** the form's own top, where what was refused is said */
  const goToTop = useCallback(() => {
    viewport.current?.scrollTo({ top: 0, behavior: stillness() ? 'auto' : 'smooth' })
  }, [viewport])

  return { goTo, goToProblem, goToTop }
}
