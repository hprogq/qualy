import { useCallback, useEffect, useRef, type RefObject } from 'react'

import { areaOf, type EditorArea, type EditorProblem } from './model.ts'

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
  // the glide a press started, during which the parts passed are not read
  const gliding = useRef(0)

  useEffect(() => {
    const port = viewport.current
    if (port === null) return
    const read = () => {
      if (performance.now() < gliding.current) return
      const parts = [...port.querySelectorAll<HTMLElement>('[data-area]')]
      const top = port.getBoundingClientRect().top
      const foot = port.scrollTop > 0 && port.scrollTop + port.clientHeight >= port.scrollHeight - 2
      const here = foot
        ? parts.at(-1)
        : (parts.findLast((one) => one.getBoundingClientRect().top - top <= READING_LINE) ??
          parts[0])
      if (here !== undefined) say(here.dataset['area'] as EditorArea)
    }
    read()
    port.addEventListener('scroll', read, { passive: true })
    return () => port.removeEventListener('scroll', read)
  }, [viewport, shape, say])

  const bring = useCallback(
    (element: HTMLElement, at: 'start' | 'center', glide: boolean) => {
      const port = viewport.current
      if (port === null) return
      const box = element.getBoundingClientRect()
      const room = port.getBoundingClientRect()
      const lead = at === 'start' ? HEADROOM : Math.max(HEADROOM, (room.height - box.height) / 2)
      const smooth = glide && !stillness()
      gliding.current = performance.now() + (smooth ? GLIDE_MS : 60)
      port.scrollTo({
        top: port.scrollTop + box.top - room.top - lead,
        behavior: smooth ? 'smooth' : 'auto',
      })
    },
    [viewport],
  )

  /** bring a part to the top of the form */
  const goTo = useCallback(
    (area: EditorArea, { glide = true }: { glide?: boolean } = {}) => {
      const part = viewport.current?.querySelector<HTMLElement>(`[data-area="${area}"]`)
      if (part === null || part === undefined) return
      bring(part, 'start', glide)
      say(area)
    },
    [viewport, bring, say],
  )

  /** bring the row a problem is about into view, and put the reader on what changes it */
  const goToProblem = useCallback(
    (problem: EditorProblem, { focus }: { focus: boolean }) => {
      const port = viewport.current
      const seat = port === null ? null : seatOfProblem(port, problem)
      if (seat === null) return
      // a block with many cells marks the ones a problem is about
      const cell = seat.querySelector<HTMLElement>(`[data-wanting="${CSS.escape(problem.code)}"]`)
      bring(cell ?? seat, 'center', true)
      say(areaOf(problem))
      if (!focus) return
      const control =
        cell ?? (seat.matches(CONTROL) ? seat : seat.querySelector<HTMLElement>(CONTROL))
      control?.focus({ preventScroll: true })
    },
    [viewport, bring, say],
  )

  /** the form's own top, where what was refused is said */
  const goToTop = useCallback(() => {
    viewport.current?.scrollTo({ top: 0, behavior: stillness() ? 'auto' : 'smooth' })
  }, [viewport])

  return { goTo, goToProblem, goToTop }
}
