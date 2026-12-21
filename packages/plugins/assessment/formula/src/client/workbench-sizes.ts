import { useCallback, useState } from 'react'
import { useHydrating } from '@qualy/web-runtime'

// How big the workbench's regions are, as the person last dragged them.
//
// A convenience of one viewer in one browser, so it lives in localStorage and
// every read and write is allowed to fail: a private window, blocked site data
// or a quota refusal simply gives the defaults back. The draft, a publication
// and a saved revision share one set, so looking at a version keeps the room
// the author arranged.

export interface WorkbenchSizes {
  /** the try-run column beside the source */
  readonly tryWidth: number
  /** the panel of tabs under both */
  readonly panelHeight: number
}

type StoredSizes = WorkbenchSizes & { readonly panelPinned?: boolean }

export const DEFAULT_WORKBENCH_SIZES: StoredSizes = {
  tryWidth: 460,
  panelHeight: 300,
}

const KEY = 'qualy.formula-workbench.sizes'
const LAYOUT_KEY = 'qualy.formula-workbench.layout'

/** The preferred split is independent of which one fits the window today. */
export type WorkbenchPlacement = 'auto' | 'side' | 'bottom'

const placementOf = (value: string | null): WorkbenchPlacement =>
  value === 'side' || value === 'bottom' ? value : 'auto'

export const useWorkbenchPlacement = () => {
  const hydrating = useHydrating()
  const [placement, setPlacement] = useState((): WorkbenchPlacement => {
    if (typeof window === 'undefined') return 'auto'
    try {
      return placementOf(localStorage.getItem(LAYOUT_KEY))
    } catch {
      return 'auto'
    }
  })
  const changePlacement = (value: string) => {
    const next = placementOf(value)
    setPlacement(next)
    try {
      localStorage.setItem(LAYOUT_KEY, next)
    } catch {
      // kept for this visit only
    }
  }
  return { placement: hydrating ? ('auto' as const) : placement, changePlacement }
}

const read = (): StoredSizes => {
  if (typeof window === 'undefined') return DEFAULT_WORKBENCH_SIZES
  try {
    const raw = localStorage.getItem(KEY)
    if (raw === null) return DEFAULT_WORKBENCH_SIZES
    const parsed = JSON.parse(raw) as Partial<Record<keyof StoredSizes, unknown>>
    const pick = (key: keyof WorkbenchSizes): number => {
      const value = parsed[key]
      return typeof value === 'number' && Number.isFinite(value) && value > 0
        ? value
        : DEFAULT_WORKBENCH_SIZES[key]
    }
    const panelHeight = pick('panelHeight')
    return {
      tryWidth: pick('tryWidth'),
      panelHeight,
      // A stored layout from before automatic height recorded both sizes
      // even when only the sidebar had been dragged.
      panelPinned:
        parsed.panelPinned === true || panelHeight !== DEFAULT_WORKBENCH_SIZES.panelHeight,
    }
  } catch {
    return DEFAULT_WORKBENCH_SIZES
  }
}

const write = (sizes: WorkbenchSizes): void => {
  try {
    localStorage.setItem(KEY, JSON.stringify(sizes))
  } catch {
    // kept for this visit only
  }
}

/** the sizes, a way to change one while dragging, and a way to keep what was settled on */
export const useWorkbenchSizes = () => {
  const hydrating = useHydrating()
  const [sizes, setSizes] = useState(read)
  const resize = useCallback(
    (key: keyof WorkbenchSizes, value: number, settle: boolean, reset = false) =>
      setSizes((previous) => {
        const next = {
          ...previous,
          [key]: Math.round(value),
          ...(key === 'panelHeight' ? { panelPinned: !reset } : {}),
        }
        if (settle) write(next)
        return next
      }),
    [],
  )
  // The server paints the default split. Restore this browser's split only
  // after React has taken over those nodes, or immediately on client navigation.
  return { sizes: hydrating ? DEFAULT_WORKBENCH_SIZES : sizes, resize }
}
