import type { SupportedLocale } from '@qualy/i18n-contract'
import { inRanks } from '@qualy/table/ranks'
import type { OrgTypeRuleRef } from './index.ts'

export interface OrderedOrgNode {
  readonly id: string
  readonly name: string
  /** Absent in older projections; these nodes have the default position. */
  readonly sortOrder?: number | undefined
}

/** One sibling order for organization pages and pickers, in the document's fixed language. */
export function orgNodeOrder(locale: SupportedLocale) {
  // "Class 2" comes before "Class 10"
  const names = new Intl.Collator(locale, { numeric: true })
  return (a: OrderedOrgNode, b: OrderedOrgNode): number =>
    (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
    names.compare(a.name, b.name) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

/**
 * Units as they are read down a page: each after the one it stands under, and
 * beside each other in the one order there is. One whose parent is not among
 * them is where the reader's part of the organization begins, and says so.
 */
export const unitsAsRead = <Unit extends OrderedOrgNode & { readonly parentId: string | null }>(
  units: readonly Unit[],
  locale: SupportedLocale,
): readonly Unit[] => {
  const known = new Set(units.map(({ id }) => id))
  const under = new Map<string | null, Unit[]>()
  for (const unit of units.toSorted(orgNodeOrder(locale))) {
    const parentId = unit.parentId !== null && known.has(unit.parentId) ? unit.parentId : null
    const beside = under.get(parentId)
    const placed = parentId === unit.parentId ? unit : { ...unit, parentId }
    if (beside === undefined) under.set(parentId, [placed])
    else beside.push(placed)
  }
  const down = (parentId: string | null): readonly Unit[] =>
    (under.get(parentId) ?? []).flatMap((unit) => [unit, ...down(unit.id)])
  return down(null)
}

/**
 * The kinds of unit from the one at the top down, as far as the rules say
 * which stands under which; beside each other, in their own order. Every list
 * and every table that names them has them in this one.
 */
export const orgTypesInOrder = <
  Type extends { readonly id: string; readonly sortOrder: number; readonly name: string },
>(
  types: readonly Type[],
  rules: readonly OrgTypeRuleRef[],
): readonly Type[] =>
  inRanks(
    types.toSorted((a, b) => a.sortOrder - b.sortOrder),
    rules.map((rule) => [rule.parentTypeId, rule.childTypeId]),
  )
