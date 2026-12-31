import { trimAmount } from '../../../entry/model.ts'
import type { TreeGroup } from '../../paper.ts'
import type { PaperTree } from '../../paper/tree.ts'
import { groupNameOf } from '../../paper/words.ts'
import * as m from '#messages'

export interface GroupLine {
  readonly group: TreeGroup
  readonly name: string
  /** how deep it lies: the ones that add up into the total are at none */
  readonly depth: number
}

/** every group there is in the order of the paper, and the total itself after them */
export const groupLines = (tree: PaperTree): readonly GroupLine[] => {
  const lines: GroupLine[] = []
  const walk = (parentId: string, depth: number) => {
    for (const group of tree.kidsOf(parentId)) {
      lines.push({ group, name: groupNameOf(group.name), depth })
      walk(group.id, depth + 1)
    }
  }
  const { root } = tree
  if (root === undefined) return lines
  walk(root.id, 0)
  return [...lines, { group: root, name: m.items_groupWhole(), depth: 0 }]
}

export const mostWords = ({ cap }: TreeGroup): string =>
  cap === null ? m.setup_noCap() : m.setup_capped({ cap: trimAmount(cap) })
