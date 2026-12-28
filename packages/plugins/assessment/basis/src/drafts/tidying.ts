import { Effect, Schema } from 'effect'
import type { Asking } from '../charters/asking.ts'
import type { Drafts, Quote } from '../charters/shapes.ts'
import { likeness } from '../charters/changes.ts'
import { widthOf } from '../server/structure/lines.ts'
import { figuresOf, strangeFigures } from './figures.ts'
import { JOIN, TIDY } from './prompts.ts'
import { quoteIn } from './quotes.ts'

// Long passages nobody numbered, put in order for somebody to confirm.
//
// A model proposes, and has to say from which words: what those are is looked
// up in the passage itself, and a proposal without any is thrown away. Where
// something was said in two ways it does not choose, and where nothing was
// settled it says so. None of it is part of anything until somebody took it.

export interface Passage {
  /** the clause it is */
  readonly id: string
  readonly text: string
}

const Answer = Schema.Struct({
  points: Schema.Array(
    Schema.Struct({
      text: Schema.String,
      from: Schema.Array(Schema.String),
      words: Schema.Array(Schema.String),
    }),
  ),
  disputes: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        about: Schema.String,
        sides: Schema.Array(Schema.Struct({ words: Schema.String, from: Schema.String })),
      }),
    ),
  ),
  open: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({ about: Schema.String, words: Schema.String, from: Schema.String }),
    ),
  ),
})
type Answer = typeof Answer.Type

const Joined = Schema.Struct({
  same: Schema.Array(Schema.Array(Schema.String)),
  disputes: Schema.Array(
    Schema.Struct({ about: Schema.String, points: Schema.Array(Schema.String) }),
  ),
})

/** as wide as what goes into one question: more of it, and what stands in the middle is read less well */
const AT_ONCE = 24_000
const TEXT_MOST = 1_000
const ABOUT_MOST = 200

/** passages in stretches of one question each, a long one never cut */
export const stretchesOf = <T extends { readonly text: string }>(
  passages: readonly T[],
  most = AT_ONCE,
): readonly (readonly T[])[] => {
  const stretches: T[][] = []
  let long = 0
  for (const passage of passages) {
    const wide = widthOf(passage.text)
    if (stretches.length === 0 || (long > 0 && long + wide > most)) {
      stretches.push([])
      long = 0
    }
    stretches.at(-1)!.push(passage)
    long += wide
  }
  return stretches
}

/** a sentence with so much of what a point says is what it was drafted from */
const SAYS_THE_SAME = 0.25

const sentencesOf = (text: string): readonly string[] =>
  text
    .split(/(?<=[。！？!?；;\n]|[.](?=\s))/u)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence !== '')

const short = (text: string, most: number) => [...text.trim()].slice(0, most).join('')

/** what of an answer can be shown to have been said */
export const founded = (
  answer: Answer,
  /** the passages by the names the question gave them */
  passages: ReadonlyMap<string, Passage>,
): Drafts => {
  const quote = (name: string, words: string): Quote | null => {
    const passage = passages.get(name.trim().toUpperCase())
    const found = passage && quoteIn(passage.text, words)
    return found ? { clauseId: passage.id, words: found } : null
  }
  /** words that are not where they were said to be may be in another of the passages named */
  const quotes = (names: readonly string[], words: readonly string[]): readonly Quote[] => {
    const found = words.flatMap((said, n) => {
      const own = names[n]
      const order = own === undefined ? names : [own, ...names.filter((name) => name !== own)]
      return order.map((name) => quote(name, said)).find((one) => one !== null) ?? []
    })
    return [...new Map(found.map((one) => [`${one.clauseId} ${one.words}`, one])).values()]
  }
  const wholes = (from: readonly Quote[]) =>
    [...passages.values()]
      .filter(({ id }) => from.some(({ clauseId }) => clauseId === id))
      .map(({ text }) => text)
  /** the sentence that gives these numbers and says most of the same, where the ones quoted do not */
  const givenBy = (text: string, figures: readonly number[]): Quote | null => {
    const [best] = [...passages.values()]
      .flatMap(({ id, text: whole }) =>
        sentencesOf(whole).map((words) => ({ clauseId: id, words, like: likeness(text, words) })),
      )
      .filter(({ words, like }) => {
        const given = figuresOf(words)
        return like >= SAYS_THE_SAME && figures.every((figure) => given.has(figure))
      })
      .toSorted((a, b) => b.like - a.like)
    return best === undefined ? null : { clauseId: best.clauseId, words: best.words }
  }
  return {
    points: answer.points.flatMap(({ text, from: names, words }) => {
      const from = quotes(names, words)
      const said = short(text, TEXT_MOST)
      if (from.length === 0 || said === '') return []
      const strange = strangeFigures(said, wholes(from))
      const given = strange.length === 0 ? null : givenBy(said, strange)
      return [
        { text: said, from: given ? [...from, given] : from, odd: strange.length > 0 && !given },
      ]
    }),
    disputes: (answer.disputes ?? []).flatMap(({ about, sides }) => {
      const found = sides.flatMap(({ words, from }) => quote(from, words) ?? [])
      const said = new Set(found.map(({ words }) => words))
      return said.size < 2 ? [] : [{ about: short(about, ABOUT_MOST), sides: found }]
    }),
    open: (answer.open ?? []).flatMap(({ about, words, from }) => {
      const found = quote(from, words)
      return found === null ? [] : [{ about: short(about, ABOUT_MOST), from: found }]
    }),
  }
}

/** what several stretches say of the same things, made one */
const joinedUp = Effect.fnUntraced(function* (ask: Asking, parts: readonly Drafts[]) {
  const points = parts.flatMap((part) => part.points)
  const all = {
    points,
    disputes: parts.flatMap((part) => part.disputes),
    open: parts.flatMap((part) => part.open),
  }
  if (parts.length < 2 || points.length < 2) return all
  const named = new Map(points.map((point, n) => [`K${String(n + 1)}`, point]))
  const { same, disputes } = yield* ask.object({
    step: 'tidy',
    prompt: JOIN,
    text: `${JOIN.text}\n\n## 要点\n${[...named].map(([name, { text }]) => `${name} ${text}`).join('\n')}`,
    schema: Joined,
    name: 'joined',
    maxOutputTokens: 3_000,
  })
  const pointsOf = (names: readonly string[]) =>
    names.flatMap((name) => named.get(name.trim().toUpperCase()) ?? [])
  const gone = new Set<(typeof points)[number]>()
  const more = disputes.flatMap(({ about, points: names }) => {
    const sides = pointsOf(names)
    if (sides.length < 2) return []
    for (const side of sides) gone.add(side)
    return [
      { about: short(about, ABOUT_MOST), sides: sides.flatMap(({ from }) => from.slice(0, 1)) },
    ]
  })
  const kept = new Map(points.map((point) => [point, point]))
  for (const names of same) {
    const [first, ...others] = pointsOf(names).filter((point) => !gone.has(point))
    if (first === undefined) continue
    for (const other of others) {
      gone.add(other)
      const now = kept.get(first)!
      kept.set(first, { ...now, from: [...now.from, ...other.from] })
    }
  }
  return {
    points: points.flatMap((point) => (gone.has(point) ? [] : kept.get(point)!)),
    disputes: [...all.disputes, ...more],
    open: all.open,
  }
})

export const tidied = Effect.fn('Drafts.tidied')(function* (
  ask: Asking,
  passages: readonly Passage[],
) {
  const named = passages.map((passage, n) => ({ ...passage, name: `P${String(n + 1)}` }))
  const parts = yield* Effect.forEach(
    stretchesOf(named),
    (stretch) =>
      ask
        .object({
          step: 'tidy',
          prompt: TIDY,
          text: `${TIDY.text}\n\n## 内容\n${stretch.map(({ name, text }) => `${name} ${text}`).join('\n')}`,
          schema: Answer,
          name: 'tidied',
          maxOutputTokens: 8_000,
        })
        .pipe(
          Effect.map((answer) =>
            founded(answer, new Map(stretch.map((passage) => [passage.name, passage]))),
          ),
        ),
    { concurrency: 3 },
  )
  return yield* joinedUp(ask, parts)
})
