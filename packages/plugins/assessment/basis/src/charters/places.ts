// What a clause is called where its number alone does not say which it is.
//
// Files number their articles from one end to the other, or begin again in
// every part: "3." is five clauses of such a file and "四、3." is one. So a
// clause is called by its number wherever that is enough, and by the numbers
// it stands under where it is not. One that nobody numbered is called by
// which of its kind it is, in words every language has its own for.

export interface Placed {
  /** its number, with as many of those it stands under as it takes; empty for one without a number */
  readonly path: string
  /** which passage of the file, or which point somebody took in, a clause without a number is */
  readonly seat: number | null
}

interface Standing {
  readonly id: string
  readonly kind: 'section' | 'clause'
  readonly depth: number
  readonly label: string
  readonly topic: string
  readonly origin: string
}

/** a heading without a number is a name as well, as far as it is short */
const HEADING_MOST = 24
const PATH_MOST = 255
const CLOSE = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}\u3000-\u303f\uff00-\uffef]/u
const FULL_MARK = /[\u3000-\u303f\uff00-\uffef]/u

/** two numbers after each other, with the room that is left between them */
const joined = (outer: string, inner: string): string => {
  const [end, begin] = [[...outer].at(-1) ?? '', [...inner][0] ?? '']
  return FULL_MARK.test(end) || (CLOSE.test(end) && CLOSE.test(begin))
    ? outer + inner
    : `${outer} ${inner}`
}

const called = ({ label, topic }: Standing): string => {
  if (label !== '') return label
  const letters = [...topic]
  return letters.length > HEADING_MOST ? `${letters.slice(0, HEADING_MOST).join('')}…` : topic
}

export const placesOf = (clauses: readonly Standing[]): ReadonlyMap<string, Placed> => {
  const places = new Map<string, Placed>()
  /** the same number with everything it stands under, the nearest first */
  const numbered = new Map<string, { readonly id: string; readonly over: readonly string[] }[]>()
  const open: Standing[] = []
  let [passages, points] = [0, 0]
  for (const clause of clauses) {
    while (open.length > 0 && open.at(-1)!.depth >= clause.depth) open.pop()
    if (clause.kind === 'section') {
      open.push(clause)
      places.set(clause.id, { path: called(clause), seat: null })
      continue
    }
    if (clause.label === '') {
      places.set(clause.id, {
        path: '',
        seat: clause.origin === 'file' ? ++passages : ++points,
      })
      continue
    }
    const over = open.map(called).filter((one) => one !== '')
    const same = numbered.get(clause.label) ?? []
    same.push({ id: clause.id, over: over.toReversed() })
    numbered.set(clause.label, same)
  }
  for (const [label, same] of numbered) {
    const pathOf = (over: readonly string[], many: number) =>
      over.slice(0, many).reduce((path, outer) => joined(outer, path), label)
    for (const { id, over } of same) {
      let many = 0
      if (same.length > 1) {
        const alone = (count: number) =>
          same.every(
            (other) => other.id === id || pathOf(other.over, count) !== pathOf(over, count),
          )
        while (many < over.length && !alone(many)) many += 1
      }
      places.set(id, { path: pathOf(over, many).slice(0, PATH_MOST), seat: null })
    }
  }
  return places
}

/** the same clauses, each with what it is called */
export const placed = <C extends Standing>(clauses: readonly C[]): readonly (C & Placed)[] => {
  const places = placesOf(clauses)
  return clauses.map((clause) => ({ ...clause, ...places.get(clause.id)! }))
}
