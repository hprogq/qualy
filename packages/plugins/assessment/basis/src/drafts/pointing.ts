import { Effect, Schema } from 'effect'
import { type PromptWords, type QuestionAsked, said } from '@qualy/plugin-assessment/plugin'
import type { Asking } from '../charters/asking.ts'
import type { PointKind } from '../points/db.ts'
import { strangeFigures } from './figures.ts'
import { DRAFT, RELATED } from './prompts.ts'
import { questionSaid } from './questions.ts'

// What a model proposes for a question of a round: which clauses it is judged
// by, and the points to judge by that follow from them. Nothing here writes
// anything; whoever runs the round takes what they find right.

export interface Regulation {
  readonly id: string
  readonly charter: string
  readonly label: string
  /** the same with the numbers it stands under, where it takes them to say which it is */
  readonly path?: string
  readonly topic: string
  readonly body: string
}

const clausesSaid = (clauses: readonly Regulation[]) =>
  clauses
    .map(({ charter, label, path, topic, body }, n) => {
      const name = [path || label, topic].filter((one) => one !== '').join(' ')
      return `C${String(n + 1)} 《${charter}》${name} ${body.replaceAll('\n', ' ')}`
    })
    .join('\n')

/** the clause an answer names; none where it names one it was not told of */
const named = <T>(clauses: readonly T[], name: string): T | undefined => {
  const number = /^\s*C?(\d+)\s*$/iu.exec(name)?.[1]
  return number === undefined ? undefined : clauses[Number(number) - 1]
}

const Related = Schema.Struct({
  clauses: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      about: Schema.optionalKey(Schema.NullOr(Schema.String)),
    }),
  ),
})

/** what one has to do with the question: a field by its name, how it counts, or all of it */
export type About =
  | { readonly kind: 'field'; readonly name: string }
  | { readonly kind: 'worth' }
  | { readonly kind: 'whole' }

export const relatedClauses = Effect.fn('Drafts.related')(function* (
  ask: Asking,
  question: QuestionAsked,
  clauses: readonly Regulation[],
  words: PromptWords,
) {
  const { text, fields } = questionSaid(question, words)
  const answer = yield* ask.object({
    step: 'draft',
    prompt: RELATED,
    text: [said(RELATED.text, words), text, `## 条款\n${clausesSaid(clauses)}`].join('\n\n'),
    schema: Related,
    name: 'related',
    maxOutputTokens: 1_500,
  })
  const seen = new Set<string>()
  return answer.clauses.flatMap(({ id, about }) => {
    const clause = named(clauses, id)
    if (clause === undefined || seen.has(clause.id)) return []
    seen.add(clause.id)
    const field = fields.get(about ?? '')
    const of: About =
      field !== undefined
        ? { kind: 'field', name: field }
        : { kind: about === 'worth' ? 'worth' : 'whole' }
    return [{ clause, about: of }]
  })
})

const Drafted = Schema.Struct({
  points: Schema.Array(
    Schema.Struct({
      kind: Schema.Literals(['condition', 'method']),
      text: Schema.String,
      from: Schema.optionalKey(Schema.Array(Schema.String)),
    }),
  ),
  questions: Schema.optionalKey(
    Schema.Array(Schema.Struct({ about: Schema.String, why: Schema.optionalKey(Schema.String) })),
  ),
})

export interface PointDraft {
  readonly kind: PointKind
  readonly text: string
  /** the clauses it follows from; none where it rests on the rule written on the question */
  readonly from: readonly string[]
  /** it gives a number that is in nothing it was drafted from */
  readonly odd: boolean
}

export interface PointDrafts {
  readonly points: readonly PointDraft[]
  /** what the clauses leave open and somebody has to say */
  readonly questions: readonly { readonly about: string; readonly why: string }[]
}

const POINTS_AT_ONCE = 20
const short = (text: string, most: number) => [...text.trim()].slice(0, most).join('')

export const draftedPoints = Effect.fn('Drafts.points')(function* (
  ask: Asking,
  question: QuestionAsked,
  clauses: readonly Regulation[],
  /** what is judged by already */
  known: readonly string[],
  words: PromptWords,
) {
  const { text } = questionSaid(question, words)
  const answer = yield* ask.object({
    step: 'draft',
    prompt: DRAFT,
    text: [
      said(DRAFT.text, words),
      text,
      `## 条款\n${clausesSaid(clauses) || '（没有）'}`,
      `## 已有的要点\n${known.map((one) => `- ${one}`).join('\n') || '（没有）'}`,
    ].join('\n\n'),
    schema: Drafted,
    name: 'points',
    maxOutputTokens: 4_000,
  })
  const sources = [question.rule ?? '', question.guidance ?? '', text]
  const points = answer.points.flatMap(
    ({ kind, text: written, from = [] }): readonly PointDraft[] => {
      const point = short(written, 1_000)
      if (point === '' || known.includes(point)) return []
      const rests = from.flatMap((name) => named(clauses, name) ?? [])
      const odd = strangeFigures(point, [...sources, ...rests.map(({ body }) => body)])
      return [
        { kind, text: point, from: [...new Set(rests.map(({ id }) => id))], odd: odd.length > 0 },
      ]
    },
  )
  return {
    points: points.slice(0, POINTS_AT_ONCE),
    questions: (answer.questions ?? [])
      .slice(0, POINTS_AT_ONCE)
      .map(({ about, why = '' }) => ({ about: short(about, 200), why: short(why, 300) }))
      .filter(({ about }) => about !== ''),
  } satisfies PointDrafts
})
