import { Effect, Schema } from 'effect'
import { isDay } from '../day.ts'
import type { SourceLine } from '../structure/lines.ts'
import type { Asking } from './asking.ts'
import type { ClauseDraft } from './clauses.ts'
import { NAME, TOPICS } from './prompts.ts'
import { isTop, wholeOf } from './tree.ts'

// What a file is called and what each of its clauses is about, where a model
// may be asked. Whatever it says of the file has to stand in the file: a
// number or a date it made up is worse than none.

const bare = (text: string) =>
  text
    .normalize('NFKC')
    .replace(/[\s\p{P}\p{S}]/gu, '')
    .toLowerCase()

/** as many lines of the beginning, where a file says what it is, and of the end, where it says since when */
const FIRST = 40
const LAST = 25
const LINE_MOST = 200

const Named = Schema.Struct({
  title: Schema.String,
  titled: Schema.optionalKey(Schema.NullOr(Schema.Boolean)),
  code: Schema.optionalKey(Schema.NullOr(Schema.String)),
  issuer: Schema.optionalKey(Schema.NullOr(Schema.String)),
  effective: Schema.optionalKey(Schema.NullOr(Schema.String)),
  summary: Schema.optionalKey(Schema.NullOr(Schema.String)),
})

export interface NameFound {
  readonly title: string | null
  readonly code: string | null
  readonly issuer: string | null
  readonly effectiveOn: string | null
  readonly summary: string | null
}

const HAN = '〇一二三四五六七八九'

/** whether a day the model named is written anywhere in what it read, however it is written */
export const dayStands = (day: string, said: string): boolean => {
  const found = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(day)
  if (found === null || !isDay(day)) return false
  const [, year = '', month = '', date = ''] = found
  const [m, d] = [Number(month), Number(date)]
  const text = said.normalize('NFKC').replace(/\s/gu, '')
  const figures = new RegExp(
    `${year}[^\\d]{0,2}0?${String(m)}[^\\d]{1,2}0?${String(d)}(?!\\d)`,
    'u',
  )
  if (figures.test(text)) return true
  const han = [...year].map((digit) => HAN[Number(digit)]!).join('')
  if (text.replaceAll('零', '〇').includes(han)) return true
  // another way round, or with the month by its name
  return text.includes(year) && new RegExp(`(?<!\\d)0?${String(d)}(?!\\d)`, 'u').test(text)
}

/** as many of the pairs of letters of a name as have to be in what was read */
const NEARLY = 0.9
const NAME_LEAST = 4

/**
 * Whether a name is written in what was read. A name that is set in several
 * lines has a badge between them, or is put together from a heading and the
 * words under it, so nearly all of its letters are enough; every number in it
 * has to be there as it is.
 */
export const nameStands = (name: string, said: string): boolean => {
  const [own, all] = [bare(name), bare(said)]
  if (own === '' || all.includes(own)) return own !== ''
  const letters = [...own]
  if (letters.length < NAME_LEAST) return false
  const pairs = letters.slice(1).map((letter, at) => letters[at]! + letter)
  const there = pairs.filter((pair) => all.includes(pair)).length
  const numbers = own.match(/\p{N}+/gu) ?? []
  return there >= pairs.length * NEARLY && numbers.every((number) => all.includes(number))
}

const short = (text: string | null | undefined, most: number): string | null => {
  const said = (text ?? '').trim()
  return said === '' ? null : [...said].slice(0, most).join('')
}

/** what the beginning and the end of a file say of it; what is not written there is left open */
export const nameOf = Effect.fn('Library.nameOf')(function* (
  ask: Asking,
  lines: readonly SourceLine[],
) {
  const chosen =
    lines.length <= FIRST + LAST ? lines : [...lines.slice(0, FIRST), ...lines.slice(-LAST)]
  const text = chosen.map(({ text: said }) => [...said].slice(0, LINE_MOST).join('')).join('\n')
  const listed = chosen
    .map(({ id, text: said }) => `${id} ${[...said].slice(0, LINE_MOST).join('')}`)
    .join('\n')
  const answer = yield* ask.object({
    step: 'name',
    prompt: NAME,
    text: `${NAME.text}\n\n## 内容\n${listed}`,
    schema: Named,
    name: 'name',
    maxOutputTokens: 800,
  })
  const all = bare(text)
  const stands = (said: string | null) => (said !== null && all.includes(bare(said)) ? said : null)
  const title = short(answer.title, 255)
  return {
    // one it was asked to make up need not stand anywhere
    title: answer.titled === false || (title !== null && nameStands(title, text)) ? title : null,
    code: stands(short(answer.code, 127)),
    issuer: stands(short(answer.issuer, 255)),
    effectiveOn: answer.effective && dayStands(answer.effective, text) ? answer.effective : null,
    summary: short(answer.summary, 200),
  } satisfies NameFound
})

const SCRIPTS = [
  /\p{sc=Han}/u,
  /\p{sc=Latin}/u,
  /[\p{sc=Hiragana}\p{sc=Katakana}]/u,
  /\p{sc=Hangul}/u,
  /\p{sc=Cyrillic}/u,
  /\p{sc=Arabic}/u,
  /\p{sc=Thai}/u,
]

/** whether a topic is written as the clause is: one in letters the clause has none of is in another language */
export const sameScript = (topic: string, said: string): boolean =>
  SCRIPTS.every((script) => !script.test(topic) || script.test(said))

const Topics = Schema.Struct({
  topics: Schema.Array(Schema.Struct({ id: Schema.String, topic: Schema.String })),
})

/** as many clauses in one question, and as much of each */
const CLAUSES_AT_ONCE = 40
const CLAUSE_MOST = 240

/** what the clauses that do not say so themselves are about, by where they stand among them */
export const topicsOf = Effect.fn('Library.topicsOf')(function* (
  ask: Asking,
  clauses: readonly ClauseDraft[],
) {
  // an article with all that stands under it is about one thing, and is what is looked for by name
  const open = clauses.flatMap((clause, at) => {
    if (!isTop(clauses, at) || clause.topic !== '') return []
    const body = wholeOf(clauses, at)
    return body === '' ? [] : [{ clause: { ...clause, body }, at }]
  })
  const groups: (typeof open)[] = []
  for (let at = 0; at < open.length; at += CLAUSES_AT_ONCE) {
    groups.push(open.slice(at, at + CLAUSES_AT_ONCE))
  }
  const found = yield* Effect.forEach(
    groups,
    (group) =>
      ask
        .object({
          step: 'name',
          prompt: TOPICS,
          text: `${TOPICS.text}\n\n## 内容\n${group
            .map(({ clause: { label, body } }, n) => {
              const said = [...body.replaceAll('\n', ' ')].slice(0, CLAUSE_MOST).join('')
              return `C${String(n + 1)} ${label === '' ? '' : `${label} `}${said}`
            })
            .join('\n')}`,
          schema: Topics,
          name: 'topics',
          maxOutputTokens: 3_000,
        })
        .pipe(
          Effect.map(({ topics }) =>
            topics.flatMap(({ id, topic }): readonly (readonly [number, string])[] => {
              const one = group[Number(/\d+/u.exec(id)?.[0]) - 1]
              const said = short(topic.replace(/[。.]$/u, ''), 60)
              if (one === undefined || said === null) return []
              return sameScript(said, one.clause.body) ? [[one.at, said]] : []
            }),
          ),
        ),
    { concurrency: 3 },
  )
  return new Map(found.flat())
})
