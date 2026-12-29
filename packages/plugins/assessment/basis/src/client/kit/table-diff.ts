// What two tables say differently, row by row: a row that says the same in
// both holds its place, and between two of those the rows are held against
// each other in their order.

type Row = readonly string[]

export type RowPair =
  | { readonly how: 'same' | 'changed'; readonly was: Row; readonly now: Row }
  | { readonly how: 'added'; readonly was: null; readonly now: Row }
  | { readonly how: 'removed'; readonly was: Row; readonly now: null }

const said = (row: Row) => row.join('\u0000')
/** whether two rows are one with something else in it: they begin alike, or most of it stayed */
const isOne = (was: Row, now: Row): boolean => {
  const same = now.filter((cell, n) => cell !== '' && cell === was[n]).length
  return (
    (now[0] !== '' && was[0] === now[0]) || same * 2 >= now.filter((cell) => cell !== '').length
  )
}

export const tableDiff = (was: readonly Row[], now: readonly Row[]): readonly RowPair[] => {
  // the longest run of rows both have, in the order both have them in
  const wide = now.length + 1
  const best = new Uint16Array((was.length + 1) * wide)
  for (let i = was.length - 1; i >= 0; i -= 1) {
    for (let j = now.length - 1; j >= 0; j -= 1) {
      best[i * wide + j] =
        said(was[i]!) === said(now[j]!)
          ? best[(i + 1) * wide + j + 1]! + 1
          : Math.max(best[(i + 1) * wide + j]!, best[i * wide + j + 1]!)
    }
  }
  const pairs: RowPair[] = []
  let [gone, come]: [Row[], Row[]] = [[], []]
  /** what stands between two rows that stayed: each that went beside the first that came and is one with it */
  const settle = () => {
    for (const row of come) {
      const at = gone.findIndex((other) => isOne(other, row))
      if (at === -1) {
        pairs.push({ how: 'added', was: null, now: row })
        continue
      }
      for (const other of gone.slice(0, at)) pairs.push({ how: 'removed', was: other, now: null })
      pairs.push({ how: 'changed', was: gone[at]!, now: row })
      gone = gone.slice(at + 1)
    }
    for (const other of gone) pairs.push({ how: 'removed', was: other, now: null })
    ;[gone, come] = [[], []]
  }
  let [i, j] = [0, 0]
  while (i < was.length || j < now.length) {
    if (i < was.length && j < now.length && said(was[i]!) === said(now[j]!)) {
      settle()
      pairs.push({ how: 'same', was: was[i]!, now: now[j]! })
      i += 1
      j += 1
    } else if (
      j >= now.length ||
      (i < was.length && best[(i + 1) * wide + j]! >= best[i * wide + j + 1]!)
    ) {
      gone.push(was[i]!)
      i += 1
    } else {
      come.push(now[j]!)
      j += 1
    }
  }
  settle()
  return pairs
}
