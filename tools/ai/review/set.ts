import fs from 'node:fs'
import path from 'node:path'

// Claims of many kinds of organisations, each with files that say something
// about it and what is right about it. Everybody and everything in them is
// made up. The questions put to a model were written over the first set; the
// others were not looked at before the questions were settled, and a set that
// was used to change them is no measure of them any more.

type Says = 'same' | 'differs' | 'unsaid'
type Value = string | number | boolean

export interface Field {
  readonly key: string
  readonly label: string
  readonly type: 'text' | 'code' | 'date' | 'number' | 'yesno' | 'choice'
  readonly help?: string
  readonly options?: readonly string[]
  /** whoever judges settles it, beginning with what was filed */
  readonly decided?: boolean
}

export interface Point {
  readonly kind: 'condition' | 'method'
  readonly text: string
}

export interface SetClaim {
  readonly id: string
  readonly set: 'first' | 'second' | 'third' | 'fourth' | 'fifth'
  /** the kind of organisation it is from, or what is awkward about it */
  readonly area: string
  readonly files: readonly string[]
  readonly question: {
    readonly title: string
    readonly rule: string | null
    readonly fields: readonly Field[]
    readonly points: readonly Point[]
    /** what holds for every question of the round */
    readonly round?: readonly Point[]
  }
  readonly person: string
  /** the person as the system has them here, where it is not as usual */
  readonly as?: { readonly number?: string; readonly units?: readonly string[] }
  readonly filed: Readonly<Record<string, Value>>
  /** what may be said of a field, and of `subject`, whose claim it is */
  readonly marks: Readonly<Record<string, readonly Says[]>>
  /** what whoever judges would settle on */
  readonly values: Readonly<Record<string, Value>>
  /** the points of the question it does not meet, from 1 */
  readonly unmet: readonly number[]
  /** and those it may be said not to meet */
  readonly mayBeUnmet?: readonly number[]
  /** the ones it has to be said to meet, where that is what is measured */
  readonly met?: readonly number[]
  /** words one of which a remark on the material has to have */
  readonly notice?: readonly string[]
  readonly mayBeNoticed?: boolean
}

interface Person {
  readonly number: string
  /** every unit they belong to, the outermost first */
  readonly units: readonly string[]
  readonly kind: string
}

const here = import.meta.dirname
export const SET = JSON.parse(fs.readFileSync(path.join(here, 'claims.json'), 'utf8')) as {
  readonly range: readonly [string, string]
  readonly people: Readonly<Record<string, Person>>
  readonly claims: readonly SetClaim[]
}

/** the page a file is drawn from, and how it is looked at: `skill-poor` is `skill`, hard to read */
export const paperOf = (file: string): { readonly page: string; readonly look: string } => {
  const at = file.lastIndexOf('-')
  return { page: file.slice(0, at), look: file.slice(at + 1) }
}
export const pagePath = (page: string): string => path.join(here, 'papers', `${page}.html`)
