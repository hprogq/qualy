import type { SupportedLocale } from '@qualy/i18n-contract'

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
