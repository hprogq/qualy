import {
  choiceLabel,
  displayDescription,
  displayTitle,
  inputOrder,
  kindOf,
  type AtomicSchema,
  type ChoiceSchema,
  type NormalizedInputSchema,
} from '@qualy/value-schema'

import { canonicalJson } from '../draft/content.ts'
import { constraintRules } from '../words/constraint-words.ts'
import { kindWords } from '../words/kind-words.ts'
import * as m from '#messages'

// What a proposal changes in what the formula is told, read off the two sets
// of parameters and said the way the table of parameters says one: its name,
// its kind, what it accepts. Whoever wrote the proposal is not asked.

/** one thing about a parameter that moved: what it is, how it was, how it is */
export interface ChangeLine {
  readonly label: string
  /** null: there was none, or the line says it all */
  readonly before: string | null
  readonly after: string | null
}

export interface ParameterChange {
  /** what the source calls it */
  readonly key: string
  /** its name as the page's language has it */
  readonly title: string
  readonly kind: 'added' | 'removed' | 'changed'
  readonly lines: readonly ChangeLine[]
}

export interface ParameterChanges {
  readonly parameters: readonly ParameterChange[]
  /** the parameters both have come in another order */
  readonly reordered: boolean
}

const same = (one: unknown, other: unknown) => canonicalJson(one) === canonicalJson(other)

/** a parameter in one line, as the table of parameters would have it */
const described = (schema: AtomicSchema, locale: string) =>
  [kindWords(kindOf(schema)), ...constraintRules(schema, locale)].join('　')

const labelsOf = (schema: ChoiceSchema, locale: string) =>
  new Map(schema.enum.map((value) => [value, choiceLabel(schema, value, locale)]))

/** what moved in a parameter both have */
const linesOf = (before: AtomicSchema, after: AtomicSchema, key: string, locale: string) => {
  const lines: ChangeLine[] = []
  const say = (label: string, was: string | null, now: string | null) =>
    lines.push({ label, before: was, after: now })
  const kinds = [kindOf(before), kindOf(after)] as const
  if (kinds[0] !== kinds[1]) {
    // another kind is another parameter in all but name: said whole
    say(m.parameters_kind(), described(before, locale), described(after, locale))
  } else if (kinds[0] === 'choice') {
    const was = labelsOf(before as ChoiceSchema, locale)
    const now = labelsOf(after as ChoiceSchema, locale)
    const added = [...now].filter(([value]) => !was.has(value)).map(([, label]) => label)
    const removed = [...was].filter(([value]) => !now.has(value)).map(([, label]) => label)
    if (added.length > 0) say(m.review_optionsAdded(), null, added.join('　'))
    if (removed.length > 0) say(m.review_optionsRemoved(), removed.join('　'), null)
    for (const [value, label] of now) {
      const old = was.get(value)
      if (old !== undefined && old !== label) say(m.review_optionRenamed(), old, label)
    }
    const kept = (list: Map<string, string>, other: Map<string, string>) =>
      [...list.keys()].filter((value) => other.has(value))
    if (!same(kept(was, now), kept(now, was))) say(m.review_optionsReordered(), null, null)
  } else {
    const was = constraintRules(before, locale)
    const now = constraintRules(after, locale)
    if (was.length === now.length) {
      // the same rules, each said beside what it was
      was.forEach((rule, index) => {
        if (rule !== now[index]) say(m.parameters_rule(), rule, now[index]!)
      })
    } else if (was.join() !== now.join()) {
      say(m.parameters_rule(), was.join('　') || null, now.join('　') || null)
    }
  }
  const titles = [displayTitle(before, key, locale), displayTitle(after, key, locale)] as const
  if (titles[0] !== titles[1]) say(m.parameters_title(), titles[0], titles[1])
  const notes = [displayDescription(before, locale), displayDescription(after, locale)] as const
  if (notes[0] !== notes[1]) say(m.review_description(), notes[0] ?? null, notes[1] ?? null)
  // it differs, and in nothing this page's language shows
  if (lines.length === 0) say(m.review_otherWords(), null, null)
  return lines
}

/** what the parameters of a proposal change in the ones they would replace */
export const parameterChanges = (
  before: NormalizedInputSchema,
  after: NormalizedInputSchema,
  locale: string,
): ParameterChanges => {
  const has = (schema: NormalizedInputSchema) => (key: string) =>
    Object.hasOwn(schema.properties, key)
  const told = inputOrder(after).flatMap((key): ParameterChange[] => {
    const schema = after.properties[key]!
    const title = displayTitle(schema, key, locale)
    if (!has(before)(key)) {
      const line = { label: m.parameters_rule(), before: null, after: described(schema, locale) }
      return [{ key, title, kind: 'added', lines: [line] }]
    }
    const old = before.properties[key]!
    return same(old, schema)
      ? []
      : [{ key, title, kind: 'changed', lines: linesOf(old, schema, key, locale) }]
  })
  const gone = inputOrder(before)
    .filter((key) => !has(after)(key))
    .map((key): ParameterChange => {
      const old = before.properties[key]!
      const line = { label: m.parameters_rule(), before: described(old, locale), after: null }
      return { key, title: displayTitle(old, key, locale), kind: 'removed', lines: [line] }
    })
  return {
    parameters: [...told, ...gone],
    reordered: !same(inputOrder(before).filter(has(after)), inputOrder(after).filter(has(before))),
  }
}
