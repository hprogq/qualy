import { broughtAhead } from '@qualy/ui/brought-ahead'

// The page what a question goes by is set on is one of several, and few who
// open a question come to it: it is brought once another of them stands.

const read = broughtAhead(() => import('./Document.tsx').then((one) => one.Document))
const judged = broughtAhead(() => import('./Notes.tsx').then((one) => one.Notes))
export const Document = read.Part
export const Notes = judged.Part
export const pageAhead = [read, judged] as const
