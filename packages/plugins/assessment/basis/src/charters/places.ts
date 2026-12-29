// What a clause is called where its number alone does not say which it is.
//
// Files number their articles from one end to the other, or begin again in
// every part: "3." is five clauses of such a file and "四、3." is one. So an
// article is called by its number wherever that is enough, and by the numbers
// it stands under where it is not. What stands in an article is called from
// the article on: （2） is a hundred clauses and 第五条（四）1.（2） is one. A
// clause that nobody numbered is called by which of its kind it is, in words
// every language has its own for.

export interface Placed {
  /**
   * Its number, with as many of those it stands under as it takes; for a
   * paragraph without one, what it is a paragraph of. Empty where that is the
   * whole of the file.
   */
  readonly path: string
  /** which paragraph a clause without a number is: of what it stands in, or of the file */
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
  return FULL_MARK.test(end) || FULL_MARK.test(begin) || (CLOSE.test(end) && CLOSE.test(begin))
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
  /** what stands in an article, with what each of them stands in right away */
  const inside: { readonly clause: Standing; readonly over: Standing; readonly seat: number }[] = []
  const paragraphs = new Map<string, number>()
  const open: Standing[] = []
  let [passages, points] = [0, 0]
  for (const clause of clauses) {
    while (open.length > 0 && open.at(-1)!.depth >= clause.depth) open.pop()
    const over = open.at(-1)
    open.push(clause)
    if (clause.kind === 'section') {
      places.set(clause.id, { path: called(clause), seat: null })
      continue
    }
    if (over?.kind === 'clause') {
      const seat = clause.label === '' ? (paragraphs.get(over.id) ?? 0) + 1 : 0
      if (seat > 0) paragraphs.set(over.id, seat)
      inside.push({ clause, over, seat })
      continue
    }
    if (clause.label === '') {
      places.set(clause.id, {
        path: '',
        seat: clause.origin === 'file' ? ++passages : ++points,
      })
      continue
    }
    const names = open
      .slice(0, -1)
      .map(called)
      .filter((one) => one !== '')
    const same = numbered.get(clause.label) ?? []
    same.push({ id: clause.id, over: names.toReversed() })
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
  // what one of them stands in was called before it
  for (const { clause, over, seat } of inside) {
    const { path } = places.get(over.id)!
    places.set(
      clause.id,
      seat > 0
        ? { path, seat }
        : {
            path: (path === '' ? clause.label : joined(path, clause.label)).slice(0, PATH_MOST),
            seat: null,
          },
    )
  }
  return places
}

/** the same clauses, each with what it is called */
export const placed = <C extends Standing>(clauses: readonly C[]): readonly (C & Placed)[] => {
  const places = placesOf(clauses)
  return clauses.map((clause) => ({ ...clause, ...places.get(clause.id)! }))
}
