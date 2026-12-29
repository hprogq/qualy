import { pageOfLine } from '../paper-places.ts'
import type { LeftOut } from './state.ts'
import * as m from '#messages'

/** what of a file is in none of its clauses, as many things as there are to be put back */
interface Left {
  readonly key: string
  readonly name: string
  readonly where: string
  /** which of what was left out they are */
  readonly places: readonly number[]
}

const PAGE_NUMBER = /^[\s\p{P}\p{S}\p{N}]*$/u

const whereOf = (lines: readonly string[], paged: boolean): string => {
  const pages = [...new Set(lines.map(pageOfLine))]
  if (!paged || pages.length === 0) return ''
  return pages.length === 1
    ? m.page_name({ page: pages[0]! })
    : m.left_pageRange({ from: pages[0]!, to: pages.at(-1)! })
}

export const leftIn = (dropped: readonly LeftOut[], paged: boolean): readonly Left[] => {
  const all = dropped.map((one, at) => ({ ...one, at }))
  const of = (why: LeftOut['why']) => all.filter((one) => one.why === why)
  const single = (why: LeftOut['why'], name: string): Left[] =>
    of(why).map(({ at, lines }) => ({
      key: `${why}-${String(at)}`,
      name,
      where: whereOf(lines, paged),
      places: [at],
    }))
  const around = of('furniture')
  const numbers = around.filter(({ text }) => PAGE_NUMBER.test(text))
  const running = around.filter(({ text }) => !PAGE_NUMBER.test(text))
  const together = (key: string, name: string, some: typeof around): Left[] =>
    some.length === 0
      ? []
      : [
          {
            key,
            name,
            where: m.left_many({ count: some.length }),
            places: some.map(({ at }) => at),
          },
        ]
  return [
    ...single('letter', m.left_letter()),
    ...together('contents', m.left_contents(), of('contents')),
    ...single('closing', m.left_closing()),
    ...of('arranged').map(({ at, clauses = [] }) => ({
      key: `arranged-${String(at)}`,
      name: m.left_arranged(),
      where: m.text_paragraphs({ count: clauses.length }),
      places: [at],
    })),
    ...together('running', m.left_running(), running),
    ...together('numbers', m.left_numbers(), numbers),
    // what somebody took out, by how it begins, and the last of them first
    ...of('removed')
      .map(({ at, text, lines }) => ({
        key: `removed-${String(at)}`,
        name: text.replaceAll(/\s*\n\s*/gu, ' ').slice(0, 60),
        where: whereOf(lines, paged),
        places: [at],
      }))
      .toReversed(),
  ]
}
