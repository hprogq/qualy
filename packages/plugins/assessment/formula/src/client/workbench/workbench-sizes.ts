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

export const DEFAULT_WORKBENCH_SIZES: WorkbenchSizes = { tryWidth: 460, panelHeight: 300 }

const KEY = 'qualy.formula-workbench.sizes'

const read = (): WorkbenchSizes => {
  if (typeof window === 'undefined') return DEFAULT_WORKBENCH_SIZES
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<
      Record<keyof WorkbenchSizes, unknown>
    >
    const pick = (key: keyof WorkbenchSizes): number => {
      const value = kept[key]
      return typeof value === 'number' && Number.isFinite(value) && value > 0
        ? value
        : DEFAULT_WORKBENCH_SIZES[key]
    }
    return { tryWidth: pick('tryWidth'), panelHeight: pick('panelHeight') }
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

/** the sizes, and a way to change one while dragging and to keep what was settled on */
export const useWorkbenchSizes = () => {
  const hydrating = useHydrating()
  const [sizes, setSizes] = useState(read)
  const resize = useCallback(
    (key: keyof WorkbenchSizes, value: number, settle: boolean) =>
      setSizes((previous) => {
        const next = { ...previous, [key]: Math.round(value) }
        if (settle) write(next)
        return next
      }),
    [],
  )
  // The server paints the default split. Restore this browser's split only
  // after React has taken over those nodes, or immediately on client navigation.
  return { sizes: hydrating ? DEFAULT_WORKBENCH_SIZES : sizes, resize }
}
