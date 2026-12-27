// Two texts compared line by line, as a reader checks what was changed in a
// formula: the longest run of lines both keep, and around it what one removed
// and the other added.

export interface DiffLine {
  readonly kind: 'same' | 'removed' | 'added'
  readonly text: string
}

/** past this many lines on either side of what differs, texts are shown whole rather than compared */
export const DIFF_MOST_LINES = 2_000

/** one trailing newline ends a text rather than starting a line, and a blank text has none */
const linesOf = (text: string): readonly string[] =>
  text === '' ? [] : text.replace(/\n$/, '').split('\n')

export const lineDiff = (before: string, after: string): readonly DiffLine[] | null => {
  const was = linesOf(before)
  const now = linesOf(after)
  // What both begin and end with is found without comparing every line with
  // every other, and mostly is nearly all of it.
  const shorter = Math.min(was.length, now.length)
  let begin = 0
  while (begin < shorter && was[begin] === now[begin]) begin++
  let end = 0
  while (end < shorter - begin && was[was.length - 1 - end] === now[now.length - 1 - end]) end++
  const same = (text: string): DiffLine => ({ kind: 'same', text })
  const between = compared(was.slice(begin, was.length - end), now.slice(begin, now.length - end))
  return between === null
    ? null
    : [...was.slice(0, begin).map(same), ...between, ...was.slice(was.length - end).map(same)]
}

const compared = (a: readonly string[], b: readonly string[]): readonly DiffLine[] | null => {
  if (a.length > DIFF_MOST_LINES || b.length > DIFF_MOST_LINES) return null
  // lengths of the longest common subsequence of every pair of suffixes
  const width = b.length + 1
  const lcs = new Uint16Array((a.length + 1) * width)
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i * width + j] =
        a[i] === b[j]
          ? lcs[(i + 1) * width + j + 1]! + 1
          : Math.max(lcs[(i + 1) * width + j]!, lcs[i * width + j + 1]!)
    }
  }
  const lines: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      lines.push({ kind: 'same', text: a[i]! })
      i++
      j++
    } else if (lcs[(i + 1) * width + j]! >= lcs[i * width + j + 1]!) {
      lines.push({ kind: 'removed', text: a[i++]! })
    } else {
      lines.push({ kind: 'added', text: b[j++]! })
    }
  }
  while (i < a.length) lines.push({ kind: 'removed', text: a[i++]! })
  while (j < b.length) lines.push({ kind: 'added', text: b[j++]! })
  return lines
}
