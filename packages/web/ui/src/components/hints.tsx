'use client'

import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Tooltip as MTooltip } from '@mantine/core'

import { tip } from '../lib/tip.ts'

// What the keys drawn as a mark alone are called, said beside whichever of them
// is pointed at or has the keyboard.
//
// A table has several such keys on every row, and a tooltip of its own for each
// is a hundred of them standing by for the one that is asked. Here one serves
// everything under it: a key says what it is called in `data-hint` and nothing
// else, and may change its mind while it is said.

const HINT = 'data-hint'
/** on what is crossed on the way to something else: said only to who stays */
const LATE = 'data-hint-late'
const LATE_MS = 450

const styles = stylex.create({ all: { display: 'contents' } })

const hinted = (target: EventTarget | null): HTMLElement | null =>
  target instanceof Element ? target.closest<HTMLElement>(`[${HINT}]`) : null

export function Hints({ children }: { children: ReactNode }) {
  const all = useRef<HTMLDivElement>(null)
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [shown, setShown] = useState<{ readonly of: HTMLElement; readonly words: string } | null>(
    null,
  )
  const show = (of: HTMLElement | null) => {
    clearTimeout(waiting.current)
    const words = of?.getAttribute(HINT) ?? ''
    if (of === null || words === '') return setShown(null)
    if (!of.hasAttribute(LATE)) return setShown({ of, words })
    setShown(null)
    waiting.current = setTimeout(() => setShown({ of, words }), LATE_MS)
  }
  const hide = () => show(null)
  useEffect(() => () => clearTimeout(waiting.current), [])

  // a key that goes away, or means something else by now
  const of = shown?.of
  useEffect(() => {
    const host = all.current
    if (of === undefined || host === null) return
    const watch = new MutationObserver(() => show(of.isConnected ? of : null))
    watch.observe(host, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [HINT],
    })
    return () => watch.disconnect()
    // `show` closes over nothing that moves
  }, [of])

  return (
    <div
      ref={all}
      onPointerOver={(event: PointerEvent) => {
        if (event.pointerType === 'touch') return
        const over = hinted(event.target)
        if (over !== of) show(over)
      }}
      onPointerLeave={hide}
      onPointerDown={() => {
        if (of?.hasAttribute(LATE)) hide()
      }}
      onFocus={(event) => {
        const on = hinted(event.target)
        if (on !== null && event.target.matches(':focus-visible')) show(on)
      }}
      onBlur={hide}
      onKeyDown={(event) => {
        if (event.key === 'Escape') hide()
      }}
      {...stylex.props(styles.all)}
    >
      {children}
      {shown !== null && (
        <MTooltip
          target={shown.of}
          opened
          label={shown.words}
          position="top"
          offset={4}
          withinPortal
          withArrow
          arrowSize={8}
          multiline
          transitionProps={{ transition: 'fade', duration: 90 }}
          classNames={{ tooltip: stylex.props(tip.surface, tip.words).className ?? '' }}
        />
      )}
    </div>
  )
}
