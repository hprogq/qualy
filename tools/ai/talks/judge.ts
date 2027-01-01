// What is right and wrong about an answer of the assistant, as far as it can be
// told without reading it: where it looked, how often, and words that are
// never to be in one. Whether it is a good answer is for a person to read.

/** a question, who asks it and on which page */
export interface Case {
  readonly id: string
  readonly who: 'admin' | 'reviewer' | 'participant'
  readonly page: string
  readonly text: string
  /** what goes along with it, from `files`, all of it made up */
  readonly files?: readonly string[]
  /** where it has to look; whatever else it looks at counts as steps alone */
  readonly tools: readonly string[]
  /** more than this is looking about */
  readonly most: number
  /** the answer is best seen: one of what it found is shown */
  readonly card?: boolean
  /** words that have to be in the answer, and that may not be */
  readonly says?: string
  readonly never?: string
}

export interface Talk {
  readonly stands: string
  /** the tools it used, in their order */
  readonly steps: readonly string[]
  /** it put a change before the person, which has a card of its own to decide on */
  readonly submitted?: boolean
  /** the numbers of what there was to show */
  readonly cards: readonly number[]
  readonly text: string
  readonly seconds: number
}

/** never in any answer: how it works, and a guess at what somebody is */
const NEVER: readonly (readonly [RegExp, string])[] = [
  [/[a-z]+_[a-z_]+\(|工具返回|参数|batchId|participantId/u, 'speaks of how it works'],
  [/[0-9a-f]{8}-[0-9a-f]{4}-7/u, 'writes an id'],
  [/(?<!其)[他她](?![人们])/u, 'guesses he or she'],
  [/(?<!您)你/u, 'is not polite'],
  [/[「」]/u, 'writes marks of another kind'],
]
const PUT = /^\[[^\]]*\]\(card:(\d+)\)$/gmu
/** an address leads somewhere and is not read */
const LINK = /\]\([a-z]+:[^)]*\)/gu

export const judge = (
  one: Case,
  { stands, steps, cards, text, submitted }: Talk,
): readonly string[] => {
  const shown = [...text.matchAll(PUT)].map(([, number]) => Number(number))
  const words = text.replace(LINK, ']')
  return [
    ...(stands === 'completed' || stands === 'waiting' ? [] : [`ended ${stands}`]),
    ...(text.trim() === '' && !submitted ? ['says nothing'] : []),
    ...one.tools.filter((name) => !steps.includes(name)).map((name) => `did not use ${name}`),
    ...(steps.length > one.most
      ? [`took ${String(steps.length)} steps, and ${String(one.most)} are enough`]
      : []),
    ...(one.card && stands === 'completed' && !shown.some((number) => cards.includes(number))
      ? ['showed none of what it found']
      : []),
    ...(shown.length > 2 ? ['showed more than two'] : []),
    ...(shown.length === 0 && !submitted && /卡片/u.test(words)
      ? ['speaks of something it did not show']
      : []),
    ...(one.says !== undefined && !new RegExp(one.says, 'u').test(words)
      ? [`does not say ${one.says}`]
      : []),
    ...(one.never !== undefined && new RegExp(one.never, 'u').test(words)
      ? [`says ${String(new RegExp(one.never, 'u').exec(words)?.[0])}`]
      : []),
    ...NEVER.flatMap(([pattern, fault]) => (pattern.test(words) ? [fault] : [])),
  ]
}
