import { Context, type Effect } from 'effect'
import type { Text } from '@qualy/text'
import type { Principal } from '@qualy/rbac-contract'

// The questions other plugins ask auth, as ports rather than a whole service.
//
// This package exists because of a defect rather than in anticipation of one.
// org calls iam.usersBlockingOrgType while importing nothing from
// @qualy/plugin-auth; the type only survived because both packages compiled in
// the same program, and org failed on its own until that was fixed. A service
// tag is a value, so under Effect the call would need a real import, and
// importing @qualy/plugin-auth from org would be a genuine cycle: auth
// value-imports org's schema for its foreign keys.
//
// Each tag carries one question and no database types. The current signature takes
// auth's own transaction, which leaks auth's connection across a boundary
// whose whole purpose is to not do that. There is nothing to leak now: the
// connection travels in the fiber, so a call made inside the caller's
// transaction joins it.

/**
 * Whether retyping a node would strand the people standing on it.
 *
 * They do not move when the node changes under them, so a retype can strand
 * them exactly as a transfer would. The rule for what placement is legal is
 * auth's, so org asks rather than reimplementing it; that predicate has four
 * consumers and one implementation, which is the point.
 */
export class Placement extends Context.Service<
  Placement,
  {
    readonly usersBlockingOrgType: (
      tenantId: string,
      orgNodeId: string,
      orgTypeId: string,
    ) => Effect.Effect<number>
  }
>()('@qualy/auth-contract/Placement') {}

/**
 * Where one person stands.
 *
 * A second tag rather than a second method on the one above, because these
 * are different questions asked by different plugins for different reasons:
 * `Placement` answers whether a KIND of person may stand somewhere, which is
 * a rule; this answers where a PARTICULAR person actually does, which is a
 * fact. Merging them would turn a port into a placement facade that grows
 * every time somebody needs one more thing about a user, and would make
 * every stub of the other tag carry a method its test never asks about.
 *
 * Null when nobody stands anywhere - a deleted unit detaches a deleted user
 * - and a caller reading an audience from it should read that as reaching
 * nothing rather than as reaching everything.
 */
export class UserPlacement extends Context.Service<
  UserPlacement,
  {
    readonly primaryNode: (
      tenantId: string,
      userId: string,
    ) => Effect.Effect<{ readonly nodeId: string } | null>
  }
>()('@qualy/auth-contract/UserPlacement') {}

/**
 * How many people stand at each unit, right at it and not below it.
 *
 * As far as the one asking may read people, which is a grant of its own: null
 * where that is nowhere, so that a caller can leave the number out instead of
 * saying nought. A unit with nobody the caller may count is not among them.
 */
export class Headcounts extends Context.Service<
  Headcounts,
  {
    readonly atUnits: (as: Principal) => Effect.Effect<ReadonlyMap<string, number> | null>
  }
>()('@qualy/auth-contract/Headcounts') {}

/** somebody's own account, as its pages show it to them */
export interface OwnAccountView {
  readonly name: string
  readonly businessNo: string | null
  readonly userType: string
  /** where they belong, the outermost unit first */
  readonly units: readonly string[]
  readonly email: { readonly address: string; readonly verified: boolean } | null
  /** a password they hold, one they could set, or no such way in for them */
  readonly password: 'set' | 'unset' | 'unavailable'
  /** every way in that is open to them */
  readonly waysIn: readonly {
    readonly name: string
    /** an account of theirs is bound there; null where it finds them by what is on file */
    readonly bound: boolean | null
    /** they can bind one themselves */
    readonly bindable: boolean
    readonly lastUsedAt: number | null
  }[]
}

/** one attempt to come in as somebody */
export interface OwnSignIn {
  readonly at: number
  readonly succeeded: boolean
  readonly way: string | null
  /** the browser and the system, where the user agent told them */
  readonly device: string | null
  /** the one they are signed in by now */
  readonly current: boolean
}
export interface OwnDevice extends Pick<OwnSignIn, 'way' | 'device' | 'current'> {
  readonly since: number
  readonly lastUsedAt: number | null
}

/**
 * What somebody may be told of their own account, for whoever tells it to
 * them elsewhere than on its pages.
 *
 * It names nobody: who is asked about is the one who asks. And it has no
 * address on the network, which its own pages show and nothing else is given.
 */
export class OwnAccount extends Context.Service<
  OwnAccount,
  {
    /** null for somebody who is not there any more */
    readonly read: (as: Principal) => Effect.Effect<OwnAccountView | null>
    /** newest first, those of some days where they are given, as instants */
    readonly signIns: (
      as: Principal,
      asked: {
        readonly succeeded?: boolean | undefined
        readonly from?: number | undefined
        readonly to?: number | undefined
        readonly page: number
        readonly pageSize: number
      },
    ) => Effect.Effect<{
      readonly items: readonly OwnSignIn[]
      readonly total: number
      readonly page: number
    }>
    /** where they are signed in now, the latest first, and whether there are more */
    readonly devices: (
      as: Principal,
      most: number,
    ) => Effect.Effect<{ readonly items: readonly OwnDevice[]; readonly more: boolean }>
    /** what was done to the account, newest first */
    readonly changes: (
      as: Principal,
      page: { readonly page: number; readonly pageSize: number },
    ) => Effect.Effect<{
      readonly items: readonly {
        readonly at: number
        readonly what: Text
        readonly bySelf: boolean
      }[]
      readonly total: number
      readonly page: number
    }>
  }
>()('@qualy/auth-contract/OwnAccount') {}
