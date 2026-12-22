import type { CapabilityState } from '../api.ts'
import * as m from '#messages'

// What has changed since the terms were last confirmed, by the kind of
// condition: the reader is told which kind moved, and from what to what
// where both can still be named.

const KINDS = {
  agreement: m.condition_agreement,
  destination: m.condition_destination,
  operator: m.condition_operator,
  purpose: m.condition_purpose,
  data: m.condition_data,
  operation: m.condition_operation,
  retention: m.condition_retention,
  basis: m.condition_basis,
} as const
type Kind = keyof typeof KINDS

// a confirmation older than the paired destination kept its two halves apart
const kindOf = (key: string): Kind => {
  const kind = key.slice(0, key.indexOf(':'))
  return kind in KINDS ? (kind as Kind) : 'destination'
}

export interface ConditionChange {
  readonly kind: Kind
  readonly name: string
  readonly before: readonly string[]
  readonly after: readonly string[]
}

export function conditionChanges(state: CapabilityState): readonly ConditionChange[] {
  // one that lapsed without a successor narrows the terms and changes nothing
  const kinds = [...new Set(state.added.map(kindOf))]
  const said = (
    keys: readonly string[],
    from: readonly { readonly key: string; readonly label: string }[],
    kind: Kind,
  ) =>
    keys
      .filter((key) => kindOf(key) === kind)
      .flatMap((key) => {
        const label = from.find((x) => x.key === key)?.label
        // a condition whose words were not kept answers with its own key
        return label === undefined || label === key ? [] : [label]
      })
  return kinds.map((kind) => ({
    kind,
    name: KINDS[kind](),
    before: said(state.removed, state.previous, kind),
    after: said(state.added, state.conditions, kind),
  }))
}
