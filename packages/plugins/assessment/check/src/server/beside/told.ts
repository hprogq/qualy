import type { ClaimField, PromptWords } from '@qualy/plugin-assessment/plugin'
import { displayTitle } from '@qualy/value-schema'
import { PROMPT_LOCALE } from '@qualy/plugin-assessment/plugin'
import { shown } from '../claim-words.ts'
import { plain } from '../letters.ts'

// A claim as it is told where two of them are held together: what it was
// filed under, what was filed, and what its material says.

export interface Told {
  readonly title: string
  readonly filed: readonly { readonly name: string; readonly value: string }[]
  readonly note: string | null
  /** what the material says, a line at a time, as far as anybody has read it */
  readonly lines: readonly string[]
}

const isFiled = ({ value }: ClaimField) => value !== undefined && value !== null && value !== ''

export const toldOf = (
  claim: {
    readonly title: string
    readonly fields: readonly ClaimField[]
    readonly note: string | null
  },
  lines: readonly string[],
): Told => ({
  title: claim.title,
  // what was not filed tells nothing apart
  filed: claim.fields.filter(isFiled).map((field) => ({
    name: displayTitle(field.schema, field.key, PROMPT_LOCALE),
    value: shown(field.schema, field.value),
  })),
  note: claim.note,
  lines: lines.map((line) => line.trim()).filter(Boolean),
})

/** everything it says, for finding it by */
export const wordsIn = ({ title, filed, note, lines }: Told): readonly string[] => [
  title,
  ...filed.map(({ value }) => value),
  ...(note === null ? [] : [note]),
  ...lines,
]

/** as much of a material as goes with one of several claims */
const LINES_MOST = 26
const LETTERS_MOST = 1_100
/** a page says what it is at its beginning */
const FIRST = 8

/**
 * The lines that tell a claim apart, in their order: how the material
 * begins, the ones with the person on them and those beside, and the ones
 * with figures, which are its days and numbers. A long list has one line of
 * theirs and a hundred of others.
 */
export const tellingLines = (
  lines: readonly string[],
  person: { readonly name: string; readonly number: string | null },
): readonly string[] => {
  const [name, number] = [plain(person.name), plain(person.number ?? '')]
  const theirs = lines.map((line) => {
    const text = plain(line)
    return text.includes(name) || (number !== '' && text.includes(number))
  })
  const worth = lines.map((line, at) =>
    theirs[at]
      ? 0
      : at < FIRST
        ? 1
        : theirs[at - 1] || theirs[at + 1]
          ? 2
          : /\d/.test(line)
            ? 3
            : 4,
  )
  const chosen = new Set<number>()
  let letters = 0
  for (const at of worth.map((_, n) => n).toSorted((a, b) => worth[a]! - worth[b]! || a - b)) {
    if (chosen.size === LINES_MOST || letters > LETTERS_MOST) break
    chosen.add(at)
    letters += lines[at]!.length
  }
  return lines.filter((_, at) => chosen.has(at))
}

/** one claim, in the words a question has it in */
export const written = (
  { title, filed, note, lines }: Told,
  person: { readonly name: string; readonly number: string | null },
  words: PromptWords,
): string =>
  [
    `${words.item}：${title}`,
    filed.length === 0
      ? '填写的内容：（没有）'
      : `填写的内容：${filed.map(({ name, value }) => `${name}：${value}`).join('；')}`,
    ...(note ? [`备注：${note}`] : []),
    lines.length === 0
      ? '材料：（没有，或没有读取）'
      : `材料写有：\n${tellingLines(lines, person)
          .map((line) => `- ${line}`)
          .join('\n')}`,
  ].join('\n')
