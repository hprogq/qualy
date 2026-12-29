// What somebody types to find something: words with room between them, all
// of which have to be there, in whatever order.

/** more words than these say nothing more of what is looked for */
const WORDS_MOST = 10

export const wordsOf = (sought: string | undefined): readonly string[] =>
  [...new Set((sought ?? '').trim().split(/\s+/u))]
    .filter((word) => word !== '')
    .slice(0, WORDS_MOST)

export interface Stretch {
  readonly from: number
  readonly to: number
}

/** where any of these words stand in a text, one after another; those that touch are one */
export const stretchesOf = (text: string, words: readonly string[]): readonly Stretch[] => {
  // letters that are longer in small are left as they are, so that places stay places
  const small = [...text].map((one) =>
    one.toLowerCase().length === one.length ? one.toLowerCase() : one,
  )
  const plain = small.join('')
  const found: Stretch[] = []
  for (const word of words) {
    const sought = word.toLowerCase()
    for (
      let at = plain.indexOf(sought);
      at !== -1;
      at = plain.indexOf(sought, at + sought.length)
    ) {
      found.push({ from: at, to: at + sought.length })
    }
  }
  const joined: { from: number; to: number }[] = []
  for (const { from, to } of found.toSorted((a, b) => a.from - b.from || b.to - a.to)) {
    const last = joined.at(-1)
    if (last !== undefined && from <= last.to) last.to = Math.max(last.to, to)
    else joined.push({ from, to })
  }
  return joined
}

/** so much of a line is said in front of the first word that was found in it */
const BEFORE = 18

/**
 * A text as one line of it is shown where it was found by some words: from its
 * beginning, or from a little before the first of them where that is further in.
 */
export const excerptOf = (text: string, words: readonly string[], most = 240): string => {
  const line = text.replace(/\|/gu, ' ').replace(/\s+/gu, ' ').trim()
  const first = stretchesOf(line, words)[0]?.from ?? 0
  const from = first <= BEFORE * 2 ? 0 : first - BEFORE
  const rest = line.slice(from, from + most)
  return `${from === 0 ? '' : '…'}${rest}${from + most < line.length ? '…' : ''}`
}
