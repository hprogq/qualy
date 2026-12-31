import { broughtAhead } from '@qualy/ui/brought-ahead'

// What is read at length about a question, and what is chosen for it, opens
// over the page, and is brought once that stands.

const clauseWindow = broughtAhead(() =>
  import('./ClauseWindow.tsx').then((one) => one.ClauseWindow),
)
const dictionaryWindow = broughtAhead(() =>
  import('./DictionaryWindow.tsx').then((one) => one.DictionaryWindow),
)
const pickClauses = broughtAhead(() => import('./PickClauses.tsx').then((one) => one.PickClauses))
const pickDictionaries = broughtAhead(() =>
  import('./PickDictionaries.tsx').then((one) => one.PickDictionaries),
)
const laterCharter = broughtAhead(() =>
  import('./LaterCharter.tsx').then((one) => one.LaterCharter),
)
const laterDictionary = broughtAhead(() =>
  import('./LaterDictionary.tsx').then((one) => one.LaterDictionary),
)
const moveClauses = broughtAhead(() => import('./MoveClauses.tsx').then((one) => one.MoveClauses))
const draftPoints = broughtAhead(() => import('./DraftPoints.tsx').then((one) => one.DraftPoints))

export const ClauseWindow = clauseWindow.Part
export const DictionaryWindow = dictionaryWindow.Part
export const PickClauses = pickClauses.Part
export const PickDictionaries = pickDictionaries.Part
export const LaterCharter = laterCharter.Part
export const LaterDictionary = laterDictionary.Part
export const MoveClauses = moveClauses.Part
export const DraftPoints = draftPoints.Part

/** those the page a question goes by is set on may open */
export const windowsAhead = [
  clauseWindow,
  dictionaryWindow,
  pickClauses,
  pickDictionaries,
  laterCharter,
  laterDictionary,
  moveClauses,
  draftPoints,
] as const
