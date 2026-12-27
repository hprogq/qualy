'use client'

import { type ReactNode, useLayoutEffect, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useJoins } from '../../hooks/use-joins.ts'
import { tokens } from '../../theme/tokens.stylex.ts'
import { Button } from '../button.tsx'
import { FolioFoot } from './body.tsx'

const rise = stylex.keyframes({ from: { opacity: 0, transform: 'translateY(100%)' } })

const styles = stylex.create({
  // out from under the edge of the sheet, which cuts it off until it stands
  rises: {
    animationName: { default: rise, '@media (prefers-reduced-motion: reduce)': 'none' },
    animationDuration: '220ms',
    animationTimingFunction: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  },
  words: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 10,
  },
  changed: { fontWeight: 600 },
  note: { fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground, textWrap: 'pretty' },
  // where there is no room beside the words they go under them together
  keys: { display: 'flex', flexShrink: 0, gap: 8, marginInlineStart: 'auto' },
})

/**
 * Saved or dropped, the bar goes back down under the edge it came from: a copy
 * of it as it last was, since the bar itself is gone the moment nothing is left
 * to save.
 */
const sinks = (sheet: Element, bar: HTMLElement): void => {
  const copy = bar.cloneNode(true) as HTMLElement
  copy.inert = true
  copy.setAttribute('aria-hidden', 'true')
  Object.assign(copy.style, { position: 'absolute', inset: 'auto 0 0', animationName: 'none' })
  sheet.append(copy)
  const way = copy.animate([{}, { opacity: 0, transform: 'translateY(100%)' }], {
    duration: 180,
    easing: 'cubic-bezier(0.4, 0, 1, 0.6)',
  })
  const gone = () => copy.remove()
  way.addEventListener('finish', gone)
  way.addEventListener('cancel', gone)
}

/**
 * The bar of a sheet with changes on it: how many there are, what they come
 * to, and the two keys that end them. All of them are saved together.
 */
export function SaveFoot({
  says,
  note,
  dropLabel,
  saveLabel,
  saving,
  disabled = false,
  onDrop,
  onSave,
}: {
  /** how many changes are not saved */
  says: string
  /** what they come to, for whoever is about to save them */
  note?: ReactNode
  dropLabel: string
  saveLabel: string
  saving: boolean
  /** something in them has to be mended first; the note says what */
  disabled?: boolean
  onDrop: () => void
  onSave: () => void
}) {
  const joins = useJoins()
  const words = useRef<HTMLSpanElement>(null)
  useLayoutEffect(
    () => () => {
      // asked as it goes: on a phone the bar is not where it was drawn first
      // eslint-disable-next-line react-hooks/exhaustive-deps
      const bar = words.current?.parentElement
      const sheet = bar?.closest('[data-slot="folio-sheet"]')
      if (bar == null || sheet == null) return
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
      // by then it is known whether the sheet is still there, and the bar is not
      queueMicrotask(() => {
        if (sheet.isConnected && !bar.isConnected) sinks(sheet, bar)
      })
    },
    [],
  )
  return (
    <FolioFoot acting label={says} xstyle={joins && styles.rises}>
      <span ref={words} {...stylex.props(styles.words)}>
        <span role="status" {...stylex.props(styles.changed)}>
          {says}
        </span>
        {note !== undefined && <span {...stylex.props(styles.note)}>{note}</span>}
      </span>
      <span {...stylex.props(styles.keys)}>
        <Button variant="ghost" disabled={saving} onClick={onDrop}>
          {dropLabel}
        </Button>
        <Button disabled={saving || disabled} onClick={onSave}>
          {saveLabel}
        </Button>
      </span>
    </FolioFoot>
  )
}
