// A unit, a kind of unit and a rule between two kinds, as this plugin answers them.

/** the columns NODE_COLUMNS selects, as they come out of the database */
export interface NodeRow {
  id: string
  parentId: string | null
  orgTypeId: string
  name: string
  path: string
  depth: number
  sortOrder: number
}

/** a node as a caller sees it, with what they may do to it */
export type NodeRowPublic = {
  id: string
  parentId: string | null
  orgTypeId: string
  name: string
  path: string
  depth: number
  sortOrder: number
}

export interface NodeView {
  id: string
  parentId: string | null
  orgTypeId: string
  name: string
  path: string
  depth: number
  sortOrder: number
  manageable: boolean
  subtreeManageable: boolean
  /** whether the answer carries what is under this node, or only the node */
  subtreeVisible: boolean
}

export interface TypeRow {
  id: string
  name: string
  sortOrder: number
  createdAt: Date | string
}

export interface RuleRow {
  parentTypeId: string
  childTypeId: string
}
