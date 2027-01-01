import { Context, type Effect } from 'effect'
import type { Text } from '@qualy/text'
import type { Principal } from './index.ts'
import type { AccessDenied } from './effect.ts'

// Who holds which role and why somebody may do something, as far as the
// reader may see it, for a neighbour that tells of it in words. Each is
// answered, and refused, as the page of it is.

/** where a role is held */
export interface HeldAt {
  /** null for all of the institution */
  readonly unit: { readonly id: string; readonly name: string } | null
  readonly below: boolean
}

export interface ReadRole {
  readonly id: string
  readonly name: string
  /** switched off: whoever holds it has nothing from it */
  readonly disabled: boolean
  readonly people: number
  readonly permissions: readonly { readonly name: Text; readonly group: Text | null }[]
}

export class AccessReading extends Context.Service<
  AccessReading,
  {
    readonly roles: (as: Principal) => Effect.Effect<readonly ReadRole[], AccessDenied>
    /** who holds what, by the role, by the person, or at a unit and all below it */
    readonly holders: (
      as: Principal,
      of: {
        readonly roleId?: string | undefined
        readonly unitId?: string | undefined
        readonly userId?: string | undefined
      },
      page: { readonly page: number; readonly pageSize: number },
    ) => Effect.Effect<{
      readonly items: readonly (HeldAt & {
        readonly person: { readonly id: string; readonly name: string }
        readonly role: { readonly id: string; readonly name: string }
        /** confined to one thing, such as one round */
        readonly scoped: boolean
        readonly until: number | null
      })[]
      readonly total: number
      readonly page: number
    }>
    /** the duties that reach a unit, held at it or above it, with a few who hold each */
    readonly duties: (
      as: Principal,
      unitId: string,
    ) => Effect.Effect<
      readonly {
        readonly role: { readonly id: string; readonly name: string }
        readonly unit: string
        readonly holders: readonly string[]
        readonly total: number
      }[],
      AccessDenied
    >
    /** the duties held further down than a unit: how many hold each, and at how many units */
    readonly dutiesBelow: (
      as: Principal,
      unitId: string,
    ) => Effect.Effect<
      readonly {
        readonly role: { readonly id: string; readonly name: string }
        readonly people: number
        readonly units: number
      }[],
      AccessDenied
    >
    /** everything somebody may do and what each rests on; null for nobody */
    readonly explain: (
      as: Principal,
      userId: string,
      unitId?: string,
    ) => Effect.Effect<
      | readonly {
          readonly code: string
          readonly name: Text
          readonly group: Text | null
          readonly from: readonly (HeldAt & { readonly role: string })[]
        }[]
      | null,
      AccessDenied
    >
  }
>()('@qualy/rbac-contract/AccessReading') {}
