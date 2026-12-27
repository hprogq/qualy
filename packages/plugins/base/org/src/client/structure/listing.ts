import { type HereColumn, tableHere } from '@qualy/table/here'
import { narrowingsOf } from '@qualy/table'
import { filterText, type TablePlace } from '@qualy/web-table/place'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type { OrgNode, OrgShape } from '../shape.ts'

// Every unit as a table: they are all here already, so narrowing and ordering
// them asks nobody.

export const LIST_ROWS = 50
export const COLUMNS = ['name', 'type', 'parent', 'under', 'people'] as const

/** how many units there are under one, at every level */
export const countsBelow = (shape: OrgShape): ReadonlyMap<string, number> => {
  const counts = new Map<string, number>()
  const walk = (node: OrgNode): number => {
    const below = (shape.childrenOf.get(node.id) ?? []).reduce((sum, kid) => sum + 1 + walk(kid), 0)
    counts.set(node.id, below)
    return below
  }
  for (const root of shape.roots) walk(root)
  return counts
}

export const listingOf = (
  shape: OrgShape,
  below: ReadonlyMap<string, number>,
  place: Pick<TablePlace, 'search' | 'filter' | 'sort' | 'page'>,
  locale: SupportedLocale,
) => {
  const named = new Intl.Collator(locale, { numeric: true })
  const { people } = shape
  const types = new Map(shape.types.map((type, at) => [type.id, at]))
  const nameOf = (id: string | null) => shape.byId.get(id ?? '')?.name ?? ''
  const columns: readonly HereColumn<OrgNode>[] = [
    {
      key: 'name',
      kind: 'person',
      said: (node) => node.name,
      compare: (a, b) => named.compare(a.name, b.name),
    },
    {
      key: 'type',
      kind: 'choice',
      said: (node) => node.orgTypeId,
      compare: (a, b) => (types.get(a.orgTypeId) ?? 0) - (types.get(b.orgTypeId) ?? 0),
    },
    {
      key: 'parent',
      kind: 'unit',
      said: (node) => (shape.byId.has(node.parentId ?? '') ? node.parentId : null),
      compare: (a, b) => named.compare(nameOf(a.parentId), nameOf(b.parentId)),
    },
    { key: 'under', kind: 'number', size: (node) => below.get(node.id) ?? 0 },
    ...(people === null
      ? []
      : [{ key: 'people', kind: 'number' as const, size: (node: OrgNode) => people.all(node.id) }]),
  ]
  const words = place.search.trim().toLowerCase()
  return tableHere({
    rows:
      words === ''
        ? shape.nodes
        : shape.nodes.filter((node) => node.name.toLowerCase().includes(words)),
    columns,
    narrowings:
      narrowingsOf(filterText(place.filter), new Set(columns.map(({ key }) => key))) ?? [],
    order: place.sort,
    page: place.page,
    limit: LIST_ROWS,
  })
}
