import { Context, Data, type Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'

// The account an institution begins with, for whoever looks after the
// institutions.
//
// Nobody is in a new institution yet, and nobody in it could let anybody in.
// So it is made with one account of its own at its root, which signs in by an
// address and a password at the platform's door. The password is never made
// up here: whoever is at that address sets it, from a link that is good once
// and for a few days. The same link is how they get back in when everything
// else has failed.
//
// Everything here runs in the caller's transaction, where there is one, and
// asks nobody's permission: it is for an operator's command, never a request.

export interface SystemAccount {
  readonly id: string
  readonly displayName: string
  readonly email: string | null
  /** a password is set, so somebody can sign in with it */
  readonly ready: boolean
  readonly lastSignInAt: Date | null
}

/** where a password is set, and until when that works */
export interface PasswordLink {
  readonly url: string
  readonly until: Date
}

export class SystemAccountRefused extends Data.TaggedError('SystemAccountRefused')<{
  readonly reason:
    | 'email-malformed'
    /** somebody else of the institution signs in by it */
    | 'email-taken'
    /** this assembly has no door of the platform's own to sign in at */
    | 'no-door'
    /** the institution has no such account, or it is switched off */
    | 'missing'
    /** the institution has no address a link could be written with */
    | 'no-address'
    /** the mail could not be handed over; the link in it works no more */
    | 'mail-not-sent'
}> {}

export class SystemAccounts extends Context.Service<
  SystemAccounts,
  {
    /** the door, the kind of account and the account itself, for an institution with none of them */
    readonly open: (
      tenantId: string,
      account: {
        readonly rootNodeId: string
        readonly email: string
        readonly displayName: string
      },
    ) => Effect.Effect<{ readonly userId: string }, SystemAccountRefused>
    readonly find: (tenantId: string) => Effect.Effect<SystemAccount | null>
    /**
     * Hands the account to whoever is at another address: the password of who
     * had it, every link out to them and every session of theirs end with it.
     */
    readonly moveTo: (tenantId: string, email: string) => Effect.Effect<void, SystemAccountRefused>
    /** a link to hand over; it takes the place of every one before it */
    readonly link: (tenantId: string) => Effect.Effect<PasswordLink, SystemAccountRefused>
    /** and one sent to the address, which following it proves; the one handed over stays good */
    readonly mail: (
      tenantId: string,
      locale: SupportedLocale,
    ) => Effect.Effect<{ readonly to: string }, SystemAccountRefused>
    /**
     * Nobody was ever in the institution but this account, and nobody ever
     * signed in: it was made and never used.
     */
    readonly untouched: (tenantId: string) => Effect.Effect<boolean>
    /** ends every session of the institution, and says how many there were */
    readonly signEverybodyOut: (tenantId: string) => Effect.Effect<number>
  }
>()('@qualy/auth-contract/SystemAccounts') {}
