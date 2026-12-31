// What stands under what, among clauses that are kept one after another.
//
// A clause knows how far in it stands and nothing else, so everything under
// it is what follows it further in than itself. What it says to whoever
// refers to it is its own words and all of that, as it stands in the file.

interface Standing {
  readonly depth: number
}

interface Worded extends Standing {
  readonly label: string
  readonly topic: string
  readonly topicDrafted?: boolean
  readonly body: string
}

/** where what stands under one of them ends: the place of the next one that does not */
export const endOf = (clauses: readonly Standing[], at: number): number => {
  const own = clauses[at]?.depth ?? 0
  let end = at + 1
  while (end < clauses.length && clauses[end]!.depth > own) end += 1
  return end
}

/** the place of what one of them stands under; null where it stands by itself */
export const overOf = (clauses: readonly Standing[], at: number): number | null => {
  const own = clauses[at]?.depth ?? 0
  for (let before = at - 1; before >= 0; before -= 1) {
    if (clauses[before]!.depth < own) return before
  }
  return null
}

/** what one of them stands under, the farthest out first */
export const allOver = <C extends Standing>(clauses: readonly C[], at: number): readonly C[] => {
  const over: C[] = []
  for (let next = overOf(clauses, at); next !== null; next = overOf(clauses, next)) {
    over.unshift(clauses[next]!)
  }
  return over
}

/**
 * The clauses an institution counts and names: those that stand under no
 * other clause, whatever sections they are in.
 */
export const isTop = <C extends Standing & { readonly kind: 'section' | 'clause' }>(
  clauses: readonly C[],
  at: number,
): boolean => {
  if (clauses[at]?.kind !== 'clause') return false
  const over = overOf(clauses, at)
  return over === null || clauses[over]!.kind === 'section'
}

interface Sorted extends Standing {
  readonly kind: 'section' | 'clause'
}

/** how many clauses an institution would count: its articles, or its paragraphs where nobody numbered any */
export const countOf = (clauses: readonly (Sorted & { readonly label: string })[]): number => {
  const tops = clauses.filter((_, at) => isTop(clauses, at))
  const numbered = tops.filter(({ label }) => label !== '')
  return numbered.length > 0 ? numbered.length : tops.length
}

/**
 * The same ones with each no further in than right under what it stands in,
 * however they were moved: what stood under one that is gone stands where that
 * one stood. Nothing in a clause is a section any more.
 */
export const settled = <C extends Sorted>(clauses: readonly C[]): readonly C[] => {
  const open: { readonly depth: number; readonly inside: boolean }[] = []
  return clauses.map((clause) => {
    while (open.length > 0 && open.at(-1)!.depth >= clause.depth) open.pop()
    const inside = open.at(-1)?.inside === true
    const depth = open.length
    const kind = inside ? 'clause' : clause.kind
    open.push({ depth: clause.depth, inside: inside || kind === 'clause' })
    return depth === clause.depth && kind === clause.kind ? clause : { ...clause, depth, kind }
  })
}

/** a number that closes itself needs no room after it: （一）, ① */
const TIGHT = /[）】〕、．]$|^[^\p{L}\p{N}]?\p{No}$|^（.*）$/u

/** what it says of itself: what it is called where the file calls it something, and its own words */
export const ownWords = ({
  topic,
  topicDrafted = false,
  body,
}: Pick<Worded, 'topic' | 'topicDrafted' | 'body'>): string =>
  [topicDrafted ? '' : topic, body].filter((words) => words !== '').join('\n')

/** a clause as it is read out: its number, and its words right behind it */
export const readOut = (clause: Worded): string => {
  const { label } = clause
  const words = ownWords(clause)
  if (label === '' || words === '') return label + words
  // a table begins on a line of its own
  return `${label}${words.startsWith('|') ? '\n' : TIGHT.test(label) ? '' : ' '}${words}`
}

/** all that one of them says: its own words, and everything that stands under it */
export const wholeOf = (clauses: readonly Worded[], at: number): string =>
  [clauses[at]!.body, ...clauses.slice(at + 1, endOf(clauses, at)).map(readOut)]
    .filter((words) => words !== '')
    .join('\n')

/**
 * What one of them is a part of, as far as clauses say it: the words of those
 * it stands under, a line to each. Alone, 受警告处分的扣 1 分 is no more than
 * half of what it says.
 */
export const aboveOf = (
  clauses: readonly (Worded & { readonly kind: 'section' | 'clause' })[],
  at: number,
): string =>
  allOver(clauses, at)
    .filter(({ kind }) => kind === 'clause')
    .map((clause) => ownWords(clause).replaceAll('\n', ' '))
    .filter((words) => words !== '')
    .join('\n')

/** as many words as name what follows them, by how wide they are set */
const NAMES_MOST = 48

/** words that name what comes after them, and say nothing else */
const isHeading = (words: string) =>
  /[：:]\s*$/u.test(words) && !/[。；;，,]/u.test(words) && [...words].length * 2 <= NAMES_MOST

/** what a clause is about, in a few words: as somebody said it, or as it begins itself */
export const aboutOf = ({ topic, body }: Pick<Worded, 'topic' | 'body'>): string => {
  if (topic !== '') return topic
  const [first = ''] = body.split('\n')
  return isHeading(first) ? first.replace(/[：:]\s*$/u, '') : ''
}

/**
 * Whether its words only name what stands under it: 加分情形： over a list of
 * them. They are set as a heading is.
 */
export const headsOthers = (clauses: readonly Worded[], at: number): boolean => {
  const { body, topic, depth } = clauses[at]!
  if (topic !== '' && body === '') return true
  const [first = '', ...others] = body.split('\n')
  const next = clauses[at + 1]
  // the clauses under it, or a table right below it
  const follows = others.length > 0 || (next !== undefined && next.depth > depth)
  return follows && isHeading(first)
}
