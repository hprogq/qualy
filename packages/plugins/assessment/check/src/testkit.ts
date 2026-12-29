// For suites that put this plugin together with others, and for whoever
// measures its questions over made-up claims (tools/ai/review): what it does
// with material, without a server around it. Never a production import.

export { adviser, SOURCE } from './server/adviser.ts'
export { CheckDecisions, decisionsLayer } from './server/deciding.ts'
export { followed } from './server/following.ts'
export { LOOK, lookHandler } from './server/looking.ts'
export { checking, CHECK } from './ability.ts'
export { entities } from './db/entities.ts'
export { askingOf, type Asking } from './server/asking.ts'
export { conditionsFound, settingOf, valuesFound } from './server/judging.ts'
export { materialOf } from './server/material.ts'
export { type Other, repeatsFound, shortlisted } from './server/beside/repeats.ts'
export { toldOf } from './server/beside/told.ts'
