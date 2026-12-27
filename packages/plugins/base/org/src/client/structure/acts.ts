// What is asked for with some units: which act, and which of them. The page
// holds one of these at a time, and one place draws the window for it.

export type UnitAct =
  | { readonly kind: 'rename'; readonly ids: readonly [string] }
  | { readonly kind: 'copy'; readonly ids: readonly string[]; readonly into: string | null }
  | { readonly kind: 'move'; readonly ids: readonly string[] }
  | { readonly kind: 'retype'; readonly ids: readonly string[] }
  | { readonly kind: 'delete'; readonly ids: readonly string[] }

export type OnAct = (act: UnitAct) => void
