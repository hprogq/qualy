// The questions of a round under the groups they count in, however deep those
// go: what every list of questions beside a page is made from.

export interface QuestionGroup {
  readonly id: string
  readonly parentGroupId: string | null
  readonly name: string
}

/** a group with the questions that stand in it itself, and the groups inside it that hold any */
export interface Branch<Item> {
  readonly id: string
  readonly name: string
  readonly items: readonly Item[]
  readonly branches: readonly Branch<Item>[]
}

export interface QuestionTree<Item> {
  /** the questions that stand in no group a reader is told of */
  readonly loose: readonly Item[]
  readonly tops: readonly Branch<Item>[]
}

const JOIN = ' / '

/** a saved tree has no cycle; the bound keeps a bad one from hanging the page */
const DEEPEST = 32

export const questionTreeOf = <Item extends { readonly scoreGroupId: string }>(
  items: readonly Item[],
  groups: readonly QuestionGroup[],
): QuestionTree<Item> => {
  const known = new Set(groups.map((group) => group.id))
  const itemsOf = new Map<string | null, Item[]>()
  for (const item of items) {
    // a question whose group never arrived is still a question
    const at = known.has(item.scoreGroupId) ? item.scoreGroupId : null
    itemsOf.set(at, [...(itemsOf.get(at) ?? []), item])
  }
  const childrenOf = new Map<string | null, QuestionGroup[]>()
  for (const group of groups)
    childrenOf.set(group.parentGroupId, [...(childrenOf.get(group.parentGroupId) ?? []), group])
  // a group earns a place by holding questions, or a group that does
  const branchOf = (group: QuestionGroup, depth: number): readonly Branch<Item>[] => {
    const own = itemsOf.get(group.id) ?? []
    const branches = depth >= DEEPEST ? [] : under(group.id, depth + 1)
    return own.length + branches.length === 0
      ? []
      : [{ id: group.id, name: group.name, items: own, branches }]
  }
  const under = (id: string | null, depth: number) =>
    (childrenOf.get(id) ?? []).flatMap((group) => branchOf(group, depth))
  const tops = under(null, 0)
  const loose = itemsOf.get(null) ?? []
  // one group round all of them says nothing the page does not
  const [only] = tops
  return tops.length === 1 && only !== undefined && loose.length === 0
    ? { loose: only.items, tops: only.branches.map(settled) }
    : { loose, tops: tops.map(settled) }
}

/** the groups inside one, each told together with the only one it holds; a top group keeps its own name */
const settled = <Item>(branch: Branch<Item>): Branch<Item> => ({
  ...branch,
  branches: branch.branches.map((inner) => joined(settled(inner))),
})

/**
 * A group that holds nothing but one other group is told together with it: a
 * list only steps in where there is something to choose between.
 */
const joined = <Item>(branch: Branch<Item>): Branch<Item> => {
  const [only] = branch.branches
  return branch.items.length === 0 && branch.branches.length === 1 && only !== undefined
    ? { ...only, name: `${branch.name}${JOIN}${only.name}` }
    : branch
}

/** every question of a branch, those of the groups inside it included */
export const questionsIn = <Item>(branch: Branch<Item>): readonly Item[] => [
  ...branch.items,
  ...branch.branches.flatMap(questionsIn),
]

/** a branch with some of its questions left out, and whatever holds none any more */
export const pruned = <Item>(
  branch: Branch<Item>,
  keep: (item: Item) => boolean,
): Branch<Item> => ({
  ...branch,
  items: branch.items.filter(keep),
  branches: branch.branches
    .map((inner) => pruned(inner, keep))
    .filter((inner) => inner.items.length + inner.branches.length > 0),
})
