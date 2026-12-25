import { lazy } from 'react'

// What opens over a list of claims: the drawer of one, its form, and the
// dialogs that appeal and answer. A page that lists claims does not wait for
// them; they are asked for once it stands, or once the reader reaches for a
// claim, so that by the press they are mostly there.

const load = {
  sheet: () => import('./OwnClaimSheet.tsx'),
  missing: () => import('../../entry/MissingClaimSheet.tsx'),
  form: () => import('../../entry/EntryDialog.tsx'),
  appeal: () => import('../../entry/AppealDialog.tsx'),
  answer: () => import('../../entry/SupplementAnswerDialog.tsx'),
}

export const OwnClaimSheet = lazy(() =>
  load.sheet().then((module) => ({ default: module.OwnClaimSheet })),
)
export const MissingClaimSheet = lazy(() =>
  load.missing().then((module) => ({ default: module.MissingClaimSheet })),
)
export const EntryDialog = lazy(() =>
  load.form().then((module) => ({ default: module.EntryDialog })),
)
export const AppealDialog = lazy(() =>
  load.appeal().then((module) => ({ default: module.AppealDialog })),
)
export const SupplementAnswerDialog = lazy(() =>
  load.answer().then((module) => ({ default: module.SupplementAnswerDialog })),
)

/** brings them all without showing any; one that cannot be had is asked for again when it opens */
export const fetchLayers = () => {
  for (const one of Object.values(load)) one().catch(() => {})
}
