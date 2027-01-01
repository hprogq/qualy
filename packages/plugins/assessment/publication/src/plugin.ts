import { Context, type Effect } from 'effect'
import type { ScoringRuntimeCatalog } from '@qualy/plugin-assessment/plugin'
import type { BatchNotFound, ScoringUnavailable } from '@qualy/plugin-assessment/errors'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type { PublicationNotFound } from './errors.ts'

// What another plugin may read of the publications of a round, as far as the
// one who asks may: how each stands, and whose results are not the same in
// two of them. Nothing here makes, decides or ends one.

/** a publication, by what its pages head it with */
export interface PublicationTold {
  readonly id: string
  readonly name: string
  readonly state: 'draft' | 'scheduled' | 'open' | 'ended'
  readonly asOf: number
  readonly people: number
  readonly opensAt: number | null
  readonly closesAt: number | null
  /** what the reader came to in it, where they are in it and may see it */
  readonly ownTotal: string | null
}

export interface DifferenceTold {
  readonly name: string
  readonly number: string | null
  readonly unit: string | null
  /** in only one of the two, not to be added up in the other, or come to something else */
  readonly kind: 'joined' | 'left' | 'unscored' | 'changed'
  readonly from: string | null
  readonly to: string | null
  readonly placeFrom: number | null
  readonly placeTo: number | null
  readonly items: readonly { readonly title: string; readonly from: string; readonly to: string }[]
}

interface Paged<T> {
  readonly items: readonly T[]
  readonly total: number
  readonly page: number
}

export class PublicationReading extends Context.Service<
  PublicationReading,
  {
    /** every one there is for whoever publishes, and for anybody else those shown to them */
    readonly list: (
      batchId: string,
      page: { readonly page: number; readonly limit: number },
      as: Principal,
    ) => Effect.Effect<
      Paged<PublicationTold> & { readonly timezone: string; readonly publishes: boolean },
      BatchNotFound | AccessDenied
    >
    /** held against the one before it, or against the round as it is now; the largest first */
    readonly differences: (
      id: string,
      against: 'previous' | 'now',
      page: { readonly page: number; readonly limit: number },
      as: Principal,
    ) => Effect.Effect<
      Paged<DifferenceTold>,
      BatchNotFound | AccessDenied | PublicationNotFound | ScoringUnavailable,
      ScoringRuntimeCatalog
    >
  }
>()('@qualy/plugin-assessment-publication/PublicationReading') {}
