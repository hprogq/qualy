import { Context, type Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type { Principal } from '@qualy/rbac-contract'

// The people of an institution as far as somebody may read them, for a
// neighbour that tells of them in words.
//
// Everything is answered by what the pages of people are answered by: whoever
// may not read somebody there is told here that there is nobody. It changes
// nothing, and carries neither an address of the network nor an email.

export interface ReadUnit {
  readonly id: string
  readonly name: string
  /** null where the reader's part of the organization begins */
  readonly parentId: string | null
  readonly kind: string
  /** how many stand right at it, and not below it */
  readonly people: number
}

export interface ReadPersonLine {
  readonly id: string
  readonly name: string
  readonly number: string | null
  readonly type: string
  readonly unit: { readonly id: string; readonly name: string }
  readonly roles: readonly string[]
  /** comes in, never did yet, has no way in that is open to them, or switched off */
  readonly state: 'active' | 'never' | 'shut' | 'disabled'
}

export interface ReadPerson extends Omit<ReadPersonLine, 'roles' | 'state' | 'unit'> {
  /** where they stand, the outermost unit the reader may see first */
  readonly units: readonly string[]
  readonly unitId: string | null
  readonly disabled: boolean
  readonly lastSignInAt: number | null
  /** every way in there is, and how it stands for them */
  readonly waysIn: readonly {
    readonly name: string
    readonly open: boolean
    /** whether people of their kind may come in by it */
    readonly admits: boolean
    /** something has to be set or bound for them first; null where nothing has to */
    readonly ready: boolean | null
  }[]
}

export class PeopleReading extends Context.Service<
  PeopleReading,
  {
    /** the units the reader may read people at, as they are read down a page; null where there are none */
    readonly units: (
      as: Principal,
      locale: SupportedLocale,
    ) => Effect.Effect<readonly ReadUnit[] | null>
    /** by a name or a number, and at a unit and all below it */
    readonly find: (
      as: Principal,
      asked: {
        readonly search?: string | undefined
        readonly unitId?: string | undefined
        readonly page: number
        readonly pageSize: number
      },
    ) => Effect.Effect<{
      readonly items: readonly ReadPersonLine[]
      readonly total: number
      readonly page: number
    } | null>
    /** null for somebody who is not there, or is not theirs to read */
    readonly read: (as: Principal, userId: string) => Effect.Effect<ReadPerson | null>
  }
>()('@qualy/auth-contract/PeopleReading') {}
