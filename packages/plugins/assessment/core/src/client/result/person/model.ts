import type { ReactNode } from 'react'
import type { ApiResult } from '@qualy/web-runtime/api'
import { assessmentApi } from '../../api.ts'

// Somebody whose account is open, as the parts of its page say them.

export type ParticipantDto = ApiResult<
  typeof assessmentApi,
  'assessment',
  'getParticipant'
>['participant']

/** who an account is of, as its column and its head both say it */
export interface PersonFacts {
  /** undefined while they are on their way */
  readonly participant: ParticipantDto | undefined
  readonly numberName: string
  readonly number: string
  /** where they stand, said from its own end; null where nothing of it is known */
  readonly unit: ReactNode
  readonly path: string
  /** how many steps of it this reader is not given the name of */
  readonly unknown: number
  readonly kind: string | undefined
  /** the day they came on the round, or were taken off it */
  readonly since: string
}

/** the two ways an account is read: what was filed, and what it came to */
export type Half = 'score' | 'entries'

/** what the column beside the work and the head over it both show */
export interface PersonShown {
  readonly facts: PersonFacts
  /**
   * Nobody to name: the name, the facts and the two halves stand down, and
   * the state in the work says why once; only the ways out stay.
   */
  readonly absent: string | undefined
  /** the key that takes them off the round or puts them back, where there is one */
  readonly standingKey: ReactNode
  readonly neighbors: ((seat: 'column' | 'head') => ReactNode) | undefined
  readonly halves: readonly {
    readonly key: Half
    readonly label: () => string
    readonly count: number | null
    readonly total: string | null
  }[]
  readonly view: Half
  readonly onView: (next: Half) => void
  readonly onBack: () => void
}
