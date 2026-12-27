import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { SlotSurface } from '@qualy/ui-contract'
import { resolveSurface } from './registry.ts'
import { slotReferenceRead } from './slot-reference.tsx'
import { useRuntime } from '../runtime-context.tsx'

/** where there is no saying when a page has nothing else to do, a while after it is there */
const SOON_MS = 300

/**
 * Fetches what fills some slots before anybody opens it, once the page has
 * nothing else to do: a tab, a panel or a column that is a press away has its
 * code by then, and is waited for only as long as what it reads.
 */
export function useSlotsAhead(...tokens: readonly { readonly key: string }[]): void {
  const { manifest, registry, loadSlotReference } = useRuntime()
  const queries = useQueryClient()
  const keys = tokens.map(({ key }) => key).join(' ')
  useEffect(() => {
    const fetchAll = () => {
      for (const slot of keys.split(' ')) {
        for (const { id } of manifest.slots[slot] ?? []) {
          const surface: SlotSurface = { kind: 'slot', slot, id }
          const carried = resolveSurface(registry, surface)
          if (carried !== undefined) void carried.preload?.().catch(() => {})
          else if (loadSlotReference !== undefined)
            void queries.prefetchQuery(slotReferenceRead(manifest, surface, loadSlotReference))
        }
      }
    }
    if (typeof requestIdleCallback === 'undefined') {
      const soon = setTimeout(fetchAll, SOON_MS)
      return () => clearTimeout(soon)
    }
    const idle = requestIdleCallback(fetchAll, { timeout: 2_000 })
    return () => cancelIdleCallback(idle)
  }, [keys, manifest, registry, loadSlotReference, queries])
}
