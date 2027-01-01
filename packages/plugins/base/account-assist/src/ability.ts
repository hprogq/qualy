import { Effect, Schema as S } from 'effect'
import { OwnAccount } from '@qualy/auth-contract'
import { dayStart } from '@qualy/date-format/days'
import { Assistant, refused, type ResultCard } from '@qualy/plugin-assistant/plugin'
import { Rbac } from '@qualy/rbac-contract/effect'
import { render, text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// What the assistant can say of the account of the one who asks. No tool
// takes a person: there is no way to ask about anybody else, and no answer
// has an address on the network (docs/assessment-design.md, §32.141 ②).

const m = messageRefs<typeof M>(import.meta.url)

export const account = Assistant.capability({
  code: 'account.own',
  name: text(m.cap_account),
  icon: 'key-round',
  permission: 'assistant.use',
  purpose: { id: 'account.own.answers', label: text(m.cap_accountPurpose) },
  data: [{ id: 'assistant.account', label: text(m.cap_accountData), class: 'personal' }],
  objects: [],
  operations: {},
  guide: `Tell the person about their own account, out of what these tools return and out of nothing else. There is no way here to look at anybody else's.
Nothing here changes anything. A password, an email, a way to sign in and the devices signed in are dealt with by the person on the page of sign-in and security; name, number, type and units are kept by administrators.
Asked whether the account is safe or whether somebody else was in it, read the failed sign-ins, the first page of all sign-ins, the devices and the changes, each once: what is older is on the page, and reading all of it finds nothing more. Say what stands out, such as failed attempts close together, a device of a kind they use nowhere else or a change by somebody else, as something to look at and never as proof: only they can say what was theirs. Where something was not theirs, sign out the other devices and change the password.
Times are on the clock the person reads. Where a sign-in came from is not known here: say that the page of sign-ins has it.
Never ask for a password or a code from a mail, and where one is written, do not repeat it and ask the person to change it.`,
  offers: text(m.cap_accountOffers),
})

const PAGE = 20
const day = (description: string) =>
  S.optional(
    S.String.check(S.isPattern(/^\d{4}-\d{2}-\d{2}$/)).annotate({
      description: `${description}, as YYYY-MM-DD.`,
    }),
  )
const page = S.optional(
  S.Int.check(S.isGreaterThanOrEqualTo(1)).annotate({ description: 'The first page if left out.' }),
)
const paged = { total: S.Int, page: S.Int, pages: S.Int }
const pagesOf = (total: number) => Math.max(1, Math.ceil(total / PAGE))
const maybe = <Name extends string, Value>(name: Name, value: Value | null | undefined) =>
  (value === null || value === undefined ? {} : { [name]: value }) as {
    readonly [Key in Name]?: Value
  }

const clock = (zone: string) => {
  const said = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    dateStyle: 'short',
    timeStyle: 'short',
  })
  return (at: number | null): string | undefined => (at === null ? undefined : said.format(at))
}
/** the same as a card writes it */
const moment = (said: string): Text => {
  const [, month, day, time] = /^\d+-(\d+)-(\d+) (\S+)$/u.exec(said) ?? []
  return text(m.card_moment, { month: Number(month), day: Number(day), time: time ?? '' })
}

const own = account.read({
  name: 'read_own_account',
  description:
    'Read the account of the person who asks: name, number, type, units, email and whether it is verified, whether there is a password, every way to sign in, and the roles they hold and where.',
  parameters: {},
  result: S.Struct({
    name: S.String,
    number: S.optional(S.String),
    type: S.String,
    /** the outermost first */
    units: S.Array(S.String),
    email: S.optional(S.String),
    emailStands: S.Literals(['verified', 'not-verified', 'none']),
    password: S.Literals(['set', 'not-set', 'not-offered']),
    waysToSignIn: S.Array(
      S.Struct({
        way: S.String,
        stands: S.Literals(['ready', 'bound', 'can-be-bound', 'not-bound']),
        lastUsed: S.optional(S.String),
      }),
    ),
    roles: S.Array(
      S.Struct({
        role: S.String,
        at: S.optional(S.String),
        reaches: S.Literals([
          'everything',
          'the-unit-alone',
          'the-unit-and-below',
          'one-thing-only',
        ]),
      }),
    ),
  }),
  say: () => ({ doing: text(m.step_readingAccount), label: text(m.step_readAccount) }),
  forming: () => ({ doing: text(m.step_readingAccount) }),
  card: ({ email, emailStands, password, waysToSignIn }): ResultCard => ({
    title: text(m.card_account),
    blocks: [
      {
        kind: 'things',
        items: [
          {
            name: text(m.card_email),
            about: email,
            end: text(
              emailStands === 'verified'
                ? m.card_verified
                : emailStands === 'none'
                  ? m.card_notSet
                  : m.card_notVerified,
            ),
            due: emailStands !== 'verified',
          },
          ...(password === 'not-offered'
            ? []
            : [
                {
                  name: text(m.card_password),
                  end: text(password === 'set' ? m.card_set : m.card_notSet),
                  due: password !== 'set',
                },
              ]),
          ...waysToSignIn
            .filter(({ stands }) => stands !== 'ready')
            .map(({ way, stands, lastUsed }) => ({
              name: way,
              about: lastUsed ? text(m.card_lastUsed, { at: moment(lastUsed) }) : undefined,
              end: text(stands === 'bound' ? m.card_bound : m.card_notBound),
            })),
        ],
      },
    ],
    page: { id: 'auth/account-security' },
  }),
})

const SignIn = S.Struct({
  at: S.String,
  succeeded: S.Boolean,
  way: S.optional(S.String),
  device: S.optional(S.String),
  /** the one they are signed in by now */
  thisOne: S.optional(S.Literal(true)),
})
const signIns = account.read({
  name: 'list_own_sign_ins',
  description:
    'List the attempts to sign in to the account of the person who asks, latest first: when, by which way, on what kind of device and whether it went well. 20 to a page.',
  parameters: {
    only: S.optional(S.Literals(['succeeded', 'failed'])),
    from: day('The first day'),
    to: day('The last day'),
    page,
  },
  result: S.Struct({ ...paged, signIns: S.Array(SignIn) }),
  say: (_, outcome) => ({
    doing: text(m.step_readingSignIns),
    label: text(m.step_readSignIns),
    outcome:
      outcome?.kind === 'done' ? text(m.step_times, { count: outcome.result.total }) : undefined,
  }),
  forming: () => ({ doing: text(m.step_readingSignIns) }),
  card: ({ signIns, total }): ResultCard | undefined =>
    signIns.length === 0
      ? undefined
      : {
          title: text(m.card_signIns),
          blocks: [
            {
              kind: 'things',
              items: signIns.map(({ at, way, device, succeeded }) => ({
                name: moment(at),
                about: [device, way].filter(Boolean).join('  '),
                end: text(succeeded ? m.card_succeeded : m.card_failed),
                due: !succeeded,
              })),
              total,
            },
          ],
          page: { id: 'auth/account-activity' },
        },
})

const devices = account.read({
  name: 'list_own_devices',
  description:
    'List where the person who asks is signed in now: the kind of device, by which way, since when and when it was last active.',
  parameters: {},
  result: S.Struct({
    devices: S.Array(
      S.Struct({
        device: S.optional(S.String),
        way: S.optional(S.String),
        since: S.String,
        lastActive: S.optional(S.String),
        thisOne: S.optional(S.Literal(true)),
      }),
    ),
    thereAreMore: S.optional(S.Literal(true)),
  }),
  say: () => ({ doing: text(m.step_readingDevices), label: text(m.step_readDevices) }),
  forming: () => ({ doing: text(m.step_readingDevices) }),
  card: ({ devices }): ResultCard | undefined =>
    devices.length === 0
      ? undefined
      : {
          title: text(m.card_devices),
          blocks: [
            {
              kind: 'things',
              items: devices.map(({ device, lastActive, since, thisOne }) => ({
                name: device ?? text(m.card_unknownDevice),
                about: text(m.card_lastActive, { at: moment(lastActive ?? since) }),
                end: thisOne ? text(m.card_thisOne) : undefined,
              })),
              total: devices.length,
            },
          ],
          page: { id: 'auth/account-security' },
        },
})

const changes = account.read({
  name: 'list_own_account_changes',
  description:
    'List what was done to the account of the person who asks, latest first, such as its password, email or ways to sign in, and whether it was they or an administrator. 20 to a page.',
  parameters: { page },
  result: S.Struct({
    ...paged,
    changes: S.Array(
      S.Struct({ at: S.String, what: S.String, by: S.Literals(['themselves', 'administrator']) }),
    ),
  }),
  say: () => ({ doing: text(m.step_readingChanges), label: text(m.step_readChanges) }),
  forming: () => ({ doing: text(m.step_readingChanges) }),
  card: ({ changes, total }): ResultCard | undefined =>
    changes.length === 0
      ? undefined
      : {
          title: text(m.card_changes),
          blocks: [
            {
              kind: 'things',
              items: changes.map(({ at, what, by }) => ({
                name: what,
                about: moment(at),
                end: text(by === 'themselves' ? m.card_bySelf : m.card_byOther),
              })),
              total,
            },
          ],
          page: { id: 'auth/account-activity' },
        },
})

const gone = refused('not-found')

export const accountTools = Assistant.tools(
  account,
  { own, signIns, devices, changes },
  Effect.gen(function* () {
    const mine = yield* OwnAccount
    const rbac = yield* Rbac
    return {
      own: (_, { principal, zone }) =>
        Effect.gen(function* () {
          const at = clock(zone)
          const [found, roles] = yield* Effect.all(
            [
              mine.read(principal),
              // one's own roles are one's own to see, wherever they are held
              rbac.listUserRoles(principal.tenantId, principal.userId, {
                tenantWide: true,
                anchors: [],
              }),
            ],
            { concurrency: 'unbounded' },
          )
          if (found === null) return yield* gone
          const { name, businessNo, userType, units, email, password, waysIn } = found
          return {
            name,
            ...maybe('number', businessNo),
            type: userType,
            units,
            ...maybe('email', email?.address),
            emailStands: email === null ? 'none' : email.verified ? 'verified' : 'not-verified',
            password:
              password === 'unavailable' ? 'not-offered' : password === 'set' ? 'set' : 'not-set',
            waysToSignIn: waysIn.map(({ name, bound, bindable, lastUsedAt }) => ({
              way: name,
              stands:
                bound === null
                  ? ('ready' as const)
                  : bound
                    ? ('bound' as const)
                    : bindable
                      ? ('can-be-bound' as const)
                      : ('not-bound' as const),
              ...maybe('lastUsed', at(lastUsedAt)),
            })),
            roles: roles.map(({ roleName, orgNodeName, coverage, scoped }) => ({
              role: roleName,
              ...maybe('at', orgNodeName),
              reaches: scoped
                ? ('one-thing-only' as const)
                : coverage === 'subtree'
                  ? ('the-unit-and-below' as const)
                  : coverage === 'self'
                    ? ('the-unit-alone' as const)
                    : ('everything' as const),
            })),
          } as const
        }),
      signIns: ({ only, from, to, page = 1 }, { principal, zone }) =>
        Effect.gen(function* () {
          const at = clock(zone)
          const found = yield* mine.signIns(principal, {
            succeeded: only === undefined ? undefined : only === 'succeeded',
            from: from === undefined ? undefined : (dayStart(from, zone) ?? undefined),
            to: to === undefined ? undefined : (dayStart(to, zone, 1) ?? undefined),
            page,
            pageSize: PAGE,
          })
          return {
            total: found.total,
            page: found.page,
            pages: pagesOf(found.total),
            signIns: found.items.map((one) => ({
              at: at(one.at)!,
              succeeded: one.succeeded,
              ...maybe('way', one.way),
              ...maybe('device', one.device),
              ...(one.current ? { thisOne: true as const } : {}),
            })),
          }
        }),
      devices: (_, { principal, zone }) =>
        Effect.map(mine.devices(principal, PAGE), ({ items, more }) => {
          const at = clock(zone)
          return {
            devices: items.map((one) => ({
              ...maybe('device', one.device),
              ...maybe('way', one.way),
              since: at(one.since)!,
              ...maybe('lastActive', at(one.lastUsedAt)),
              ...(one.current ? { thisOne: true as const } : {}),
            })),
            ...(more ? { thereAreMore: true as const } : {}),
          }
        }),
      changes: ({ page = 1 }, { principal, zone, locale }) =>
        Effect.map(mine.changes(principal, { page, pageSize: PAGE }), ({ items, total, page }) => {
          const at = clock(zone)
          return {
            total,
            page,
            pages: pagesOf(total),
            changes: items.map((one) => ({
              at: at(one.at)!,
              what: render(one.what, { locale }),
              by: one.bySelf ? ('themselves' as const) : ('administrator' as const),
            })),
          }
        }),
    }
  }),
)
