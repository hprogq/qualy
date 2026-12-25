// The kinds of everything the staff of a round is told by. Apart from the
// contract, for the page to read its address by without the whole of it.

export const LOSSES = ['narrowed', 'revoked', 'expired'] as const
export const CHANGE_KINDS = ['granted', 'widened', ...LOSSES] as const
export const CHANGE_STATES = ['pending', 'refused', 'accepted', 'read'] as const
export const CHANGE_ACTS = ['accept', 'refuse', 'reopen', 'read'] as const
export const STAFF_STATES = ['offered', 'off', 'temporary', 'refused', 'same'] as const
export const MARKS = ['off', 'held', 'temporary', 'offered', 'refused'] as const
export const LASTING = ['near', 'later', 'open'] as const
export const TEMPORARY_STATES = ['near', 'standing', 'over'] as const
export const DUTY_STANDINGS = ['vacant', 'ending', 'single', 'staffed'] as const
export const ACT_KINDS = [
  'taken-on',
  'accepted',
  'refused',
  'reopened',
  'appointed',
  'extended',
  'dismissed',
  'handed-over',
  'off',
  'on',
  'ended',
  'revoked',
  'expired',
  'narrowed',
] as const
export const ACT_GROUP_NAMES = ['organization', 'temporary', 'turned'] as const
