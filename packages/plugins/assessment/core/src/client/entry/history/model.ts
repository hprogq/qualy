import type { ReactNode } from 'react'
import type { ApiResult } from '@qualy/web-runtime/api'
import { assessmentApi } from '../../api.ts'

// A claim's account as it is told: what happened, grouped by the round it
// happened in.

/** one thing that happened, whatever kind of thing it was */
export interface Node {
  readonly key: string
  readonly at: string
  /** its place in the served ascending order, for same-instant ordering */
  readonly seq: number
  readonly kind: 'version' | 'act' | 'ask' | 'answer' | 'transition' | 'recognition'
  /** how loudly the thread marks it: a decision against you, or the newest word */
  readonly weight: 'plain' | 'strong' | 'alert'
  readonly render: () => ReactNode
}

/** a round's worth of nodes, or one thing that belongs to no round */
export type TrailItem =
  | {
      readonly kind: 'round'
      readonly key: string
      readonly at: string
      readonly round: Round
      readonly nodes: readonly Node[]
    }
  | { readonly kind: 'loose'; readonly key: string; readonly at: string; readonly node: Node }

export type History = ApiResult<typeof assessmentApi, 'assessment', 'getEntryHistory'>
export type Round = History['rounds'][number]
export type Revision = History['revisions'][number]
export type Supplement = Round['supplements'][number]

export type Recognition = NonNullable<History['recognitions']>[number]
