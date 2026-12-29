import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { stretchesOf } from '../../search/words.ts'

const styles = stylex.create({
  hit: {
    borderRadius: 2,
    color: 'inherit',
    backgroundColor: 'rgb(250 204 21 / 0.36)',
  },
})

/** a text with every one of these words marked wherever it stands in it */
export function FoundWords({
  text,
  words,
}: {
  readonly text: string
  readonly words: readonly string[]
}) {
  if (words.length === 0) return text
  const said: ReactNode[] = []
  let at = 0
  for (const { from, to } of stretchesOf(text, words)) {
    if (from > at) said.push(text.slice(at, from))
    said.push(
      <mark key={from} {...stylex.props(styles.hit)}>
        {text.slice(from, to)}
      </mark>,
    )
    at = to
  }
  if (at < text.length) said.push(text.slice(at))
  return said
}
