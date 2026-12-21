// Two texts compared line by line, as a reader checks what a candidate
// changed in somebody's formula: the longest run of lines both keep, and
// around it what one removed and the other added.

export interface DiffLine {
  readonly kind: 'same' | 'removed' | 'added'
  readonly text: string
}

/** past this many lines on either side, the texts are shown whole rather than compared */
export const DIFF_MOST_LINES = 2_000

export const lineDiff = (before: string, after: string): readonly DiffLine[] | null => {
  const a = before.replace(/\n$/, '').split('\n')
  const b = after.replace(/\n$/, '').split('\n')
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

/**
 * What changed from one text to another, as the lines that changed and a
 * few on either side: `-` for a line taken out, `+` for one put in, a space
 * for one kept; `…` where kept lines are left out between. Null where the
 * two are the same, or too long to compare.
 */
export const changedLines = (before: string, after: string, context = 2): string | null => {
  const lines = lineDiff(before, after)
  if (lines === null || lines.every((line) => line.kind === 'same')) return null
  const near = lines.map((_, index) =>
    lines
      .slice(Math.max(0, index - context), index + context + 1)
      .some((line) => line.kind !== 'same'),
  )
  const out: string[] = []
  lines.forEach((line, index) => {
    if (!near[index]) {
      if (out.at(-1) !== '…') out.push('…')
      return
    }
    out.push(`${line.kind === 'removed' ? '-' : line.kind === 'added' ? '+' : ' '} ${line.text}`)
  })
  return out.join('\n')
}
