// What the statistics of a round are asked for by, on the page as on the server.

/** what of them a file is made of */
export const STATISTIC_PARTS = ['scores', 'items', 'reviews'] as const
export type StatisticPart = (typeof STATISTIC_PARTS)[number]

/** the order units stand beside one another in */
export const UNIT_ORDERS = ['median', 'share', 'name'] as const
export type UnitOrder = (typeof UNIT_ORDERS)[number]

/** what looked at a conclusion once more */
export const AGAIN = ['later', 'appeal', 'reopen', 'anew'] as const
export type Again = (typeof AGAIN)[number]

/** the two ways a claim is reviewed (review/chain.ts) */
export const STEP_ROUTES = ['normal', 'escalation'] as const
