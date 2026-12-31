import { lazy } from 'react'

// What opens over the pages of the questions, brought once they stand and
// before anybody asks for it.

const load = () => import('./windows/PaperWindows.tsx')
export const PaperWindows = lazy(() => load().then((one) => ({ default: one.PaperWindows })))
export const fetchWindows = () => load()
