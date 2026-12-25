import type { Span } from './reads.ts'

/** how many days before today a span of the record begins, on the batch's own calendar */
export const DAYS_BACK: Readonly<Record<Span, number>> = { today: 0, three: 2 }
