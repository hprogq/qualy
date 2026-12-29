// Lines that begin alike: who said something and when, a question and its
// answer, a date and what was done on it. Told by the beginning itself coming
// back again and again, whatever it is made of.

/** a beginning with its words and figures taken out: `9:9 a：` */
const outline = (text: string): readonly string[] => {
  const tokens: string[] = []
  for (const [token] of text.slice(0, 60).matchAll(/\d+|[\p{L}\p{M}]+|\s+|[^\s\d\p{L}\p{M}]/gu)) {
    tokens.push(
      /^\d/u.test(token)
        ? '9'
        : /^\s/u.test(token)
          ? ' '
          : /^[\p{L}\p{M}]/u.test(token)
            ? 'a'
            : token,
    )
  }
  return tokens
}

/** what a sentence has in it anywhere, and what says nothing of how a line begins */
const IN_SENTENCES = /^[，。；、,;“”"'‘’]$/u
const TELLS = /^[:：\-—/[\]【】()（）|.．]$/u

/** as many pieces as a beginning may have */
const PIECES = 12
const LEAST = 4
const SHARE = 0.25
/** a name before a colon is short; a clause before one is not a name */
const NAME_MOST = 14

const beginningsOf = (text: string): readonly string[] => {
  const tokens = outline(text.trimStart())
  const found: string[] = []
  for (let many = 2; many <= Math.min(PIECES, tokens.length); many++) {
    const piece = tokens.slice(0, many)
    const last = piece[many - 1]!
    if (piece.some((token) => IN_SENTENCES.test(token))) break
    if (!TELLS.test(last) && last !== '9') continue
    const figures = piece.includes('9')
    const marks = piece.filter((token) => TELLS.test(token)).length
    // a word and a colon is a name only while it is short
    if (!figures && marks === 1) {
      const until = text.trimStart().search(/[:：]/u)
      if (until < 1 || until > NAME_MOST || !/[:：]/u.test(last)) continue
    }
    if (marks === 0) continue
    found.push(piece.join(''))
  }
  return found
}

/** the lines something new begins on, for a text that has such lines; none for any other */
export const recordsIn = (lines: readonly string[]): ReadonlySet<number> => {
  const met = new Map<string, number[]>()
  for (const [at, line] of lines.entries()) {
    for (const beginning of beginningsOf(line)) {
      met.set(beginning, [...(met.get(beginning) ?? []), at])
    }
  }
  const enough = Math.max(LEAST, Math.ceil(lines.length * SHARE))
  let best: { readonly at: readonly number[]; readonly weight: number } | null = null
  for (const [beginning, at] of met) {
    if (at.length < enough) continue
    // the longer it is, the less it is a coincidence
    const weight = at.length * (1 + beginning.length / 8)
    if (weight > (best?.weight ?? 0)) best = { at, weight }
  }
  return new Set(best?.at ?? [])
}
