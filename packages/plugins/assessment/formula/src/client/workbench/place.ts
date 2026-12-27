// Where in a formula's editor somebody is, and how the address says it.
//
// One draft is written on, on a page for its code, one for its examples and one
// for its parameters; what became of it is a line of states, each of which is
// only read; and what somebody else proposes stands beside them until it is
// decided about. The address carries all of it, so a reload, a back press or a
// link lands on the same thing.

/** one state of the formula */
export type StatePlace =
  | { readonly kind: 'draft' }
  | { readonly kind: 'release'; readonly versionNo: number }
  | { readonly kind: 'revision'; readonly revisionNo: number }

export type Place =
  | { readonly kind: 'code' | 'examples' | 'parameters' | 'proposal' }
  /** null: whichever is worth looking at first */
  | { readonly kind: 'versions'; readonly of: StatePlace | null }

export const CODE: Place = { kind: 'code' }

const positive = (text: string | undefined): number | null => {
  const value = Number(text)
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

export const placeAt = (address: string): Place => {
  switch (address) {
    case 'examples':
    case 'parameters':
    case 'proposal':
      return { kind: address }
    case 'versions':
      return { kind: 'versions', of: null }
    case 'draft':
      return { kind: 'versions', of: { kind: 'draft' } }
  }
  const [kind, number] = address.split('-')
  const no = positive(number)
  if (kind === 'release' && no !== null) {
    return { kind: 'versions', of: { kind, versionNo: no } }
  }
  if (kind === 'revision' && no !== null) {
    return { kind: 'versions', of: { kind, revisionNo: no } }
  }
  return CODE
}

export const stateKey = (state: StatePlace): string =>
  state.kind === 'draft'
    ? 'draft'
    : state.kind === 'release'
      ? `release-${String(state.versionNo)}`
      : `revision-${String(state.revisionNo)}`

export const addressOf = (place: Place): string =>
  place.kind === 'code'
    ? ''
    : place.kind === 'versions'
      ? place.of === null
        ? 'versions'
        : stateKey(place.of)
      : place.kind
