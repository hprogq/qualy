import type { SupportedLocale } from '@qualy/i18n-contract'
import type { LinePart } from '../../entry/identity.ts'
import { spanOf } from '../batch/progress.ts'
import { stagePlace } from '../review/stage-words.ts'
import * as m from '#messages'

// What is said of a claim, in the words every page uses.

/** a step's own name, or who holds it where */
export interface StepName {
  readonly label: string | null
  readonly nodeName: string | null
  readonly roleNames: readonly string[]
}

export const stepWord = (step: StepName, listed: (items: readonly string[]) => string): string =>
  step.label ?? stagePlace(step, listed)

/** a length of time in its two largest units, the smaller left out when it is nothing */
export const spanWord = (ms: number): string => {
  const { unit, value, rest } = spanOf(ms)
  switch (unit) {
    case 'days':
      return rest > 0
        ? m.span_daysHours({ days: value, hours: rest })
        : m.span_days({ days: value })
    case 'hours':
      return rest > 0
        ? m.span_hoursMinutes({ hours: value, minutes: rest })
        : m.span_hours({ hours: value })
    case 'minutes':
      return m.span_minutes({ minutes: value })
    default:
      return m.span_moment()
  }
}

/** the same in its largest unit alone, where one glance down a list compares many of them */
export const briefSpan = (ms: number): string => {
  const { unit, value } = spanOf(ms)
  switch (unit) {
    case 'days':
      return m.span_days({ days: value })
    case 'hours':
      return m.span_hours({ hours: value })
    default:
      return spanWord(ms)
  }
}

/** one part of a claim's name: a word by itself, a figure with the name of its field */
export const partWord = (part: LinePart): string =>
  part.label === null ? part.value : m.entries_figure({ label: part.label, value: part.value })

/** sentences one after another, with the space between them that the language writes */
export const sentences = (said: readonly string[], locale: SupportedLocale): string =>
  said.join(locale === 'zh-CN' ? '' : ' ')

/** what a claim is called where one name is all there is room for */
export const titleOf = (name: readonly LinePart[], question: string): string =>
  name[0] === undefined ? question : partWord(name[0])

/** points as they are read: two places, and a true minus sign */
export const points = (value: string | number): string => {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return String(value)
  return parsed < 0 ? `−${(-parsed).toFixed(2)}` : parsed.toFixed(2)
}

/** a few of the changed fields by name, and how many more past them */
const FEW_FIELDS = 3
export const changedWord = (
  fields: readonly string[],
  listed: (items: readonly string[]) => string,
): string =>
  fields.length > FEW_FIELDS
    ? m.claims_changedMany({ fields: listed(fields.slice(0, FEW_FIELDS)), count: fields.length })
    : m.claims_changed({ fields: listed(fields) })
