import { broughtAhead } from '@qualy/ui/brought-ahead'

// The pages a question is set up on, brought once the paper stands: whoever
// comes to look at the questions of a round has no use for them.

const pages = broughtAhead(() => import('./SetupPage.tsx').then((one) => one.SetupPage))
export const SetupPage = pages.Part
export const fetchSetup = pages.bring
