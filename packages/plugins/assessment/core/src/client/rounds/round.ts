import type { ReactNode } from 'react'
import type { ApiResult } from '@qualy/web-runtime/api'
import type { assessmentApi } from '../api.ts'
import { type FlowStage, stagesOf } from '../batch/flow.ts'

// A round as the page of them all is told of it.

export type FrontRounds = ApiResult<typeof assessmentApi, 'assessment', 'frontRounds'>
export type Round = FrontRounds['running']['items'][number]

/** its stages with both of their edges, without what is written about each */
export const stagesIn = (round: Pick<Round, 'timeline'>): readonly FlowStage[] =>
  stagesOf(round.timeline.map((stage) => ({ description: '', entryNote: '', ...stage })))

export const endedAtOf = ({ endedAt }: Round): number | null =>
  endedAt === null ? null : Date.parse(endedAt)

/**
 * The one in front of the others: the first of those under way, or the last
 * to end where none is; one still being set up where there is nothing else.
 */
export const inFrontOf = ({ running, drafts, ended }: FrontRounds): Round | undefined =>
  running.items[0] ?? ended.items[0] ?? drafts.items[0]

export interface Others {
  readonly running: FrontRounds['running']
  readonly drafts: FrontRounds['drafts']
  readonly ended: FrontRounds['ended']
}

/** all but the one in front, group by group */
export const othersThan = (front: Round, rounds: FrontRounds): Others => {
  const without = <Group extends { readonly items: readonly Round[]; readonly total: number }>(
    group: Group,
  ): Group =>
    group.items.some(({ id }) => id === front.id)
      ? {
          ...group,
          items: group.items.filter(({ id }) => id !== front.id),
          total: group.total - 1,
        }
      : group
  return {
    running: without(rounds.running),
    drafts: without(rounds.drafts),
    ended: without(rounds.ended),
  }
}

export const manyOf = ({ running, drafts, ended }: Others): number =>
  running.total + drafts.total + ended.total

/** what is looked for among all of them by its name, and what has come of it */
export interface Search {
  readonly sought: string
  readonly onSeek: (words: string) => void
  /** missing until the first words are answered: what stood there stays so long */
  readonly found: FrontRounds | undefined
  /** what is said where there is no answer to be had */
  readonly failed: ReactNode
}

export const answered = ({ sought, found, failed }: Search): boolean =>
  sought !== '' && (found !== undefined || Boolean(failed))

/** the most that stand in a corner of the page; from one more on they have a side of it */
export const FEW = 3

/** as many as there may be before the page can be looked at as a table */
export const NO_TABLE = 4
