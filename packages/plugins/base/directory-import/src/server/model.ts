import type { OrgNodeRef } from '@qualy/org-contract'
import type { AttachmentMeta } from '@qualy/plugin-storage/server'
import type { SheetTable } from '@qualy/spreadsheet'
import type { ImportMapping, ResolvedChain } from './mapping.ts'
import type { ImportIssue, JudgedRow } from './plan.ts'

// What an import is asked to do, and what it found it would do.

export const MANAGE = 'auth.user.manage'

export const MANAGE_TREE = 'org.tree.manage'

export interface ImportRequest {
  readonly attachmentId: string
  readonly sheet: string
  readonly headerRow: number
  readonly userTypeId: string
  readonly mapping: ImportMapping
}

export interface ResolvedNode {
  readonly key: string
  readonly path: string
  readonly depth: number
  readonly orgTypeId: string
  readonly name: string
  readonly parentKey: string | null
  /** the unit as it stands, when it does */
  readonly existing: OrgNodeRef | null
  readonly conflict: boolean
}

export interface Plan {
  readonly meta: AttachmentMeta
  readonly chain: ResolvedChain
  readonly table: SheetTable
  readonly rows: readonly JudgedRow[]
  readonly nodes: readonly ResolvedNode[]
  readonly nodeByKey: ReadonlyMap<string, ResolvedNode>
  /** per complete row, what would happen to the person */
  readonly people: readonly {
    readonly row: JudgedRow
    readonly disposition: 'create' | 'existing'
    readonly existingId: string | null
    readonly leafKey: string | null
  }[]
  readonly issues: readonly ImportIssue[]
  readonly fingerprint: string
}

export const PATH_SEPARATOR = ' / '

/** the reader's own words for where a unit is: names from the anchor down */
export const pathOf = (anchorPath: string, names: readonly string[]) =>
  [anchorPath, ...names].join(PATH_SEPARATOR)
