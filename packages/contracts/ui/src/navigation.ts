import type { ResolvedNavigationGroup, ResolvedNavigationItem } from './surfaces.ts'

/** some entries of a navigation under the heading they are filed by; the first may have none */
export interface FiledEntries {
  readonly id: string
  readonly label: string | undefined
  readonly items: readonly ResolvedNavigationItem[]
}

const byOrder = (one: { readonly order?: number }, other: { readonly order?: number }) =>
  (one.order ?? 0) - (other.order ?? 0)

/**
 * The entries of a navigation as they are read down: those nobody filed under
 * a heading that is there, and after them each heading with its own. One with
 * nothing under it is left out.
 */
export const filedEntries = (
  entries: readonly ResolvedNavigationItem[],
  groups: readonly ResolvedNavigationGroup[],
): readonly FiledEntries[] => {
  const known = new Set<string>(groups.map(({ id }) => id))
  const sorted = [...entries].sort(byOrder)
  return [
    {
      id: '',
      label: undefined,
      items: sorted.filter(({ group }) => group === undefined || !known.has(group)),
    },
    ...[...groups].sort(byOrder).map(({ id, label }) => ({
      id,
      label,
      items: sorted.filter(({ group }) => group === id),
    })),
  ].filter(({ items }) => items.length > 0)
}
