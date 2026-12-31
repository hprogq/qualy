import { broughtAhead } from '@qualy/ui/brought-ahead'

// A question tried out, for the page it is read on: with it come the form it
// is filled in with, its files and its calendars, and the list of the
// questions needs none of that.

const load = () => import('./Preview.tsx')
const sheet = broughtAhead(() => load().then((one) => one.PreviewSheet))
const rise = broughtAhead(() => load().then((one) => one.PreviewRise))
export const PreviewSheet = sheet.Part
export const PreviewRise = rise.Part
export const fetchPreview = () => Promise.all([sheet.bring(), rise.bring()])
