import type { LeftOut } from '../api.ts'
import { pageOfLine } from './paper-places.ts'

/** something that is in no clause, once however many pages it is printed on */
export interface Group {
  readonly first: number
  readonly text: string
  readonly why: LeftOut['why']
  readonly pages: readonly number[]
}

/** what is printed on every page is one thing, however many pages it is on */
export const groupsOf = (left: readonly LeftOut[]): readonly Group[] => {
  const groups = new Map<
    string,
    { first: number; text: string; why: LeftOut['why']; pages: Set<number> }
  >()
  for (const [at, { text, why, lines }] of left.entries()) {
    const key =
      why === 'furniture' ? `${why} ${text.replace(/\d+/gu, '#')}` : `${why} ${String(at)}`
    const known = groups.get(key) ?? { first: at, text, why, pages: new Set<number>() }
    for (const line of lines) known.pages.add(pageOfLine(line))
    groups.set(key, known)
  }
  return [...groups.values()].map((group) => ({ ...group, pages: [...group.pages] }))
}
