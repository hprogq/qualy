/** how a claim handed in stands: waiting for its owner in one of two ways, for a reviewer, or decided */
export const OTHER_STATES = ['asked', 'returned', 'review', 'refused', 'settled'] as const
export type OtherState = (typeof OTHER_STATES)[number]

/** the orders a person's other claims are read in: closest to the judged one first, or the latest */
export const OTHER_ORDERS = ['near', 'latest'] as const
export type OtherOrder = (typeof OTHER_ORDERS)[number]
