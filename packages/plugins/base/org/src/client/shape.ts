import type { SupportedLocale } from '@qualy/i18n-contract'
import { orgNodeOrder } from '@qualy/org-contract'
import type { ApiResult } from '@qualy/web-runtime/api'
import { ranksOf } from '@qualy/web-table/layers'
import type { orgApi } from './api.ts'

// The organization as its pages hold it: the units, the kinds a unit can be,
// the rules saying which kind may stand under which, and how many people are
// where.

export type OrgNode = ApiResult<typeof orgApi, 'org', 'getTree'>['nodes'][number]
export type OrgType = ApiResult<typeof orgApi, 'org', 'listTypes'>['types'][number]
export type OrgRule = ApiResult<typeof orgApi, 'org', 'listRules'>['rules'][number]

export interface OrgShape {
  /** every unit the reader may see, from the top down and in the order it is read in */
  readonly nodes: readonly OrgNode[]
  readonly byId: ReadonlyMap<string, OrgNode>
  readonly childrenOf: ReadonlyMap<string, readonly OrgNode[]>
  readonly roots: readonly OrgNode[]
  /** the kinds from the one at the top down, as far as the rules say */
  readonly types: readonly OrgType[]
  readonly typeById: ReadonlyMap<string, OrgType>
  readonly rules: readonly OrgRule[]
  readonly unitsOf: ReadonlyMap<string, readonly OrgNode[]>
  /** how many units of one kind stand right under units of another */
  readonly pairs: (parentTypeId: string, childTypeId: string) => number
  /** the kind the whole organization is of, which stands under nothing */
  readonly rootTypeId: string | null
  /** how many people are right at a unit, and at it with everything below; null where it is not told */
  readonly people: {
    readonly own: (id: string) => number
    readonly all: (id: string) => number
  } | null
}

const pairOf = (parent: string, child: string) => `${parent}/${child}`

/** the kinds in the order they stand under one another, and in their own order beside each other */
export const typesInOrder = (
  types: readonly OrgType[],
  rules: readonly OrgRule[],
): readonly OrgType[] => {
  const known = new Set(types.map(({ id }) => id))
  const links = rules
    .filter((rule) => known.has(rule.parentTypeId) && known.has(rule.childTypeId))
    .map((rule) => [rule.parentTypeId, rule.childTypeId] as const)
  const rank = ranksOf([...known], links)
  const leads = new Set(links.map(([parent]) => parent))
  return types.toSorted(
    (a, b) =>
      rank.get(a.id)! - rank.get(b.id)! ||
      Number(leads.has(b.id)) - Number(leads.has(a.id)) ||
      a.sortOrder - b.sortOrder,
  )
}

export const shapeOf = (input: {
  readonly locale: SupportedLocale
  readonly nodes: readonly OrgNode[]
  readonly rootIds: readonly string[]
  readonly types: readonly OrgType[]
  readonly rules: readonly OrgRule[]
  readonly headcounts: Readonly<Record<string, number>> | null
}): OrgShape => {
  const order = orgNodeOrder(input.locale)
  const byId = new Map(input.nodes.map((node) => [node.id, node]))
  const starts = new Set(input.rootIds)
  const childrenOf = new Map<string, OrgNode[]>()
  for (const node of input.nodes.toSorted(order)) {
    // where the reader's own part of it begins is at the top, never under
    // another unit they see: a grant over one unit alone can be right above
    // the units of another
    if (node.parentId === null || starts.has(node.id) || !byId.has(node.parentId)) continue
    const siblings = childrenOf.get(node.parentId)
    if (siblings === undefined) childrenOf.set(node.parentId, [node])
    else siblings.push(node)
  }
  const roots = input.rootIds.flatMap((id) => byId.get(id) ?? []).toSorted(order)
  const nodes: OrgNode[] = []
  const totals = new Map<string, number>()
  const { headcounts } = input
  const walk = (node: OrgNode): number => {
    nodes.push(node)
    let all = headcounts?.[node.id] ?? 0
    for (const child of childrenOf.get(node.id) ?? []) all += walk(child)
    totals.set(node.id, all)
    return all
  }
  for (const root of roots) walk(root)

  const unitsOf = new Map<string, OrgNode[]>()
  const pairs = new Map<string, number>()
  for (const node of nodes) {
    unitsOf.set(node.orgTypeId, [...(unitsOf.get(node.orgTypeId) ?? []), node])
    const parent = node.parentId === null ? undefined : byId.get(node.parentId)
    if (parent === undefined) continue
    const pair = pairOf(parent.orgTypeId, node.orgTypeId)
    pairs.set(pair, (pairs.get(pair) ?? 0) + 1)
  }
  const types = typesInOrder(input.types, input.rules)
  return {
    nodes,
    byId,
    childrenOf,
    roots,
    types,
    typeById: new Map(types.map((type) => [type.id, type])),
    rules: input.rules,
    unitsOf,
    pairs: (parent, child) => pairs.get(pairOf(parent, child)) ?? 0,
    rootTypeId: nodes.find((node) => node.parentId === null)?.orgTypeId ?? null,
    people:
      headcounts === null
        ? null
        : { own: (id) => headcounts[id] ?? 0, all: (id) => totals.get(id) ?? 0 },
  }
}

/** the units above one, from where the reader's part of the organization begins */
export const aboveOf = (shape: OrgShape, id: string): readonly OrgNode[] => {
  const line: OrgNode[] = []
  const met = new Set<string>()
  for (
    let at = shape.byId.get(shape.byId.get(id)?.parentId ?? '');
    at !== undefined && !met.has(at.id);
    at = shape.byId.get(at.parentId ?? '')
  ) {
    met.add(at.id)
    line.unshift(at)
  }
  return line
}

/** a unit and everything under it, from the top down */
export const withinOf = (shape: OrgShape, id: string): readonly OrgNode[] => {
  const node = shape.byId.get(id)
  if (node === undefined) return []
  return [node, ...(shape.childrenOf.get(id) ?? []).flatMap((child) => withinOf(shape, child.id))]
}

/** the kinds that may stand under a kind, in the order of the kinds */
export const childTypesOf = (shape: OrgShape, typeId: string): readonly OrgType[] => {
  const allowed = new Set(
    shape.rules.filter((rule) => rule.parentTypeId === typeId).map((rule) => rule.childTypeId),
  )
  return shape.types.filter(({ id }) => allowed.has(id))
}

export const parentTypesOf = (shape: OrgShape, typeId: string): readonly OrgType[] => {
  const allowed = new Set(
    shape.rules.filter((rule) => rule.childTypeId === typeId).map((rule) => rule.parentTypeId),
  )
  return shape.types.filter(({ id }) => allowed.has(id))
}

/** whether a kind stands somewhere below another, by these rules: the other way round would close a circle */
export const standsBelow = (
  rules: readonly OrgRule[],
  typeId: string,
  aboveId: string,
): boolean => {
  const met = new Set<string>()
  const walk = (id: string): boolean => {
    if (id === typeId) return true
    if (met.has(id)) return false
    met.add(id)
    return rules.some((rule) => rule.parentTypeId === id && walk(rule.childTypeId))
  }
  return typeId !== aboveId && walk(aboveId)
}
