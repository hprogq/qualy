import { useQuery } from '@qualy/web-runtime/query'
import type { SlotAnswer, SlotSurface } from '@qualy/ui-contract'
import { PluginComponent, type PluginComponentProps } from './component-boundary.tsx'
import { identityOfManifest } from '../session/document-identity.ts'
import { resolveSurface, withSurfaces, type RegisteredComponent } from './registry.ts'
import { useRuntime, type Manifest } from '../runtime-context.tsx'

export type SlotReference = SlotAnswer<RegisteredComponent>

export type LoadSlotReference = (
  surface: SlotSurface,
  signal: AbortSignal,
) => Promise<SlotReference>

const QUERY = 'qualy:slot-reference'
const projectionOf = (manifest: Manifest, slot: string): string =>
  JSON.stringify((manifest.slots[slot] ?? []).map(({ id }) => id).sort())

/** The document's QueryClient supplies both deduplication and cancellation. */
export const staleSlotReference = (key: readonly unknown[], manifest: Manifest): boolean =>
  key[0] === QUERY &&
  (key[1] !== identityOfManifest(manifest) ||
    typeof key[2] !== 'string' ||
    key[3] !== projectionOf(manifest, key[2]))

/** the reading of one reference, the same ahead of its use as where it is used */
export const slotReferenceRead = (
  manifest: Manifest,
  { slot, id }: SlotSurface,
  load: LoadSlotReference,
) => ({
  queryKey: [QUERY, identityOfManifest(manifest), slot, projectionOf(manifest, slot), id],
  queryFn: ({ signal }: { readonly signal: AbortSignal }) =>
    load({ kind: 'slot', slot, id }, signal),
  staleTime: Infinity,
  retry: false,
})

export function SlotReferenceComponent({
  surface,
  load,
  ...props
}: Omit<PluginComponentProps, 'registry' | 'surface'> & {
  surface: SlotSurface
  load: LoadSlotReference
}) {
  const { manifest, registry } = useRuntime()
  const { slot, id } = surface
  const allowed = manifest.slots[slot]?.some((item) => item.id === id) === true
  const seeded = resolveSurface(registry, surface)
  const reference = useQuery({
    ...slotReferenceRead(manifest, surface, load),
    // Delivered references belong to this document too. A new route trims
    // its own registry; chrome still on screen must not fetch itself again
    // while that route replaces the outgoing layout.
    initialData:
      !allowed || seeded === undefined ? undefined : { kind: 'found' as const, component: seeded },
    enabled: allowed && seeded === undefined,
  })

  if (!allowed) return <>{props.missing}</>
  if (seeded !== undefined)
    return <PluginComponent {...props} surface={surface} registry={registry} />
  if (reference.isPending) return <>{props.loading}</>
  if (reference.isError)
    return (
      <>
        {props.fallback(() => {
          void reference.refetch()
        }, reference.error)}
      </>
    )
  if (reference.data.kind === 'denied') return <>{props.missing}</>
  const available =
    reference.data.kind === 'found'
      ? withSurfaces(registry, { slots: { [slot]: { [id]: reference.data.component } } })
      : registry
  return <PluginComponent {...props} surface={surface} registry={available} />
}
