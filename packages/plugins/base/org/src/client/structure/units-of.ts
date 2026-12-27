import type { PickedUnit } from '@qualy/web-table/unit-pick'
import type { TableUnit } from '@qualy/web-table/unit-lines'
import type { OrgShape } from '../shape.ts'

/** the units as the tree of the contents has them, each with how many people are there */
export const treeUnits = (shape: OrgShape): readonly TableUnit[] =>
  shape.nodes.map((node) => ({
    id: node.id,
    name: node.name,
    parentId: shape.byId.has(node.parentId ?? '') ? node.parentId : null,
    many: shape.people?.own(node.id) ?? 0,
    within: shape.people?.all(node.id) ?? 0,
  }))

/** and as one of them is chosen, with what kind each is */
export const pickedUnits = (shape: OrgShape): readonly PickedUnit[] =>
  treeUnits(shape).map((unit) => ({
    ...unit,
    kind: shape.typeById.get(shape.byId.get(unit.id)!.orgTypeId)?.name,
  }))
