import {
  choiceLabel,
  displayDescription,
  displayTitle,
  inputOrder,
  kindOf,
  type AtomicSchema,
  type ChoiceSchema,
  type NormalizedAtomicSchema,
  type NormalizedInputSchema,
} from '@qualy/value-schema'

import { constraintRules } from '../constraint-words.ts'
import { kindWords } from '../kind-words.ts'
import * as m from '#messages'

// What a proposed source changes in what the formula takes and gives, read
// off the two contracts the compiler extracted and said the way the
// contract table says a parameter: its name, its kind, what it accepts.
// Whoever wrote the proposal is not asked what it changed.

export interface Contract {
  readonly inputSchema: NormalizedInputSchema
  readonly outputSchema: NormalizedAtomicSchema
}

/** one thing about a parameter that moved: what it is, how it was, how it is */
export interface ChangeLine {
  readonly label: string
  /** null: there was none, or the line says it all */
  readonly before: string | null
  readonly after: string | null
}

export interface ParameterChange {
  /** the parameter's key in the source; null for the output */
  readonly key: string | null
  /** its name as the page's language has it */
  readonly title: string
  readonly kind: 'added' | 'removed' | 'changed'
  readonly lines: readonly ChangeLine[]
}

export interface ContractChanges {
  readonly parameters: readonly ParameterChange[]
  /** the parameters both have come in another order */
  readonly reordered: boolean
}

/** a value with its keys in one order, so two spellings of one schema compare equal */
const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value !== null && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
        )
      : value

const same = (a: unknown, b: unknown) =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))

/** a parameter in one line, as the contract table would have it */
const described = (schema: AtomicSchema, locale: string) =>
  [kindWords(kindOf(schema)), ...constraintRules(schema, locale)].join('　')

const labelsOf = (schema: ChoiceSchema, locale: string) =>
  new Map(schema.enum.map((value) => [value, choiceLabel(schema, value, locale)]))

/** what moved in one schema both contracts have */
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
    if (added.length > 0) say(m.review_optionsAdded(), null, added.join(' / '))
    if (removed.length > 0) say(m.review_optionsRemoved(), removed.join(' / '), null)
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

/** what a proposed contract changes in the one it would replace */
export const contractChanges = (
  before: Contract | null,
  after: Contract,
  locale: string,
): ContractChanges => {
  // with nothing before, nothing changed: the contract table says what there is
  if (before === null) return { parameters: [], reordered: false }
  const was = before.inputSchema.properties
  const now = after.inputSchema.properties
  const parameters: ParameterChange[] = []
  for (const key of inputOrder(after.inputSchema)) {
    const schema = now[key]
    if (schema === undefined) continue
    const old = was[key]
    const title = displayTitle(schema, key, locale)
    if (old === undefined) {
      parameters.push({
        key,
        title,
        kind: 'added',
        lines: [{ label: m.parameters_rule(), before: null, after: described(schema, locale) }],
      })
    } else if (!same(old, schema)) {
      parameters.push({ key, title, kind: 'changed', lines: linesOf(old, schema, key, locale) })
    }
  }
  for (const key of inputOrder(before.inputSchema)) {
    const old = was[key]
    if (old === undefined || now[key] !== undefined) continue
    parameters.push({
      key,
      title: displayTitle(old, key, locale),
      kind: 'removed',
      lines: [{ label: m.parameters_rule(), before: described(old, locale), after: null }],
    })
  }
  if (!same(before.outputSchema, after.outputSchema)) {
    parameters.push({
      key: null,
      title: m.parameters_output(),
      kind: 'changed',
      lines: linesOf(before.outputSchema, after.outputSchema, '', locale),
    })
  }
  const shared = (schema: NormalizedInputSchema, other: Contract) =>
    inputOrder(schema).filter((key) => other.inputSchema.properties[key] !== undefined)
  return {
    parameters,
    reordered: !same(shared(before.inputSchema, after), shared(after.inputSchema, before)),
  }
}
