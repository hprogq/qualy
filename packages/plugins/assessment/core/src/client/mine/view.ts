import type { Claim } from '../claims/model.ts'
import type { OwnClaims } from '../claims/own/use-own-claims.ts'
import type { ItemDto } from '../entry/model.ts'
import type { MineQuery } from './list-query.ts'
import type { LogQuery } from './log-query.ts'
import type { ClaimPart } from './parts.ts'
import type { TreeSection } from './tree.ts'

/** what the page of claims is showing, handed to it as it is drawn at a desk or in the hand */
export interface MineView {
  readonly own: OwnClaims
  readonly sections: readonly TreeSection[]
  /** everything, the record of what was done, or a question */
  readonly scope: string
  readonly item: ItemDto | null
  /** the claims of what is open, those given up included */
  readonly here: readonly Claim[]
  readonly parts: readonly ClaimPart[]
  readonly query: MineQuery
  readonly asked: LogQuery
  readonly onLogged: (ids: readonly string[]) => void
}
