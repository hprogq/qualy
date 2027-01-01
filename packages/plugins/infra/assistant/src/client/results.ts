import { createContext, use } from 'react'
import type { Entry, Shown } from '../view.ts'

// What the steps of a conversation found, for its replies to show. A reply
// says where: `[what it is](card:3)` on a line of its own.

const LINE = /^\s*\[[^\]\n]*\]\(card:(\d+)\)\s*$/u
/** the same while it is still being written */
const BEGUN = /^\s*\[[^\]\n]*(?:\](?:\((?:c(?:a(?:r(?:d(?::\d*)?)?)?)?)?)?)?$/u

/** the number of the card this line stands for */
export const cardIn = (line: string): number | undefined => {
  const number = LINE.exec(line)?.[1]
  return number === undefined ? undefined : Number(number)
}
export const isCardBegun = (line: string): boolean => BEGUN.test(line)

/** a reply in the order it is read in: what it says, and the cards between */
export const piecesOf = (text: string): readonly (string | number)[] => {
  const pieces: (string | number)[] = []
  let said: string[] = []
  const close = () => {
    const words = said.join('\n').trim()
    if (words) pieces.push(words)
    said = []
  }
  for (const line of text.split('\n')) {
    const card = cardIn(line)
    if (card === undefined) {
      said.push(line)
      continue
    }
    close()
    // the same one is looked at once
    if (!pieces.includes(card)) pieces.push(card)
  }
  close()
  return pieces
}

export const resultsIn = (entries: readonly Entry[]): ReadonlyMap<number, Shown> =>
  new Map(
    entries.flatMap((entry) =>
      entry.kind === 'step' && entry.shows ? [[entry.shows.number, entry.shows] as const] : [],
    ),
  )
export const Results = createContext<ReadonlyMap<number, Shown>>(new Map())
export const useResult = (number: number | undefined): Shown | undefined => {
  const all = use(Results)
  return number === undefined ? undefined : all.get(number)
}
