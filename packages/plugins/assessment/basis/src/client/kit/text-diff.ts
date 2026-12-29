// What two texts say differently, in the words of both: letters that are a
// word each are held against one another by themselves, and the words of an
// alphabet whole.

export type Piece =
  | { readonly kind: 'same'; readonly text: string }
  | { readonly kind: 'was'; readonly text: string }
  | { readonly kind: 'now'; readonly text: string }

const WORDS = /[\p{sc=Latin}\p{sc=Cyrillic}\p{N}]+|\s+|./gsu

const wordsOf = (text: string): readonly string[] => text.match(WORDS) ?? []

/** more words than this are not held against each other one by one */
const MOST = 2_400

/** pieces of one kind after another as one, and a word between two changes as part of them */
const joined = (pieces: readonly Piece[]): readonly Piece[] => {
  const out: Piece[] = []
  for (const piece of pieces) {
    const last = out.at(-1)
    if (last?.kind === piece.kind) out[out.length - 1] = { ...last, text: last.text + piece.text }
    else out.push(piece)
  }
  return out
}

export const textDiff = (was: string, now: string): readonly Piece[] => {
  if (was === now) return was === '' ? [] : [{ kind: 'same', text: was }]
  const [one, other] = [wordsOf(was), wordsOf(now)]
  let head = 0
  while (head < one.length && head < other.length && one[head] === other[head]) head += 1
  let tail = 0
  while (
    tail < one.length - head &&
    tail < other.length - head &&
    one[one.length - 1 - tail] === other[other.length - 1 - tail]
  ) {
    tail += 1
  }
  const [a, b] = [one.slice(head, one.length - tail), other.slice(head, other.length - tail)]
  const pieces: Piece[] = []
  const put = (kind: Piece['kind'], words: readonly string[]) => {
    if (words.length > 0) pieces.push({ kind, text: words.join('') })
  }
  put('same', one.slice(0, head))
  if (a.length * b.length > MOST * MOST) {
    put('was', a)
    put('now', b)
  } else {
    const wide = b.length + 1
    const best = new Uint16Array((a.length + 1) * wide)
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--) {
        best[i * wide + j] =
          a[i] === b[j]
            ? best[(i + 1) * wide + j + 1]! + 1
            : Math.max(best[(i + 1) * wide + j]!, best[i * wide + j + 1]!)
      }
    }
    let [i, j] = [0, 0]
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) {
        put('same', [a[i]!])
        i += 1
        j += 1
      } else if (
        j >= b.length ||
        (i < a.length && best[(i + 1) * wide + j]! >= best[i * wide + j + 1]!)
      ) {
        put('was', [a[i]!])
        i += 1
      } else {
        put('now', [b[j]!])
        j += 1
      }
    }
  }
  put('same', one.slice(one.length - tail))
  return joined(pieces)
}

/** as many letters of what stayed as are read on either side of a change */
const AROUND = 34
const LEFT_OUT = '……'

/** the same with what stayed cut down to the words round each change */
export const shortened = (pieces: readonly Piece[]): readonly Piece[] =>
  pieces.map((piece, at) => {
    if (piece.kind !== 'same') return piece
    const letters = [...piece.text]
    const [before, after] = [at === 0 ? 0 : AROUND, at === pieces.length - 1 ? 0 : AROUND]
    if (letters.length <= before + after + LEFT_OUT.length * 2) return piece
    return {
      kind: 'same',
      text: `${letters.slice(0, before).join('')}${LEFT_OUT}${after === 0 ? '' : letters.slice(-after).join('')}`,
    }
  })
