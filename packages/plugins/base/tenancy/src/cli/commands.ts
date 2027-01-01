import { Clock, Console, Effect } from 'effect'
import { defaultLocale } from '@qualy/i18n-contract'
import { CliRefused, type RuntimeCliContext } from '@qualy/plugin-kit/cli'
import { render } from '@qualy/text'
import {
  administrator,
  change,
  create,
  deletable,
  disable,
  enable,
  isOpen,
  list,
  log,
  PAGE,
  remove,
  reset,
  show,
  type Gauge,
  type Institution,
  type Invitation,
} from '../server/index.ts'
import { amountSaid, dateSaid, inColumns, outOf, periodSaid } from '../words.ts'
import {
  atTerminal,
  expiryFrom,
  limitOptions,
  limitsFrom,
  runOf,
  typed,
  typedAgain,
  usageError,
} from './asking.ts'

// `qualy tenant <command>`: the institutions of this deployment, looked after
// from its own shell. What each does is in `../server`; here it is read from
// the command line and told back.

/** a refusal said as one, and not as something that broke */
const command =
  <E, R>(body: (context: RuntimeCliContext) => Effect.Effect<void, E, R>) =>
  (context: RuntimeCliContext) =>
    body(context).pipe(
      Effect.catchIf(
        (error): error is E & { readonly message: string } =>
          (error as { _tag?: unknown })?._tag === 'TenancyRefused',
        ({ message }) => Effect.fail(new CliRefused(`tenant: ${message}`)),
      ),
    )

const say = (...lines: readonly string[]) =>
  Effect.forEach(lines, (line) => Console.log(line), { discard: true })

const stateOf = (institution: Institution, now: number) =>
  [
    isOpen(institution, now) ? 'open' : institution.enabled ? 'expired' : 'closed',
    ...(institution.listed ? [] : ['hidden']),
  ].join(', ')

/** how many percent of it is gone, where that can be said */
const share = ({ used, allowed }: Gauge) =>
  used === undefined || allowed === undefined || allowed.amount === 0n
    ? ''
    : ` (${Number((used * 100n) / allowed.amount)}%)`

const gaugeSaid = (gauge: Gauge) => {
  const { meter, allowed, used, own } = gauge
  if (allowed === undefined) return used === undefined ? '' : amountSaid(meter.unit, used)
  const most = amountSaid(meter.unit, allowed.amount)
  const whose = own ? ', given to it' : ''
  return used === undefined
    ? `${most} each${periodSaid(allowed.period)}${whose}`
    : `${outOf(meter.unit, used, allowed.amount, 'of')}${periodSaid(allowed.period)}${share(gauge)}${whose}`
}

const englishOf = ({ meter }: Gauge) => render(meter.name, { locale: 'en-US' })

const invited = ({ email, link, mailed }: Invitation, asked: boolean) =>
  say(
    `${email} sets a password here, once, until ${dateSaid(link.until)}:`,
    `  ${link.url}`,
    ...(mailed ? [`and by a link of its own that was mailed there`] : []),
    ...(asked && !mailed ? ['the mail could not be sent; hand over the link instead'] : []),
  )

const sameName = (slugs: readonly string[]) =>
  slugs.length === 0 ? [] : [`note: ${slugs.join(', ')} goes by the same name`]

// --- what there is ---

export const listing = command(
  Effect.fn('tenant list')(function* ({ args }) {
    yield* typed(args, {}, 'list', 'none')
    const all = yield* list()
    if (all.length === 0)
      return yield* say(
        'no institution yet; make one with: qualy tenant create <slug> --name <name> --admin-email <address>',
      )
    const now = yield* Clock.currentTimeMillis
    const ofTenants = (gauges: readonly Gauge[]) =>
      gauges.filter(({ meter }) => meter.of === 'tenant')
    const columns = ofTenants(all[0]!.gauges)
    yield* say(
      ...inColumns([
        ['SLUG', 'NAME', 'STATE', ...columns.map((gauge) => englishOf(gauge).toUpperCase())],
        ...all.map(({ institution, gauges }) => [
          institution.slug,
          institution.name,
          stateOf(institution, now),
          ...ofTenants(gauges).map(({ meter: { unit }, used = 0n, allowed }) =>
            allowed === undefined ? amountSaid(unit, used) : outOf(unit, used, allowed.amount, '/'),
          ),
        ]),
      ]),
    )
    // all of them together, which is what the deployment has to have
    const open = all.filter(({ institution }) => isOpen(institution, now)).length
    const sums = columns.map((column, at) => {
      const of = all.map(({ gauges }) => ofTenants(gauges)[at]!)
      const used = of.reduce((sum, gauge) => sum + (gauge.used ?? 0n), 0n)
      const most = of.reduce((sum, gauge) => sum + (gauge.allowed?.amount ?? 0n), 0n)
      const { unit } = column.meter
      return `${englishOf(column)} ${column.allowed === undefined ? amountSaid(unit, used) : outOf(unit, used, most, 'of')}`
    })
    yield* say('', `${all.length} in all, ${open} open. Together: ${sums.join('; ')}`)
  }),
)

export const showing = command(
  Effect.fn('tenant show')(function* ({ args }) {
    const { slug } = yield* typed(args, {}, 'show <slug>', 'one')
    const { institution, address, account, gauges } = yield* show(slug)
    const now = yield* Clock.currentTimeMillis
    const signedIn =
      account?.lastSignInAt == null ? 'never used' : `last used ${dateSaid(account.lastSignInAt)}`
    yield* say(
      `${institution.slug}  ${institution.name}`,
      ...inColumns([
        ['  address', address ?? 'none: this deployment is only an IP address'],
        ['  state', stateOf(institution, now)],
        ['  expires', institution.expiresAt === null ? 'never' : dateSaid(institution.expiresAt)],
        ['  made', dateSaid(institution.createdAt)],
        [
          '  system account',
          account === null
            ? 'none'
            : `${account.displayName} <${account.email ?? 'no address'}>, ${account.ready ? 'password set' : 'no password yet'}, ${signedIn}`,
        ],
        ...gauges.map((gauge) => [
          `  ${gauge.meter.option === undefined ? englishOf(gauge).toLowerCase() : `--${gauge.meter.option}`}`,
          gaugeSaid(gauge),
        ]),
      ]),
    )
  }),
)

export const logging = command(
  Effect.fn('tenant log')(function* ({ args }) {
    const usage = 'log [<slug>] [--page <number>]'
    const named = args.some((one, at) => !one.startsWith('-') && args[at - 1] !== '--page')
    const { slug, values } = yield* typed(
      args,
      { page: { type: 'string' } },
      usage,
      named ? 'one' : 'none',
    )
    const asked = values.page === undefined ? 1 : Number(values.page)
    if (!Number.isSafeInteger(asked) || asked < 1)
      return yield* usageError(`--page ${values.page} is no page`, usage)
    const { total, operations, page, pages } = yield* log(named ? slug : undefined, asked)
    if (total === 0) return yield* say('nothing was done yet')
    for (const { at, slug, command, details, operator } of operations)
      yield* say(
        `${dateSaid(at)}  ${slug}  ${command}  by ${operator}`,
        ...details
          .split('\n')
          .filter(Boolean)
          .map((line) => `    ${line}`),
      )
    yield* say('', `page ${page} of ${pages}, ${total} in all, ${PAGE} to a page, the newest first`)
  }),
)

// --- making one and opening it ---

export const creating = command(
  Effect.fn('tenant create')(function* ({ args }) {
    const limits = yield* limitOptions
    const usage = `create <slug> --name <name> --admin-email <address> [--admin-name <name>] [--now] [--mail] [--hidden] [--expires <date>] ${limits.usage}`
    const { slug, values } = yield* typed(
      args,
      {
        ...limits.withAmounts,
        name: { type: 'string' },
        'admin-email': { type: 'string' },
        'admin-name': { type: 'string' },
        now: { type: 'boolean' },
        mail: { type: 'boolean' },
        hidden: { type: 'boolean' },
        expires: { type: 'string' },
      },
      usage,
      'one',
    )
    const { name, now = false, mail = false } = values
    const adminEmail = values['admin-email']
    if (name === undefined || adminEmail === undefined)
      return yield* usageError('an institution needs --name and --admin-email', usage)
    if (mail && !now) return yield* usageError('--mail goes with --now', usage)
    const expiresAt = (yield* expiryFrom(values.expires, usage)) ?? null
    const given = yield* limitsFrom(limits.meters, values, usage)
    const run = yield* runOf('create')
    const made = yield* create(run, {
      slug,
      name,
      adminEmail,
      adminName: values['admin-name'] ?? '系统管理员',
      listed: values.hidden !== true,
      expiresAt,
      limits: given,
    })
    yield* say(
      `${slug} is made: ${made.institution.name}`,
      ...sameName(made.namesakes),
      ...(now ? [] : [`nobody can sign in yet; look at it with: qualy tenant show ${slug}`]),
      ...(now ? [] : [`and open it with: qualy tenant enable ${slug}`]),
    )
    if (now) yield* opening(slug, mail)
  }),
)

const opening = Effect.fnUntraced(function* (slug: string, mail: boolean) {
  const { institution, was, address, invitation } = yield* enable(yield* runOf('enable'), slug, {
    mail: mail ? defaultLocale : undefined,
  })
  const now = yield* Clock.currentTimeMillis
  yield* say(
    isOpen(institution, now)
      ? `${slug} is ${was ? 'open already' : 'open'}${address === undefined ? '' : `: ${address}`}`
      : `${slug} is switched on, but its time was over ${dateSaid(institution.expiresAt!)}; give it more with: qualy tenant set ${slug} --expires <date>`,
  )
  if (invitation !== undefined) yield* invited(invitation, mail)
})

export const enabling = command(
  Effect.fn('tenant enable')(function* ({ args }) {
    const { slug, values } = yield* typed(
      args,
      { mail: { type: 'boolean' } },
      'enable <slug> [--mail]',
      'one',
    )
    yield* opening(slug, values.mail === true)
  }),
)

export const disabling = command(
  Effect.fn('tenant disable')(function* ({ args }) {
    const { slug } = yield* typed(args, {}, 'disable <slug>', 'one')
    const { was, signedOut } = yield* disable(yield* runOf('disable'), slug)
    yield* say(
      was
        ? `${slug} is closed: nobody can sign in, ${signedOut} session(s) ended, and nothing of it is lost`
        : `${slug} is closed already`,
    )
  }),
)

export const appointing = command(
  Effect.fn('tenant admin')(function* ({ args }) {
    const { slug, values } = yield* typed(
      args,
      { email: { type: 'string' }, mail: { type: 'boolean' } },
      'admin <slug> [--email <address>] [--mail]',
      'one',
    )
    const mail = values.mail === true
    const { moved, invitation, institution } = yield* administrator(yield* runOf('admin'), slug, {
      email: values.email,
      mail: mail ? defaultLocale : undefined,
    })
    if (moved)
      yield* say(
        `the system account of ${slug} is ${invitation.email} now; whoever had it is signed out and has no password any more`,
      )
    yield* invited(invitation, mail)
    if (!institution.enabled)
      yield* say(
        `${slug} is closed: the link works once it is open, with: qualy tenant enable ${slug}`,
      )
  }),
)

// --- changing one ---

export const setting = command(
  Effect.fn('tenant set')(function* ({ args }) {
    const limits = yield* limitOptions
    const usage = `set <slug> [--name <name>] [--slug <slug>] [--expires <date>|never] [--listed|--hidden] ${limits.usage}`
    const { slug, values } = yield* typed(
      args,
      {
        ...limits.withAmounts,
        name: { type: 'string' },
        slug: { type: 'string' },
        expires: { type: 'string' },
        listed: { type: 'boolean' },
        hidden: { type: 'boolean' },
      },
      usage,
      'one',
    )
    if (Object.keys(values).length === 0) return yield* usageError('set what?', usage)
    if (values.listed && values.hidden)
      return yield* usageError('--listed or --hidden, not both', usage)
    const { institution, changes, signedOut, namesakes } = yield* change(
      yield* runOf('set'),
      slug,
      {
        name: values.name,
        slug: values.slug,
        expiresAt: yield* expiryFrom(values.expires, usage),
        listed: values.listed ? true : values.hidden ? false : undefined,
        limits: yield* limitsFrom(limits.meters, values, usage),
      },
    )
    if (changes.length === 0) return yield* say(`${slug} is like that already`)
    yield* say(
      ...inColumns(changes.map(({ what, from, to }) => [what, `${from} -> ${to}`])),
      ...sameName(namesakes),
    )
    if (institution.slug !== slug)
      yield* say(
        `everybody signs in once more at the new address (${signedOut} session(s) ended); sign-in through another server has to be told of it there`,
      )
  }),
)

export const resetting = command(
  Effect.fn('tenant reset')(function* ({ args }) {
    const limits = yield* limitOptions
    const over = limits.meters.filter(({ configured }) => configured?.period)
    const usage = `reset <slug> ${over.map(({ option }) => `[--${option}]`).join(' ')}`
    const { slug, values } = yield* typed(args, limits.alone, usage, 'one')
    const chosen = limits.meters.filter(({ option }) => values[option] === true)
    if (chosen.length === 0) return yield* usageError('count what anew?', usage)
    yield* reset(yield* runOf('reset'), slug, chosen)
    yield* say(
      `${slug} begins anew with ${chosen.map(({ option }) => `--${option}`).join(' and ')}; what was used stays on record`,
    )
  }),
)

// --- taking one away ---

export const deleting = command(
  Effect.fn('tenant delete')(function* ({ args }) {
    const usage = 'delete <slug> [--confirm <slug>]'
    const { slug, values } = yield* typed(args, { confirm: { type: 'string' } }, usage, 'one')
    const { name } = yield* deletable(slug)
    const said =
      values.confirm ??
      (atTerminal()
        ? yield* typedAgain(`${slug} (${name}) is deleted for good. Type ${slug} to go on: `)
        : undefined)
    if (said === undefined)
      return yield* usageError(`nobody is at a terminal to confirm it; --confirm ${slug}`, usage)
    if (said !== slug)
      return yield* Effect.fail(new CliRefused(`tenant: ${slug} was left as it is`))
    yield* remove(yield* runOf('delete'), slug)
    yield* say(`${slug} is deleted`)
  }),
)
