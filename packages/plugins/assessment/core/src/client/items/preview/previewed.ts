import type { HeldPart } from '../../../surfaces.ts'
import type { ItemDto } from '../../entry/model.ts'
import type { EditorProblem } from '../editor/draft/problem.ts'
import type { Contract, Draft } from '../editor/draft/shape.ts'
import type { configOf } from '../editor/draft/writing.ts'
import type { ContractState } from '../use-contract.ts'

/**
 * A question as the sheet beside it has it: as it is saved, on its own page,
 * and as it stands half changed where it is set up. Nothing that is tried
 * there changes anything of it.
 */
export interface Previewed {
  readonly batchId: string
  /** the question as it is saved; null while it never was */
  readonly item: ItemDto | null
  readonly draft: Draft
  readonly contract: Contract | null
  readonly contractState: ContractState
  /** as a save would send it */
  readonly config: ReturnType<typeof configOf>
  readonly itemType: string
  readonly problems: readonly EditorProblem[]
  /** what other plugins keep of it that is changed and not saved, by the name of each */
  readonly parts: Readonly<Record<string, HeldPart>>
}
