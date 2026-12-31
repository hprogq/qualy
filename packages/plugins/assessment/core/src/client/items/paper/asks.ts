import type { ItemDto } from '../../entry/model.ts'
import type { TreeGroup } from '../paper.ts'
import type { VacantStep } from './dto.ts'
import type { PaperQuestion } from './tree.ts'
import type { Landing } from './use-carry.ts'

// What is asked over the paper of a round before it is done, or told of what
// waits: one of these at a time, in a window of its own.

export type PaperAsk =
  /** the outermost group: what the round is worth */
  | { readonly kind: 'paper'; readonly group: TreeGroup | null }
  | { readonly kind: 'group'; readonly group: TreeGroup }
  | { readonly kind: 'new-group'; readonly parentId: string }
  | { readonly kind: 'drop-group'; readonly group: TreeGroup }
  | { readonly kind: 'copy'; readonly item: ItemDto }
  /** to a group that is chosen there, or to where it was laid */
  | { readonly kind: 'move'; readonly item: ItemDto; readonly to: Landing | null }
  | { readonly kind: 'stop'; readonly item: ItemDto }
  | { readonly kind: 'resume'; readonly item: ItemDto }
  | { readonly kind: 'remove'; readonly question: PaperQuestion }
  | { readonly kind: 'vacant'; readonly step: VacantStep }
  /** for every question there is, or for the kinds of unit one of them asks for */
  | {
      readonly kind: 'stranded'
      readonly route: 'normal' | 'escalation'
      readonly of?: { readonly title: string; readonly levels: readonly string[] }
    }
  | { readonly kind: 'waiting' }

export type Ask = (ask: PaperAsk) => void
