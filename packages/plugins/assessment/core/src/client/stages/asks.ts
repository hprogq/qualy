import { lazy } from 'react'

// What the page asks in a window over it. Each window is fetched when it is
// first asked, or once the page stands and nobody waits for it.

export type Ask =
  /** when a stage is to begin, said of it or of the one it ends; from where its edge was dragged to */
  | {
      readonly kind: 'time'
      readonly index: number
      readonly ending: boolean
      readonly dragged: number | null
    }
  | { readonly kind: 'enter'; readonly index: number }
  /** the times taken back, from this stage on */
  | { readonly kind: 'undate'; readonly index: number }
  /** this one and the next change places */
  | { readonly kind: 'swap'; readonly index: number; readonly up: boolean }
  | { readonly kind: 'drop'; readonly index: number }
  | { readonly kind: 'items'; readonly id: string }
  | { readonly kind: 'people'; readonly id: string }
  | { readonly kind: 'add' }

const layers = {
  time: () => import('./TimeDialog.tsx'),
  moves: () => import('./MoveDialogs.tsx'),
  scopes: () => import('./ScopeDialogs.tsx'),
}

export const TimeDialog = lazy(async () => ({ default: (await layers.time()).TimeDialog }))
export const EnterDialog = lazy(async () => ({ default: (await layers.moves()).EnterDialog }))
export const UndateDialog = lazy(async () => ({ default: (await layers.moves()).UndateDialog }))
export const SwapDialog = lazy(async () => ({ default: (await layers.moves()).SwapDialog }))
export const DropDialog = lazy(async () => ({ default: (await layers.moves()).DropDialog }))
export const ItemsDialog = lazy(async () => ({ default: (await layers.scopes()).ItemsDialog }))
export const PeopleDialog = lazy(async () => ({ default: (await layers.scopes()).PeopleDialog }))

export const fetchLayers = () => {
  // one that cannot be had now is asked for again when it is needed
  for (const layer of Object.values(layers)) void layer().catch(() => {})
}
