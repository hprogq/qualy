import type { Content } from '../../api.ts'
import { newRow, type Text } from './state.ts'
import * as m from '#messages'

// The paragraphs of a file most of which has no numbers: what they are called
// by, whatever has become of the text since.

export type Paragraph = Content['paragraphs'][number]

/** which of them some lines of the file stand in */
export const paragraphsOn = (
  paragraphs: readonly Paragraph[],
  lines: readonly string[],
): readonly Paragraph[] => {
  const own = new Set(lines)
  return paragraphs.filter((one) => one.lines.some((id) => own.has(id)))
}

/** several of them as one names them together: 第 2 段, 第 10 至 11 段 */
export const paragraphsNamed = (some: readonly Paragraph[]): string => {
  const runs: { path: string; from: number; to: number }[] = []
  for (const { path, seat } of some) {
    if (seat === null) continue
    const last = runs.at(-1)
    if (last?.path === path && last.to + 1 === seat) last.to = seat
    else runs.push({ path, from: seat, to: seat })
  }
  return runs
    .map(({ path, from, to }) =>
      [path, from === to ? m.clause_passage({ number: from }) : m.clause_passages({ from, to })]
        .filter((one) => one !== '')
        .join(' '),
    )
    .join(m.words_and())
}

/** them alone, as a text to be read */
export const textOfParagraphs = (paragraphs: readonly Paragraph[]): Text => ({
  rows: paragraphs.map(({ id, lines, text }) => ({
    ...newRow({ depth: 0, body: text, lines }),
    uid: id,
  })),
  dropped: [],
  arranged: false,
})

/** whether nothing in a text has a number to refer to it by */
export const isLoose = ({ rows }: Pick<Text, 'rows'>, paragraphs: readonly Paragraph[]): boolean =>
  paragraphs.length > 0 && rows.length > 0 && rows.every(({ label }) => label === '')
