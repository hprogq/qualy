import type { SupportedLocale } from '@qualy/i18n-contract'
import type { LinePart } from '../../entry/identity.ts'
import { stagePlace } from '../review/stage-words.ts'
import * as m from '#messages'

export { briefSpan, spanWord } from '@qualy/web-runtime/span-words'
export { points } from '@qualy/web-table/points'

// What is said of a claim, in the words every page uses.

/** a step's own name, or who holds it where */
export interface StepName {
  readonly label: string | null
  readonly nodeName: string | null
  readonly roleNames: readonly string[]
}

export const stepWord = (step: StepName, listed: (items: readonly string[]) => string): string =>
  step.label ?? stagePlace(step, listed)

/** one part of a claim's name: a word by itself, a figure with the name of its field */
export const partWord = (part: LinePart): string =>
  part.label === null ? part.value : m.entries_figure({ label: part.label, value: part.value })

/** sentences one after another, with the space between them that the language writes */
export const sentences = (said: readonly string[], locale: SupportedLocale): string =>
  said.join(locale === 'zh-CN' ? '' : ' ')

/** what a claim is called where one name is all there is room for */
export const titleOf = (name: readonly LinePart[], question: string): string =>
  name[0] === undefined ? question : partWord(name[0])

/** a few of the changed fields by name, and how many more past them */
const FEW_FIELDS = 3
export const changedWord = (
  fields: readonly string[],
  listed: (items: readonly string[]) => string,
): string =>
  fields.length > FEW_FIELDS
    ? m.claims_changedMany({ fields: listed(fields.slice(0, FEW_FIELDS)), count: fields.length })
    : m.claims_changed({ fields: listed(fields) })
