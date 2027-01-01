import { Clock, Data, Effect } from 'effect'
import {
  countsFrom,
  ownOver,
  OwnLimits,
  type Allowance,
  type OwnLimit,
} from '@qualy/allowance-contract'
import { MeterCatalog, type BoundMeter } from '@qualy/allowance-contract/plugin'
import { isSlug } from '@qualy/api-kit/address'
import type { AuditAction, AuditChange, AuditDetailsSchema } from '@qualy/audit-contract/action'
import { Audit } from '@qualy/audit-contract/effect'
import { normalizeEmail } from '@qualy/auth-contract/email'
import { Places } from '@qualy/auth-contract/place'
import {
  SystemAccounts,
  type PasswordLink,
  type SystemAccount,
  type SystemAccountRefused,
} from '@qualy/auth-contract/system-account'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { OrgProvisioning } from '@qualy/org-contract/effect'
import { transaction } from '@qualy/plugin-database/server'
import { RoleProvisioning } from '@qualy/rbac-contract/provisioning'
import { text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import {
  AdministratorMoved,
  InstitutionChanged,
  InstitutionCreated,
  InstitutionDisabled,
  InstitutionEnabled,
  PasswordLinkIssued,
  UsageCountedAnew,
} from '../actions.ts'
import { amountSaid, dateSaid } from '../words.ts'
import {
  allInstitutions,
  countOperations,
  deleteInstitution,
  insertInstitution,
  institutionBySlug,
  namesakes,
  operationsPage,
  recordOperation,
  updateInstitution,
  type Institution,
} from './db.ts'

// The institutions of a deployment, made and looked after from its own shell.
//
// There is no page for this and no endpoint, and no account anywhere may do
// it: whoever can run a command on the machine could reach the database
// anyway, and nobody else can. So nothing here asks for a permission, and
// everything here is written down twice - in the institution's own trail, for
// its administrators, and among the operations of the deployment.
//
// An institution is made closed. What was made can be looked at, corrected
// and deleted again before anybody has been let in, and opening it is a
// command of its own.

const m = messageRefs<typeof M>(import.meta.url)

export type { Institution, Operation } from './db.ts'

/** not done, and why, in words for whoever typed the command */
export class TenancyRefused extends Data.TaggedError('TenancyRefused')<{
  readonly message: string
}> {}

const refuse = (message: string) => Effect.fail(new TenancyRefused({ message }))

/** an address the way it is kept and compared; one that is none is refused where it is used */
const asKept = (email: string) => normalizeEmail(email) ?? email

/** who runs which command: what the record of it says */
export interface Run {
  readonly command: string
  readonly operator: string
}

/** a thing that was one way and is another, as it is said to whoever changed it */
export interface Change {
  readonly what: string
  readonly from: string
  readonly to: string
}

const asLine = ({ what, from, to }: Change) => `${what}: ${from} -> ${to}`

/** names that go before the deployment's own address and lead to something else, or may one day */
const RESERVED: ReadonlySet<string> = new Set([
  ...['www', 'api', 'app', 'admin', 'auth', 'login', 'account'],
  ...['files', 'static', 'assets', 'cdn', 'download', 'upload'],
  ...['mail', 'smtp', 'imap', 'pop', 'ftp', 'ns', 'mx'],
  ...['status', 'docs', 'help', 'support', 'localhost'],
])

const goodSlug = (slug: string) =>
  !isSlug(slug)
    ? refuse(
        `"${slug}" cannot be an address: lowercase letters, digits and single hyphens, 63 at most`,
      )
    : RESERVED.has(slug)
      ? refuse(`"${slug}" is kept for the deployment's own use`)
      : Effect.succeed(slug)

const goodName = (name: string) =>
  name.trim() === '' || name.trim().length > 255
    ? refuse('an institution needs a name, of 255 letters at most')
    : Effect.succeed(name.trim())

const held = (slug: string) =>
  Effect.flatMap(institutionBySlug(slug, true), (found) =>
    found === undefined ? refuse(`there is no institution ${slug}`) : Effect.succeed(found),
  )

export const find = (slug: string) =>
  Effect.flatMap(institutionBySlug(slug), (found) =>
    found === undefined ? refuse(`there is no institution ${slug}`) : Effect.succeed(found),
  )

/** open to everybody now: switched on, and its time not over */
export const isOpen = ({ enabled, expiresAt }: Institution, now: number) =>
  enabled && (expiresAt === null || expiresAt.getTime() > now)

/** what became of a command, in both records */
const record = <Details extends AuditDetailsSchema>(
  run: Run,
  { id, slug }: Pick<Institution, 'id' | 'slug'>,
  action: AuditAction<Details>,
  details: Details['Type'],
  lines: readonly string[],
  target?: { readonly id: string; readonly label?: string },
) =>
  Effect.gen(function* () {
    yield* (yield* Audit).record(action, {
      tenantId: id,
      // who typed it is among the operations of the deployment, and not for
      // the people of the institution to read
      actor: { kind: 'system' },
      source: 'cli',
      details,
      ...(target === undefined ? {} : { target }),
    })
    yield* recordOperation({
      tenantId: id,
      slug,
      command: run.command,
      details: lines.join('\n'),
      operator: run.operator,
    })
  })

/** a refusal about the system account, for whoever asked */
const accountRefusal = (slug: string) => (refused: SystemAccountRefused) => {
  switch (refused.reason) {
    case 'email-malformed':
      return refuse('that is not an email address')
    case 'email-taken':
      return refuse(`somebody else in ${slug} signs in with that address`)
    case 'no-door':
      return refuse(
        'this assembly has no password door of its own; select @qualy/plugin-auth-local',
      )
    case 'missing':
      return refuse(`${slug} has no system account somebody could sign in with`)
    case 'no-address':
      return refuse(
        `${slug} has no address to write a link with: QUALY_PUBLIC_URL is only an IP address, and QUALY_TENANT names no institution or another`,
      )
    case 'mail-not-sent':
      return refuse('the mail could not be sent; hand over the link shown above instead')
  }
}

// --- what an institution uses ---

/** one thing an institution uses, how much of it, and how much it may */
export interface Gauge {
  readonly meter: BoundMeter
  /** none for what is only counted */
  readonly allowed: Allowance | undefined
  /** the amount is its own, and not what the deployment gives everybody */
  readonly own: boolean
  /** none for what each person has apart */
  readonly used: bigint | undefined
}

const isOf = (meter: BoundMeter) => (own: OwnLimit) =>
  own.meter === meter.code && own.of === meter.of

export const gaugesOf = Effect.fn('Tenancy.gauges')(function* (tenantId: string) {
  // what is only counted comes first, and the rest as their options are named
  const meters = (yield* MeterCatalog).toSorted((a, b) =>
    (a.option ?? '').localeCompare(b.option ?? ''),
  )
  const own = yield* (yield* OwnLimits).list(tenantId)
  const now = yield* Clock.currentTimeMillis
  return yield* Effect.forEach(meters, (meter) =>
    Effect.gen(function* () {
      const mine = own.find(isOf(meter))
      const allowed = meter.configured && ownOver(meter.configured, mine)
      const since = allowed?.period ? new Date(countsFrom(allowed.period, now)) : null
      const gauge: Gauge = {
        meter,
        allowed,
        own: mine?.amount != null,
        used: meter.used && (yield* meter.used(tenantId, since)),
      }
      return gauge
    }),
  )
})

export const list = Effect.fn('Tenancy.list')(function* () {
  return yield* Effect.forEach(yield* allInstitutions, (institution) =>
    Effect.map(gaugesOf(institution.id), (gauges) => ({ institution, gauges })),
  )
})

export const show = Effect.fn('Tenancy.show')(function* (slug: string) {
  const institution = yield* find(slug)
  const account: SystemAccount | null = yield* (yield* SystemAccounts).find(institution.id)
  return {
    institution,
    address: (yield* Places).addressOf(slug),
    account,
    gauges: yield* gaugesOf(institution.id),
  }
})

/** an amount an institution is to have; null goes back to what everybody has */
export interface Given {
  readonly meter: BoundMeter
  readonly amount: bigint | null
}

const limitSaid = ({ meter }: Given, allowed: Allowance | undefined, own: boolean) =>
  `${allowed === undefined ? '' : amountSaid(meter.unit, allowed.amount)}${own ? '' : ' (the usual)'}`

/** gives the limits, and says of each what it was and what it is, to the operator and to the trail */
const give = Effect.fnUntraced(function* (tenantId: string, given: readonly Given[]) {
  const limits = yield* OwnLimits
  const before = yield* limits.list(tenantId)
  const changes: Change[] = []
  const trail: AuditChange[] = []
  for (const one of given) {
    const { meter, amount } = one
    const mine = before.find(isOf(meter))
    const from = mine?.amount ?? null
    if (from === amount) continue
    yield* limits.give(tenantId, { meter: meter.code, of: meter.of }, amount)
    const usual = meter.configured!
    const was = ownOver(usual, mine)
    const is = { ...was, amount: amount ?? usual.amount }
    changes.push({
      what: `--${meter.option}`,
      from: limitSaid(one, was, from !== null),
      to: limitSaid(one, is, amount !== null),
    })
    const said =
      amount === null ? m.limit_usual : is.amount > was.amount ? m.limit_raised : m.limit_lowered
    trail.push({ field: 'limit', from: null, to: text(said, { what: meter.name }) })
  }
  return { changes, trail }
})

// --- the operations ---

export interface NewInstitution {
  readonly slug: string
  readonly name: string
  readonly adminEmail: string
  readonly adminName: string
  readonly listed: boolean
  readonly expiresAt: Date | null
  readonly limits: readonly Given[]
}

/** makes an institution with all it begins with, and leaves it closed */
export const create = Effect.fn('Tenancy.create')(function* (run: Run, input: NewInstitution) {
  const slug = yield* goodSlug(input.slug)
  const name = yield* goodName(input.name)
  const adminName = yield* goodName(input.adminName)
  const taken = yield* institutionBySlug(slug)
  if (taken !== undefined) return yield* refuse(`${slug} is the address of ${taken.name} already`)
  const org = yield* OrgProvisioning
  const accounts = yield* SystemAccounts
  const roles = yield* RoleProvisioning
  const institution = yield* transaction(
    Effect.gen(function* () {
      const made = yield* insertInstitution({
        slug,
        name,
        listed: input.listed,
        expiresAt: input.expiresAt,
      })
      const root = yield* org.plantRoot(made.id, name)
      const { userId } = yield* accounts
        .open(made.id, {
          rootNodeId: root.id,
          email: input.adminEmail,
          displayName: adminName,
        })
        .pipe(Effect.catchTag('SystemAccountRefused', accountRefusal(slug)))
      yield* roles.appointFirst(made.id, userId)
      const { changes } = yield* give(made.id, input.limits)
      yield* record(run, made, InstitutionCreated, {}, [
        `name: ${name}`,
        `administrator: ${asKept(input.adminEmail)}`,
        ...(input.listed ? [] : ['not listed']),
        ...(input.expiresAt === null ? [] : [`open until: ${dateSaid(input.expiresAt)}`]),
        ...changes.map(({ what, to }) => `${what}: ${to}`),
      ])
      return made
    }),
  )
  return { institution, namesakes: yield* namesakes(name, institution.id) }
})

/** a link for the first password where nobody set one yet, and a mail with one where it is asked for */
export interface Invitation {
  readonly email: string
  readonly link: PasswordLink
  readonly mailed: boolean
}

const invite = Effect.fnUntraced(function* (
  run: Run,
  institution: Pick<Institution, 'id' | 'slug'>,
  account: SystemAccount,
  mail: SupportedLocale | undefined,
) {
  const accounts = yield* SystemAccounts
  const refusal = accountRefusal(institution.slug)
  const link = yield* accounts
    .link(institution.id)
    .pipe(Effect.catchTag('SystemAccountRefused', refusal))
  yield* record(
    run,
    institution,
    PasswordLinkIssued,
    {},
    [`a link to set the password of ${account.email}, good until ${dateSaid(link.until)}`],
    { id: account.id, label: account.displayName },
  )
  const mailed =
    mail === undefined
      ? false
      : yield* accounts.mail(institution.id, mail).pipe(
          Effect.as(true),
          // the link that was handed over stays good, and is on the screen
          Effect.catchTag('SystemAccountRefused', () => Effect.succeed(false)),
        )
  return { email: account.email!, link, mailed } satisfies Invitation
})

/** opens an institution, and lets the first of it in when nobody has come in yet */
export const enable = Effect.fn('Tenancy.enable')(function* (
  run: Run,
  slug: string,
  options: { readonly mail?: SupportedLocale | undefined } = {},
) {
  const opened = yield* transaction(
    Effect.gen(function* () {
      const found = yield* held(slug)
      if (!found.enabled) {
        yield* updateInstitution(found.id, { enabled: true })
        yield* record(run, found, InstitutionEnabled, {}, ['open'])
      }
      return { institution: { ...found, enabled: true }, was: found.enabled }
    }),
  )
  const account = yield* (yield* SystemAccounts).find(opened.institution.id)
  return {
    ...opened,
    address: (yield* Places).addressOf(slug),
    invitation:
      account === null || account.ready || account.email === null
        ? undefined
        : yield* invite(run, opened.institution, account, options.mail),
  }
})

/** closes it at once: nobody signs in, whoever is signed in is not any more, and nothing of it is lost */
export const disable = Effect.fn('Tenancy.disable')(function* (run: Run, slug: string) {
  return yield* transaction(
    Effect.gen(function* () {
      const found = yield* held(slug)
      if (!found.enabled) return { institution: found, was: false, signedOut: 0 }
      // before it is closed: the database ends what is left of them by itself
      // then, and could not say how many there were
      const signedOut = yield* (yield* SystemAccounts).signEverybodyOut(found.id)
      yield* updateInstitution(found.id, { enabled: false })
      yield* record(run, found, InstitutionDisabled, {}, [`sessions ended: ${signedOut}`])
      return { institution: { ...found, enabled: false }, was: true, signedOut }
    }),
  )
})

export interface Asked {
  readonly name?: string | undefined
  readonly slug?: string | undefined
  readonly expiresAt?: Date | null | undefined
  readonly listed?: boolean | undefined
  readonly limits: readonly Given[]
}

const day = (at: Date | null) =>
  at === null ? null : ({ kind: 'day', at: at.toISOString() } as const)
const yesNo = (is: boolean): Text => text(is ? m.listed_yes : m.listed_no)

/** changes what an institution is called, where it is, until when, and what it may use */
export const change = Effect.fn('Tenancy.change')(function* (run: Run, slug: string, asked: Asked) {
  const next = {
    ...(asked.name !== undefined && { name: yield* goodName(asked.name) }),
    ...(asked.slug !== undefined && { slug: yield* goodSlug(asked.slug) }),
    ...(asked.expiresAt !== undefined && { expiresAt: asked.expiresAt }),
    ...(asked.listed !== undefined && { listed: asked.listed }),
  }
  const accounts = yield* SystemAccounts
  const org = yield* OrgProvisioning
  return yield* transaction(
    Effect.gen(function* () {
      const was = yield* held(slug)
      const is: Institution = { ...was, ...next }
      const changes: Change[] = []
      const trail: AuditChange[] = []
      let signedOut = 0
      if (is.name !== was.name) {
        changes.push({ what: 'name', from: was.name, to: is.name })
        trail.push({ field: 'name', from: was.name, to: is.name })
        yield* org.renameRoot(was.id, was.name, is.name)
      }
      if (is.slug !== was.slug) {
        const taken = yield* institutionBySlug(is.slug)
        if (taken !== undefined)
          return yield* refuse(`${is.slug} is the address of ${taken.name} already`)
        changes.push({ what: 'slug', from: was.slug, to: is.slug })
        trail.push({ field: 'slug', from: was.slug, to: is.slug })
        // a browser keeps a session for the address it was given at, so none
        // of them could be used again
        signedOut = yield* accounts.signEverybodyOut(was.id)
      }
      if (is.expiresAt?.getTime() !== was.expiresAt?.getTime()) {
        const said = (at: Date | null) => (at === null ? 'never' : dateSaid(at))
        changes.push({ what: 'expires', from: said(was.expiresAt), to: said(is.expiresAt) })
        trail.push({ field: 'expires', from: day(was.expiresAt), to: day(is.expiresAt) })
      }
      if (is.listed !== was.listed) {
        const said = (listed: boolean) => (listed ? 'listed' : 'hidden')
        changes.push({ what: 'listed', from: said(was.listed), to: said(is.listed) })
        trail.push({ field: 'listed', from: yesNo(was.listed), to: yesNo(is.listed) })
      }
      if (changes.length > 0) yield* updateInstitution(was.id, next)
      const limits = yield* give(was.id, asked.limits)
      changes.push(...limits.changes)
      trail.push(...limits.trail)
      if (changes.length > 0)
        yield* record(run, is, InstitutionChanged, { changes: trail }, changes.map(asLine))
      return {
        institution: is,
        changes,
        signedOut,
        namesakes: is.name === was.name ? [] : yield* namesakes(is.name, is.id),
      }
    }),
  )
})

/** lets what was used count from now on */
export const reset = Effect.fn('Tenancy.reset')(function* (
  run: Run,
  slug: string,
  meters: readonly BoundMeter[],
) {
  const standing = meters.find(({ configured }) => !configured?.period)
  if (standing !== undefined)
    return yield* refuse(
      `--${standing.option} is room that is held and not used up: there is nothing to count anew`,
    )
  const limits = yield* OwnLimits
  return yield* transaction(
    Effect.gen(function* () {
      const found = yield* held(slug)
      for (const { code, of } of meters) yield* limits.beginAnew(found.id, { meter: code, of })
      yield* record(
        run,
        found,
        UsageCountedAnew,
        {
          changes: meters.map(({ name }) => ({
            field: 'use',
            from: null,
            to: text(m.use_anew, { what: name }),
          })),
        },
        meters.map(({ option }) => `--${option} counts from now on`),
      )
      return found
    }),
  )
})

/** hands the system account to another address where one is given, and gives a link to set its password */
export const administrator = Effect.fn('Tenancy.administrator')(function* (
  run: Run,
  slug: string,
  options: { readonly email?: string | undefined; readonly mail?: SupportedLocale | undefined },
) {
  const accounts = yield* SystemAccounts
  const refusal = accountRefusal(slug)
  const institution = yield* find(slug)
  const before = yield* accounts.find(institution.id)
  if (before === null) return yield* refuse(`${slug} has no system account`)
  const email = options.email && asKept(options.email)
  const moved = email !== undefined && email !== before.email
  if (moved)
    yield* transaction(
      Effect.gen(function* () {
        yield* accounts
          .moveTo(institution.id, email)
          .pipe(Effect.catchTag('SystemAccountRefused', refusal))
        yield* record(
          run,
          institution,
          AdministratorMoved,
          { changes: [{ field: 'email', from: before.email, to: email }] },
          [asLine({ what: 'email', from: before.email ?? 'none', to: email })],
          { id: before.id, label: before.displayName },
        )
      }),
    )
  const account = (yield* accounts.find(institution.id))!
  if (account.email === null)
    return yield* refuse(`the system account of ${slug} has no address; give it one with --email`)
  return {
    institution,
    moved,
    invitation: yield* invite(run, institution, account, options.mail),
  }
})

/**
 * Whether an institution may be deleted: made and never used. One that was used
 * is closed instead - what was decided in it may be asked about later, and
 * nobody's work is taken away by a command.
 */
export const deletable = Effect.fn('Tenancy.deletable')(function* (slug: string) {
  const found = yield* find(slug)
  if (found.enabled)
    return yield* refuse(`${slug} is open; close it first: qualy tenant disable ${slug}`)
  if (!(yield* (yield* SystemAccounts).untouched(found.id)))
    return yield* refuse(
      `${slug} has been used - it has people, or somebody signed in - and is not deleted; closed, nobody can reach it`,
    )
  return found
})

export const remove = Effect.fn('Tenancy.remove')(function* (run: Run, slug: string) {
  yield* transaction(
    Effect.gen(function* () {
      yield* held(slug)
      // asked again with the row held: somebody may have opened it meanwhile
      const found = yield* deletable(slug)
      yield* deleteInstitution(found.id)
      // its own trail goes with it, so this is the one record there is
      yield* recordOperation({
        tenantId: found.id,
        slug,
        command: run.command,
        details: `name: ${found.name}`,
        operator: run.operator,
      })
    }),
  )
})

export const PAGE = 50

/** a page of the record, the last one for whoever asks beyond it */
export const log = Effect.fn('Tenancy.log')(function* (slug: string | undefined, asked: number) {
  const total = yield* countOperations(slug)
  const pages = Math.max(1, Math.ceil(total / PAGE))
  const page = Math.min(asked, pages)
  const operations = yield* operationsPage(slug, { offset: (page - 1) * PAGE, limit: PAGE })
  return { total, operations, page, pages }
})
