import { Context, Effect } from 'effect'

// How much of something an institution, or one person in it, may have.
//
// Three things are kept apart. How much was used is known to whoever keeps
// the thing: storage weighs its files, the gateway adds up its calls. How
// much is allowed is asked here, each time, for whom it is about. What is
// sold, and to whom, is known to neither.
//
// Nothing answers here yet but the deployment: what it configured is what is
// allowed, the same for everybody. A plugin that gives institutions limits of
// their own provides `Allowances` and is asked from then on. No place that
// holds somebody to a limit has to change for it, and none may read its
// configuration past this.

/** the stretch of time an amount is for */
export type Period =
  /** the last so many days, whenever it is asked */
  | { readonly kind: 'rolling'; readonly days: number }
  /** from one instant up to another, and then anew */
  | { readonly kind: 'fixed'; readonly from: number; readonly until: number }

export interface Allowance {
  /** in the unit of its meter: bytes, or millionths of a credit */
  readonly amount: bigint
  /** null for what is held rather than used up, such as room for files */
  readonly period: Period | null
}

/** whose it is: an institution's as a whole, or one person's in it */
export interface Holder {
  readonly tenantId: string
  readonly userId?: string
}

export interface AllowancesShape {
  /**
   * What the holder may have of this. `configured` is what the deployment
   * says for everybody, and the answer where nobody says anything else.
   *
   * It is asked inside the transaction that holds somebody to it, so an
   * answer has to come quickly and from nowhere outside the database.
   */
  readonly of: (meter: string, holder: Holder, configured: Allowance) => Effect.Effect<Allowance>
}

export const Allowances = Context.Reference<AllowancesShape>(
  '@qualy/allowance-contract/Allowances',
  {
    defaultValue: () => ({ of: (_meter, _holder, configured) => Effect.succeed(configured) }),
  },
)

/** what the holder may have, by whoever answers for it here */
export const allowanceOf = (meter: string, holder: Holder, configured: Allowance) =>
  Effect.flatMap(Allowances, (allowances) => allowances.of(meter, holder, configured))

const DAY_MS = 86_400_000

/** from when on what was used counts against an amount that is for a period */
export const countsFrom = (period: Period, now: number): number =>
  period.kind === 'rolling' ? now - period.days * DAY_MS : period.from

/**
 * When there is room again for what was used at an instant: once it is out of
 * the stretch, or when the stretch begins anew.
 */
export const roomAgain = (period: Period, usedAt: number): number =>
  period.kind === 'rolling' ? usedAt + period.days * DAY_MS : period.until

/** about how many days an amount is for, to say so in a word */
export const daysOf = (period: Period): number =>
  period.kind === 'rolling'
    ? period.days
    : Math.max(1, Math.round((period.until - period.from) / DAY_MS))
