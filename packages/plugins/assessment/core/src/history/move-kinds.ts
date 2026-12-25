// What an operation on a round may have been, as far as one person's total
// goes: said on the wire, and worded by the page that lists them.

export const MOVE_KINDS = [
  /** what everybody had when the round began, or when this person came into it */
  'begun',
  'joined',
  // ---- about claims of theirs ----
  'approved',
  'recorded',
  'counted',
  'redetermined',
  'revoked',
  'given-up',
  'returned',
  // ---- about the paper ----
  'item-granted',
  'item-rescored',
  'item-moved',
  'item-stopped',
  'item-restored',
  'group-limited',
  'group-moved',
] as const
export type MoveKind = (typeof MOVE_KINDS)[number]
