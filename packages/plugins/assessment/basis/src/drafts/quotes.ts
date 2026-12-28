// Words a model says it took from somewhere, found there again.

/** the letters of a text that say something, each with where it stands */
const lettersOf = (text: string) => {
  const letters: string[] = []
  const at: number[] = []
  let place = 0
  for (const letter of text) {
    const said = letter.normalize('NFKC').toLowerCase()
    if (!/^[\s\p{P}\p{S}]*$/u.test(said)) {
      letters.push(said)
      at.push(place)
    }
    place += letter.length
  }
  return { letters, at }
}

/** fewer letters than this are found by chance */
const LEAST = 4

/**
 * What stands in `text` where it says `words`, exactly as it stands there;
 * null where it does not. Spaces, points and the width of letters make no
 * difference. Of words with something left out between them, the longest
 * stretch that is there counts.
 */
export const quoteIn = (text: string, words: string): string | null => {
  const whole = lettersOf(text)
  const find = (part: string): string | null => {
    const { letters } = lettersOf(part)
    if (letters.length === 0) return null
    for (let from = 0; from + letters.length <= whole.letters.length; from++) {
      if (!letters.every((letter, n) => whole.letters[from + n] === letter)) continue
      const start = whole.at[from]!
      const last = whole.at[from + letters.length - 1]!
      return text.slice(start, last + [...text.slice(last)][0]!.length)
    }
    return null
  }
  const found = find(words)
  if (found !== null) return found
  return (
    words
      .split(/…+|\.{3,}|[。；;！？!?\n]/u)
      .filter((part) => lettersOf(part).letters.length >= LEAST)
      .toSorted((a, b) => b.length - a.length)
      .map(find)
      .find((part) => part !== null) ?? null
  )
}
