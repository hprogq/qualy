import { Effect } from 'effect'
import {
  type Asked,
  askedOf,
  type BasisText,
  type ClaimAtHand,
  type PromptWords,
} from '@qualy/plugin-assessment/plugin'
import type { Documents } from '@qualy/plugin-documents/server'
import { type ConditionFound, NOTICES, type NoticeFound } from '../finding.ts'
import {
  AnswersAnswer,
  ConditionsAnswer,
  type FieldAnswer,
  type PointAnswer,
  ValuesAnswer,
} from './answers.ts'
import type { Asking, Picture } from './asking.ts'
import {
  answersQuestion,
  conditionsQuestion,
  isCondition,
  type NamedRule,
  opinionName,
  rulesOf,
  valuesQuestion,
} from './claim-words.ts'
import { comparedTo, readable } from './compare.ts'
import { lastedAs } from './lasting.ts'
import { bare, plain } from './letters.ts'
import type { Held } from './material.ts'
import { lookedAgain } from './names.ts'
import { type Called, calledIn, plainly } from './plainly.ts'
import { ANSWERS, CONDITIONS, VALUES } from './prompts.ts'
import type { Sheet } from './sheets.ts'
import { spotsOf } from './spots.ts'
import { type SecondLook, subjectFound } from './subject.ts'

// The three things asked of the material, each by itself: what it says in
// every field, whether it meets each condition, and whether it answers what
// was said before. What comes back is held against the claim here, and
// nothing of who asked or what becomes of it is known.

/** as many pictures go with a question; of more, the ones that name the claimant */
const PICTURES_MOST = 4
/** as many fields are asked about at once */
const FIELDS_AT_ONCE = 25
/** as many notices as anybody reads */
const NOTICES_MOST = 3
const VALUES_TOKENS = 4_000
const VERDICTS_TOKENS = 3_000

/** the pictures that go with a question: those with the claimant on them first, in the order of the sheets */
const picturesOf = (sheets: readonly Sheet[], { subject }: ClaimAtHand): readonly Picture[] => {
  const [name, number] = [bare(subject.name), plain(subject.businessNo ?? '')]
  const theirs = ({ lines }: Sheet) =>
    lines.some(
      ({ text }) => bare(text).includes(name) || (number !== '' && plain(text).includes(number)),
    )
  const pictured = sheets.flatMap((sheet, at) =>
    sheet.picture === null ? [] : [{ sheet, at, jpeg: sheet.picture }],
  )
  return pictured
    .toSorted((a, b) => Number(theirs(b.sheet)) - Number(theirs(a.sheet)) || a.at - b.at)
    .slice(0, PICTURES_MOST)
    .toSorted((a, b) => a.at - b.at)
    .map(({ sheet, jpeg }) => ({ of: `${sheet.attachmentId}:${sheet.page}`, jpeg }))
}

const isNotice = (kind: string): kind is (typeof NOTICES)[number] =>
  (NOTICES as readonly string[]).includes(kind)

/** as much of a sentence as stands beside a mark */
const sentence = (words: string | null | undefined, called: Called = new Map()) =>
  plainly((words ?? '').trim(), called).slice(0, 200)

export interface Setting {
  readonly claim: ClaimAtHand
  readonly asked: readonly Asked[]
  readonly rules: readonly NamedRule[]
  readonly sheets: readonly Sheet[]
  readonly pictures: readonly Picture[]
  readonly looked: readonly SecondLook[]
  readonly words: PromptWords
  readonly ask: Asking
}

/** a claim and its sheets as every question has them, names looked at once more where they are nearly right */
export const settingOf = Effect.fnUntraced(function* (input: {
  readonly claim: ClaimAtHand
  readonly basis: readonly BasisText[]
  readonly held: readonly Held[]
  readonly documents: Documents['Service']
  readonly words: PromptWords
  readonly ask: Asking
}) {
  const { claim, basis, documents, words, ask } = input
  const { held, looked } = yield* lookedAgain({
    held: input.held,
    subject: claim.subject,
    documents,
    ask,
  })
  const sheets = held.map(({ sheet }) => sheet)
  return {
    claim,
    asked: askedOf(claim.question),
    rules: rulesOf(claim.question.rule, basis),
    sheets,
    pictures: picturesOf(sheets, claim),
    looked,
    words,
    ask,
  } satisfies Setting
})

/**
 * What was said of a field, by the number it was asked by and whatever was
 * written after that. Two answers that differ are none: which of them it is,
 * or whether they belong together, nobody said.
 */
const answerFor = (key: string, said: readonly FieldAnswer[]): FieldAnswer | undefined => {
  const own = said.filter((one) => /^\s*[a-z]\d+/.exec(one.key)?.[0].trim() === key)
  // a sum is what it is made of, whichever part of it stands as the value
  const values = new Set(
    own.map(({ value, add }) => ((add?.length ?? 0) > 1 ? add!.join('+') : bare(value))),
  )
  return own.length === 1 || values.size === 1 ? own[0] : own.find(({ agrees }) => agrees === 'yes')
}

export const valuesFound = Effect.fnUntraced(function* (setting: Setting) {
  const { claim, asked, rules, sheets, pictures, looked, words, ask } = setting
  const groups =
    asked.length === 0
      ? [[]]
      : Array.from({ length: Math.ceil(asked.length / FIELDS_AT_ONCE) }, (_, n) =>
          asked.slice(n * FIELDS_AT_ONCE, (n + 1) * FIELDS_AT_ONCE),
        )
  const answers = yield* Effect.forEach(
    groups,
    (some) =>
      ask.object({
        step: 'values',
        prompt: VALUES,
        text: valuesQuestion({ prompt: VALUES.text, claim, asked: some, rules, sheets, words }),
        pictures,
        schema: ValuesAnswer,
        name: 'values',
        maxOutputTokens: VALUES_TOKENS,
      }),
    { concurrency: 2 },
  )
  const [first] = answers
  const said = answers.flatMap(({ fields }) => fields)
  const compared = asked.map((one) =>
    comparedTo(one, answerFor(one.key, said), { sheets, range: claim.range, rules }),
  )
  const about = first!.about ?? []
  const fields = compared.flatMap(({ field }) => (field === null ? [] : [field]))
  return {
    note:
      about.length > 0 &&
      about.every((one) => one === 'unrelated') &&
      // something of what was filed stands in it: then it has to do with it
      fields.every(({ says }) => says !== 'same')
        ? { _tag: 'unrelated' as const }
        : null,
    fields: [
      subjectFound({
        person: first!.person,
        clues: first!.clues ?? [],
        subject: claim.subject,
        sheets,
        looked,
      }),
      ...fields,
    ],
    values: compared.flatMap(({ value }) => (value === null ? [] : [value])),
  }
})

const VERDICTS = ['no', 'unclear', 'yes'] as const

/**
 * Whether a condition is met, and why. A length of time is worked out from
 * the days the material has, whatever was said of it; the word of the model
 * stands for everything else a condition asks for.
 */
const judged = (
  { why, time, met }: PointAnswer,
  called: Called,
): { readonly met: PointAnswer['met']; readonly note: ConditionFound['note'] } => {
  const seen = sentence(why, called)
  const lasted = time ? lastedAs(time) : null
  if (lasted === null) return { met, note: seen }
  const rest = VERDICTS.find((one) => one === time?.rest?.trim().toLowerCase()) ?? 'yes'
  return {
    met: VERDICTS.find((one) => one === rest || one === lasted.says)!,
    note: lasted.says === 'yes' && rest !== 'yes' ? seen : lasted,
  }
}

/** the question's own before those of the whole round, as they are read at the desk */
const ownFirst = (rules: readonly NamedRule[]): readonly NamedRule[] =>
  rules.toSorted(
    (a, b) => Number(b.basis?.scope === 'question') - Number(a.basis?.scope === 'question'),
  )

export const conditionsFound = Effect.fnUntraced(function* (setting: Setting) {
  const { claim, asked, rules, sheets, pictures, words, ask } = setting
  const answer = yield* ask.object({
    step: 'conditions',
    prompt: CONDITIONS,
    text: conditionsQuestion({ prompt: CONDITIONS.text, claim, asked, rules, sheets, words }),
    pictures,
    schema: ConditionsAnswer,
    name: 'conditions',
    maxOutputTokens: VERDICTS_TOKENS,
  })
  const certain = readable(sheets)
  const called = calledIn(rules, sheets)
  return {
    conditions: ownFirst(rules.filter(isCondition)).flatMap(({ name, basis }): ConditionFound[] => {
      const point = (answer.points ?? []).find(({ rule }) => rule.trim() === name)
      if (!point || basis === null) return []
      const { met, note } = judged(point, called)
      return [
        {
          basisId: basis.id,
          version: basis.version,
          text: basis.text,
          // nobody is held to what cannot be made out
          says: met === 'yes' ? 'met' : met === 'no' && certain ? 'unmet' : 'unclear',
          note,
          at: spotsOf(sheets, point.lines ?? [], ''),
        },
      ]
    }),
    notices: (answer.notices ?? [])
      .flatMap(({ kind, what, lines }): NoticeFound[] => {
        const note = sentence(what, called)
        return isNotice(kind) && note !== ''
          ? [{ kind, note, at: spotsOf(sheets, lines ?? [], '') }]
          : []
      })
      .slice(0, NOTICES_MOST),
  }
})

const SOLVED = { yes: 'settled', no: 'open', unclear: 'unclear' } as const

export const answersFound = Effect.fnUntraced(function* (setting: Setting) {
  const { claim, asked, sheets, pictures, words, ask } = setting
  const { answers } = yield* ask.object({
    step: 'answers',
    prompt: ANSWERS,
    text: answersQuestion({ prompt: ANSWERS.text, claim, asked, sheets, words }),
    pictures,
    schema: AnswersAnswer,
    name: 'answers',
    maxOutputTokens: VERDICTS_TOKENS,
  })
  const called = new Map(claim.said.map((_, at) => [opinionName(at), '该意见']))
  return {
    answers: claim.said.flatMap(({ id }, at) => {
      const one = answers.find(({ about }) => about.trim() === opinionName(at))
      return one
        ? [
            {
              wordId: id,
              says: SOLVED[one.solved],
              note: sentence(one.why, called),
              at: spotsOf(sheets, one.lines ?? [], ''),
            },
          ]
        : []
    }),
  }
})
