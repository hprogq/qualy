'use client'

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'

import { tokens } from '../theme/tokens.stylex.ts'
import { UnfoldKey } from './few.tsx'

// Words somebody wrote, which may be a few or a page of them. More than the
// lines there is room for wait behind a press, so that one long answer does
// not push everything after it out of sight.

const styles = stylex.create({
  words: {
    margin: 0,
    overflowWrap: 'anywhere',
    whiteSpace: 'pre-wrap',
    textWrap: 'var(--q-tidy-wrap)',
  },
  clamped: (lines: number) => ({
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: lines,
    overflow: 'hidden',
  }),
  key: {
    marginBlockStart: 2,
    padding: 0,
    fontSize: 'inherit',
    lineHeight: 'inherit',
    color: tokens.surfaceMutedForeground,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 22%, transparent)`,
    textUnderlineOffset: 4,
    borderRadius: 3,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
})

/** how many full-width characters a text is long: a latin letter takes about half the room */
const lengthOf = (line: string): number => {
  let length = 0
  for (const character of line) length += character.codePointAt(0)! < 0x2e80 ? 0.55 : 1
  return length
}

const linesOf = (text: string, room: number): number =>
  text
    .split('\n')
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(lengthOf(line) / Math.max(1, room))), 0)

export interface FoldedWords {
  readonly more: string
  readonly less: string
}

export function Folded({
  text,
  lines = 3,
  room,
  words,
  before,
  keyed = false,
  xstyle,
}: {
  text: string
  /** this many are shown until it is unfolded */
  lines?: number
  /**
   * How many full-width characters a line of it has room for, more or less.
   * A server has no width to measure by, and a key that only comes once a
   * browser has measured would push down what is under it.
   */
  room: number
  words: FoldedWords
  /** what leads the first line, such as what the words are about */
  before?: ReactNode
  /** it stands among parts that unfold, and its key is like theirs */
  keyed?: boolean
  xstyle?: StyleXStyles
}) {
  const [whole, setWhole] = useState(false)
  const guess = linesOf(text, room) > lines
  /** measured, once there is something to measure; the guess until then */
  const [cut, setCut] = useState<boolean | null>(null)
  const own = useRef<HTMLParagraphElement | null>(null)
  useLayoutEffect(() => {
    const element = own.current
    if (element === null || whole) return
    const measure = () => setCut(element.scrollHeight > element.clientHeight + 1)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(measure)
    watch.observe(element)
    return () => watch.disconnect()
  }, [text, lines, whole])
  const long = whole || (cut ?? guess)
  return (
    <>
      <p ref={own} {...stylex.props(styles.words, !whole && styles.clamped(lines), xstyle)}>
        {before}
        {text}
      </p>
      {long && keyed && (
        <UnfoldKey open={whole} onPress={() => setWhole(!whole)}>
          {whole ? words.less : words.more}
        </UnfoldKey>
      )}
      {long && !keyed && (
        <button
          type="button"
          aria-expanded={whole}
          onClick={() => setWhole(!whole)}
          {...stylex.props(styles.key)}
        >
          {whole ? words.less : words.more}
        </button>
      )}
    </>
  )
}
