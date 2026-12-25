import type { OwnClaims } from '../claims/own/use-own-claims.ts'
import type { ItemDto } from '../entry/model.ts'
import type { TreeSection } from './tree.ts'
import * as m from '#messages'

interface Choice {
  readonly path: string
  readonly full: boolean
  readonly items: readonly {
    readonly item: ItemDto
    readonly says: string
    readonly open: boolean
  }[]
}

/** the questions that take a claim, under the groups they stand in */
export const choicesOf = (
  own: OwnClaims,
  sections: readonly TreeSection[],
  find: string,
): readonly Choice[] => {
  const word = find.trim().toLocaleLowerCase()
  const choices: { path: string; full: boolean; items: Choice['items'][number][] }[] = []
  for (const section of sections) {
    /** the names over the line being read, one for each level it is deep */
    const over: { name: string; full: boolean }[] = []
    const heading = () =>
      [section.name, ...over.map((one) => one.name)].filter((one) => one !== '').join(' / ')
    for (const line of section.lines) {
      if (line.kind === 'part') {
        over.length = line.depth
        over.push({ name: line.name, full: line.full })
        continue
      }
      over.length = line.depth
      const { item } = line
      const gate = own.gates.get(item.id)?.create
      // one the stage has shut is no choice at all; one that is full still says so
      const full = item.maxEntries !== null && line.claims.length >= item.maxEntries
      if (item.status !== 'active' || gate?.state !== 'available') continue
      const path = heading()
      if (word !== '' && !`${path} ${item.title}`.toLocaleLowerCase().includes(word)) continue
      const choice = {
        item,
        open: !full,
        says:
          item.maxEntries === null
            ? line.claims.length === 0
              ? ''
              : m.mine_countUnlimited({ used: line.claims.length })
            : m.claims_place({ at: line.claims.length, of: item.maxEntries }),
      }
      const last = choices.at(-1)
      if (last?.path === path) last.items.push(choice)
      else choices.push({ path, full: over.at(-1)?.full ?? section.full, items: [choice] })
    }
  }
  return choices
}

/** whether there is anything to begin a claim on now */
export const mayBegin = (own: OwnClaims, sections: readonly TreeSection[]): boolean =>
  !own.closed && choicesOf(own, sections, '').length > 0
