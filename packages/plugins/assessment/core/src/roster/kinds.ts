// The words the roster's facts are kept and told by, on both sides of the wire.

/** what an act on the roster did to somebody */
export const PARTICIPANT_EVENT_KINDS = [
  'included',
  'excluded',
  'readmitted',
  'placement-synced',
  'placement-kept',
] as const
export type ParticipantEventKind = (typeof PARTICIPANT_EVENT_KINDS)[number]

/** why the organization has somebody nowhere */
export const NOWHERE = ['gone', 'disabled', 'unplaced'] as const
export type Nowhere = (typeof NOWHERE)[number]

/**
 * What became of somebody the organization has elsewhere than the round does,
 * as the one thing a list of them is narrowed by: another unit, another place
 * for the same unit, another kind of person, a unit beyond the reader, no
 * unit at all, or an account that is out of use.
 */
export const MOVED_AS = ['unit', 'above', 'type', 'beyond', 'nowhere', 'off'] as const
export type MovedAs = (typeof MOVED_AS)[number]
