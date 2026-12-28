import type { Remark } from '../document.ts'
import type { Archive } from './archive.ts'
import { allOf, elementsOf } from './xml.ts'

// What every office file has: parts, and beside each part a list of what it
// refers to.

/** a file is not a photo album: past these, whoever reads on has enough */
export const MOST_PICTURES = 8

/** a picture as one that can be sent, or null where it is none that can be read */
export type Pictures = (file: Uint8Array) => Promise<string | null>

/** where a part's references lead, by their id; nothing for what is outside the file */
export const targetsOf = (archive: Archive, part: string): ReadonlyMap<string, string> => {
  const cut = part.lastIndexOf('/') + 1
  const [folder, name] = [part.slice(0, cut), part.slice(cut)]
  return new Map(
    allOf(elementsOf(archive.text(`${folder}_rels/${name}.rels`)), 'Relationship').flatMap((to) => {
      const target = to.attributes['Target'] ?? ''
      return to.attributes['TargetMode'] === 'External' || target === ''
        ? []
        : [[to.attributes['Id'] ?? '', within(folder, target)] as const]
    }),
  )
}

/** a target is written from where the part is, or from the top */
const within = (folder: string, target: string): string => {
  if (target.startsWith('/')) return target.slice(1)
  const steps = folder.split('/').filter(Boolean)
  for (const step of target.split('/')) {
    if (step === '..') steps.pop()
    else if (step !== '.') steps.push(step)
  }
  return steps.join('/')
}

/** the pictures of one file, as many of them as are of any use */
export class Album {
  #taken = 0
  readonly #archive: Archive
  readonly #picture: Pictures
  readonly #remarks: Set<Remark>

  constructor(archive: Archive, picture: Pictures, remarks: Set<Remark>) {
    this.#archive = archive
    this.#picture = picture
    this.#remarks = remarks
  }

  async take(target: string | undefined): Promise<string | null> {
    const bytes = target ? this.#archive.part(target) : null
    const made = bytes === null || this.#taken >= MOST_PICTURES ? null : await this.#picture(bytes)
    if (made !== null) this.#taken += 1
    // one that is only linked to is nowhere in the file, and is no loss of ours
    else if (bytes !== null) this.#remarks.add('some-pictures-left-out')
    return made
  }
}

/** rows all as wide as the widest */
export const even = (rows: readonly (readonly string[])[]): string[][] => {
  const widest = Math.max(0, ...rows.map((row) => row.length))
  return rows.map((row) => [...row, ...Array<string>(widest - row.length).fill('')])
}
