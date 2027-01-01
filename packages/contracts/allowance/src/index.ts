import { Context, Effect } from 'effect'

// How much of something an institution, or one person in it, may have.
//
// Three things are kept apart. How much was used is known to whoever keeps
// the thing: storage weighs its files, the gateway adds up its calls. How
// much is allowed is asked here, each time, for whom it is about. What is
// sold, and to whom, is known to neither.
//
// What the deployment configured is allowed to everybody, unless a plugin
// that gives institutions limits of their own says otherwise: it provides
// `Allowances`, and whoever holds somebody to a limit is built above it. None
// of them may read its configuration past this. What there is to be held to,
// and how much of it is used, is declared beside this (`./plugin.ts`).

/** the stretch of time an amount is for */
export type Period =
  /** the last so many days, whenever it is asked, and nothing of before `from` where that is said */
  | { readonly kind: 'rolling'; readonly days: number; readonly from?: number }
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

/** whose an amount is: the institution's as a whole, or the same for each person of it */
export type Held = 'tenant' | 'person'

/** what an institution was given of its own, where the deployment says something else */
export interface OwnLimit {
  readonly meter: string
  readonly of: Held
  /** null where the deployment's amount holds, and only the counting began anew */
  readonly amount: bigint | null
  readonly from: Date | null
}

/** what the deployment allows, where an institution was given something else */
export const ownOver = (
  configured: Allowance,
  own: Pick<OwnLimit, 'amount' | 'from'> | undefined,
): Allowance => ({
  amount: own?.amount ?? configured.amount,
  period:
    own?.from != null && configured.period?.kind === 'rolling'
      ? { ...configured.period, from: own.from.getTime() }
      : configured.period,
})

/**
 * The same limits from the side of whoever looks after the institutions.
 * Everything here runs in the caller's transaction, where there is one.
 */
export class OwnLimits extends Context.Service<
  OwnLimits,
  {
    readonly list: (tenantId: string) => Effect.Effect<readonly OwnLimit[]>
    /** gives an institution an amount of its own; null goes back to the deployment's */
    readonly give: (
      tenantId: string,
      meter: Pick<OwnLimit, 'meter' | 'of'>,
      amount: bigint | null,
    ) => Effect.Effect<void>
    /** nothing used up to now counts any more, for them as a whole or for each person */
    readonly beginAnew: (
      tenantId: string,
      meter: Pick<OwnLimit, 'meter' | 'of'>,
    ) => Effect.Effect<void>
  }
>()('@qualy/allowance-contract/OwnLimits') {}

/** what the holder may have, by whoever answers for it here */
export const allowanceOf = (meter: string, holder: Holder, configured: Allowance) =>
  Effect.flatMap(Allowances, (allowances) => allowances.of(meter, holder, configured))

const DAY_MS = 86_400_000

/** from when on what was used counts against an amount that is for a period */
export const countsFrom = (period: Period, now: number): number =>
  period.kind === 'rolling' ? Math.max(now - period.days * DAY_MS, period.from ?? 0) : period.from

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
