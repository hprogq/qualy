import type { TreeGroup } from '../paper.ts'
import type { PaperTree } from './tree.ts'

/** the groups above one, outermost first, short of the paper itself */
export const pathOf = (tree: PaperTree, groupId: string | null): readonly TreeGroup[] => {
  const path: TreeGroup[] = []
  let at = groupId === null ? undefined : tree.groupOf(groupId)
  while (at !== undefined && at.parentGroupId !== null) {
    path.unshift(at)
    at = tree.groupOf(at.parentGroupId)
  }
  return path
}
