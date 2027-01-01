import { Effect, Schema as S } from 'effect'
import { boundedText, uuidInput } from '@qualy/api-kit/schema'
import { PeopleReading, type ReadUnit } from '@qualy/auth-contract/people'
import { Assistant, refused, type ResultCard } from '@qualy/plugin-assistant/plugin'
import { UiAuthorizer } from '@qualy/plugin-ui-registry/server/authorizer'
import { UiManifest } from '@qualy/plugin-ui-registry/service'
import type { Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import { AccessReading, type HeldAt } from '@qualy/rbac-contract/reading'
import { render, text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type * as M from '#messages'

// What the assistant can say of the organization to whoever administers it:
// its units, its people, who holds which role, and why somebody may do
// something or is not shown a page (docs/assessment-design.md, §32.144).
//
// Each tool is answered by the read of the page that shows the same, and is
// refused where that is. Whom somebody may not read is not found, and nothing
// says that there is anybody.

const m = messageRefs<typeof M>(import.meta.url)

const PERSON = 'auth.user'
const UNIT = 'org.node'
const ROLE = 'iam.role'

export const directory = Assistant.capability({
  code: 'organization.directory',
  name: text(m.cap),
  icon: 'users',
  permission: 'auth.user.read',
  purpose: { id: 'organization.directory.answers', label: text(m.cap_purpose) },
  data: [{ id: 'assistant.directory', label: text(m.cap_data), class: 'personal' }],
  objects: [PERSON, UNIT, ROLE],
  operations: {},
  guide: `Answer about the units, people, roles and permissions of this institution, as far as the person who asks may see them, out of what these tools return and out of nothing else. Nothing here changes anything: people, units and roles are changed on their pages, and by whoever may.
Find somebody by name or number before you speak of them. When several have the name, tell them apart by number, type and unit and ask which one is meant. When nobody is found, say that there is nobody of that name among the people this person can see, and not that there is no such person.
Of somebody on the page the person has open, the id comes with the page.
Asked who has duties at a unit, or who does something there, read the unit once and answer from that: "duties" are held at it or above it, and "dutiesBelow" says by role how many hold one further down. Tell those as numbers and offer to name the people of one role; never go through the units below or the people one by one. Asked who has a role, list its holders.
Asked what somebody may do, or why they may or may not, explain it: name what they may get done, and the role and the unit it comes from. For a question about one unit give the unit.
Asked why somebody is not shown a page, explain it with the id of that page out of the list of pages. What comes back is all there is to it, so answer from that alone and look up neither roles nor holders nor units: when they lack what it takes, name that permission and the roles that have it. When they can open the page and still miss something on it, say what decides that: a role reaches only its unit, or what is below it as well, and in a batch counts only what the batch has accepted, which its page of people and permissions shows.
Asked why somebody cannot come in, read the person: whether they are switched off, which ways in admit their type, and whether something has to be set or bound for them first. Where none of it stands in the way, say so and leave it at that.
Asked which roles allow something, list them once with that permission: "has" says what matched and "permissions" how much a role allows in all. Read one role by itself only when asked what else it allows.
Who may have which role is for people to decide.`,
  offers: text(m.cap_offers),
})

const PAGE = 20
const HELD = 50
const UNITS_TOLD = 50
const page = S.optional(
  S.Int.check(S.isGreaterThanOrEqualTo(1)).annotate({ description: 'The first page if left out.' }),
)
const paged = { total: S.Int, page: S.Int, pages: S.Int }
const pagesOf = (total: number, size = PAGE) => Math.max(1, Math.ceil(total / size))
const Permissions = S.Array(S.Struct({ about: S.String, names: S.Array(S.String) }))

const units = directory.read({
  name: 'find_units',
  description:
    'Find units of the organization by name, or list them from the top down without one: their kind, the unit above each and how many people stand right at it. 50 to a page.',
  parameters: { query: S.optional(boundedText(100)), page },
  result: S.Struct({
    ...paged,
    units: S.Array(
      S.Struct({
        unitId: S.String,
        unit: S.String,
        kind: S.String,
        under: S.optional(S.String),
        people: S.Int,
      }),
    ),
  }),
  object: UNIT,
  say: ({ query }, outcome) => ({
    doing: text(m.step_findingUnits),
    label: text(m.step_findUnits),
    by: query,
    outcome:
      outcome?.kind === 'done' ? text(m.step_found, { count: outcome.result.total }) : undefined,
  }),
  forming: () => ({ doing: text(m.step_findingUnits) }),
})

const unit = directory.read({
  name: 'read_unit',
  description:
    'Read one unit: where it stands, the units right below it, how many people there are, the duties that reach it, held at it or above it, with the first few holders of each, and by role how many hold duties further down.',
  parameters: { unitId: uuidInput },
  result: S.Struct({
    unitId: S.String,
    unit: S.String,
    kind: S.String,
    /** the outermost first */
    within: S.Array(S.String),
    below: S.Array(S.Struct({ unitId: S.String, unit: S.String, kind: S.String, people: S.Int })),
    unitsBelow: S.Int,
    peopleHere: S.Int,
    peopleInAll: S.Int,
    /** left out where the reader may not see who holds roles */
    duties: S.optional(
      S.Array(
        S.Struct({
          roleId: S.String,
          role: S.String,
          heldAt: S.String,
          holders: S.Array(S.String),
          total: S.Int,
        }),
      ),
    ),
    /** the ones held only further down, by role */
    dutiesBelow: S.optional(
      S.Array(S.Struct({ roleId: S.String, role: S.String, people: S.Int, units: S.Int })),
    ),
  }),
  object: UNIT,
  say: ({ unitId }, outcome) => ({
    doing: text(m.step_readingUnit),
    label: text(m.step_readUnit),
    object: {
      id: unitId.toLowerCase(),
      name: outcome?.kind === 'done' ? outcome.result.unit : undefined,
    },
  }),
  forming: () => ({ doing: text(m.step_readingUnit) }),
  card: ({ unitId, unit: name, duties = [], dutiesBelow = [] }): ResultCard | undefined =>
    duties.length + dutiesBelow.length === 0
      ? undefined
      : {
          title: text(m.card_duties, { unit: name }),
          blocks: [
            {
              kind: 'things',
              items: [
                ...duties.map(({ role, heldAt, holders: who, total }) => ({
                  name: role,
                  about: heldAt === name ? undefined : text(m.card_heldAt, { unit: heldAt }),
                  end:
                    total === 1 && who[0] !== undefined
                      ? who[0]
                      : text(m.card_people, { count: total }),
                })),
                ...dutiesBelow.map(({ role, people: many, units: places }) => ({
                  name: role,
                  about: text(m.card_heldBelow, { count: places }),
                  end: text(m.card_people, { count: many }),
                })),
              ],
              total: duties.length + dutiesBelow.length,
            },
          ],
          page: { id: 'org/page', object: { type: UNIT, id: unitId } },
        },
})

const STATES = ['active', 'never-signed-in', 'no-way-in', 'switched-off'] as const
const people = directory.read({
  name: 'find_people',
  description:
    'Find people by name or number, or list those of a unit and all below it: number, type, unit, roles and whether they use their account. 20 to a page.',
  parameters: {
    query: S.optional(boundedText(100)),
    unitId: S.optional(uuidInput),
    page,
  },
  result: S.Struct({
    ...paged,
    people: S.Array(
      S.Struct({
        personId: S.String,
        name: S.String,
        number: S.optional(S.String),
        type: S.String,
        unit: S.String,
        roles: S.Array(S.String),
        account: S.Literals(STATES),
      }),
    ),
  }),
  object: PERSON,
  say: ({ query }, outcome) => ({
    doing: text(m.step_findingPeople),
    label: text(m.step_findPeople),
    by: query,
    outcome:
      outcome?.kind === 'done' ? text(m.step_people, { count: outcome.result.total }) : undefined,
  }),
  forming: () => ({ doing: text(m.step_findingPeople) }),
  card: ({ people: found, total }): ResultCard | undefined =>
    found.length === 0
      ? undefined
      : {
          title: text(m.card_found),
          blocks: [
            {
              kind: 'things',
              items: found.map(({ personId, name, number, type, unit: at }) => ({
                name,
                about: [number, at].filter(Boolean).join('  '),
                end: type,
                object: { type: PERSON, id: personId },
              })),
              total,
            },
          ],
          page: { id: 'auth/users' },
        },
})

const reach = {
  /** none for all of the institution */
  at: S.optional(S.String),
  andBelow: S.Boolean,
}
const person = directory.read({
  name: 'read_person',
  description:
    'Read one person: number, type, units, the roles they hold with where and until when, when they last came in, and every way in with whether it admits them and has what it needs.',
  parameters: { personId: uuidInput },
  result: S.Struct({
    personId: S.String,
    name: S.String,
    number: S.optional(S.String),
    type: S.String,
    units: S.Array(S.String),
    switchedOff: S.Boolean,
    lastSignIn: S.optional(S.String),
    roles: S.Array(
      S.Struct({
        role: S.String,
        ...reach,
        /** it holds for one thing alone, such as one batch */
        oneThingOnly: S.optional(S.Literal(true)),
        until: S.optional(S.String),
      }),
    ),
    waysIn: S.Array(
      S.Struct({
        way: S.String,
        open: S.Boolean,
        admitsTheirType: S.Boolean,
        /** nothing has to be set or bound for it, or it is, or it still has to be */
        needs: S.Literals(['nothing', 'set', 'still-to-be-set']),
      }),
    ),
  }),
  object: PERSON,
  say: ({ personId }, outcome) => ({
    doing: text(m.step_readingPerson),
    label: text(m.step_readPerson),
    object: {
      id: personId.toLowerCase(),
      name: outcome?.kind === 'done' ? outcome.result.name : undefined,
    },
  }),
  forming: () => ({ doing: text(m.step_readingPerson) }),
  card: ({ personId, name, roles }): ResultCard | undefined =>
    roles.length === 0
      ? undefined
      : {
          title: text(m.card_rolesOf, { name }),
          blocks: [
            {
              kind: 'things',
              items: roles.map(({ role, at, andBelow }) => ({
                name: role,
                about:
                  at === undefined
                    ? text(m.card_everywhere)
                    : andBelow
                      ? text(m.card_andBelow, { unit: at })
                      : at,
              })),
              total: roles.length,
            },
          ],
          page: { id: 'auth/users', object: { type: PERSON, id: personId } },
        },
})

const roles = directory.read({
  name: 'list_roles',
  description:
    'List the roles there are, with how many people hold each. With a permission, only the roles that have one of that name. With a roleId, that one alone and everything it allows.',
  parameters: {
    permission: S.optional(boundedText(100)),
    roleId: S.optional(uuidInput),
  },
  result: S.Struct({
    roles: S.Array(
      S.Struct({
        roleId: S.String,
        role: S.String,
        switchedOff: S.optional(S.Literal(true)),
        people: S.Int,
        permissions: S.Int,
        /** the ones of the name that was asked for */
        has: S.optional(S.Array(S.String)),
        allows: S.optional(Permissions),
      }),
    ),
    /** where no permission has that name: the ones there are */
    permissionsThereAre: S.optional(S.Array(S.String)),
  }),
  object: ROLE,
  say: ({ permission }, outcome) => ({
    doing: text(m.step_listingRoles),
    label: text(m.step_listRoles),
    by: permission,
    outcome:
      outcome?.kind === 'done'
        ? text(m.step_found, { count: outcome.result.roles.length })
        : undefined,
  }),
  forming: () => ({ doing: text(m.step_listingRoles) }),
})

const holders = directory.read({
  name: 'list_role_holders',
  description:
    'List who holds a role and where, or with a unit only who holds it there or anywhere below it. 50 to a page.',
  parameters: { roleId: uuidInput, unitId: S.optional(uuidInput), page },
  result: S.Struct({
    ...paged,
    role: S.optional(S.String),
    holders: S.Array(
      S.Struct({
        personId: S.String,
        name: S.String,
        ...reach,
        until: S.optional(S.String),
      }),
    ),
  }),
  object: ROLE,
  say: ({ roleId }, outcome) => ({
    doing: text(m.step_listingHolders),
    label: text(m.step_listHolders),
    object: {
      id: roleId.toLowerCase(),
      name: outcome?.kind === 'done' ? outcome.result.role : undefined,
    },
    outcome:
      outcome?.kind === 'done' ? text(m.step_people, { count: outcome.result.total }) : undefined,
  }),
  forming: () => ({ doing: text(m.step_listingHolders) }),
  card: ({ role, holders: held, total }): ResultCard | undefined =>
    role === undefined || held.length === 0
      ? undefined
      : {
          title: role,
          blocks: [
            {
              kind: 'things',
              items: held.map(({ personId, name, at, andBelow }) => ({
                name,
                about:
                  at === undefined
                    ? text(m.card_everywhere)
                    : andBelow
                      ? text(m.card_andBelow, { unit: at })
                      : at,
                object: { type: PERSON, id: personId },
              })),
              total,
            },
          ],
        },
})

const explain = directory.read({
  name: 'explain_access',
  description:
    'Say what somebody may do and which role at which unit each of it comes from; with a unit, only what reaches that unit. With a page, whether they can open it, and if not which permission they lack and which roles have it.',
  parameters: {
    personId: uuidInput,
    unitId: S.optional(uuidInput),
    pageId: S.optional(
      boundedText(128).annotate({ description: 'The id of a page out of your list of pages.' }),
    ),
  },
  result: S.Struct({
    personId: S.String,
    name: S.String,
    page: S.optional(
      S.Struct({
        page: S.String,
        canOpen: S.Boolean,
        /** what the page takes; none where being signed in is enough */
        takes: S.optional(S.String),
        rolesThatHaveIt: S.optional(S.Array(S.String)),
      }),
    ),
    may: S.optional(
      S.Array(
        S.Struct({
          what: S.String,
          about: S.String,
          from: S.Array(S.Struct({ role: S.String, ...reach })),
        }),
      ),
    ),
  }),
  object: PERSON,
  say: ({ personId }, outcome) => ({
    doing: text(m.step_explaining),
    label: text(m.step_explain),
    object: {
      id: personId.toLowerCase(),
      name: outcome?.kind === 'done' ? outcome.result.name : undefined,
    },
  }),
  forming: () => ({ doing: text(m.step_explaining) }),
})

const held = ({ unit: at, below }: HeldAt) => ({
  ...(at === null ? {} : { at: at.name }),
  andBelow: below,
})
const ACCOUNT = {
  active: 'active',
  never: 'never-signed-in',
  shut: 'no-way-in',
  disabled: 'switched-off',
} as const

export const directoryTools = Assistant.tools(
  directory,
  { units, unit, people, person, roles, holders, explain },
  Effect.gen(function* () {
    const reading = yield* PeopleReading
    const access = yield* AccessReading
    const rbac = yield* Rbac
    const manifest = yield* UiManifest
    const authorizer = yield* UiAuthorizer

    const forbidden = () => refused('forbidden')
    const unitsOf = (principal: Principal, locale: SupportedLocale) =>
      Effect.flatMap(reading.units(principal, locale), (all) =>
        all === null ? Effect.fail(forbidden()) : Effect.succeed(all),
      )
    const personOf = (principal: Principal, personId: string) =>
      Effect.flatMap(reading.read(principal, personId.toLowerCase()), (found) =>
        found === null ? Effect.fail(refused('not-found')) : Effect.succeed(found),
      )
    const day = (zone: string) => {
      const said = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short' })
      return (at: number) => said.format(at)
    }
    const grouped = (
      permissions: readonly { readonly name: Text; readonly group: Text | null }[],
      locale: SupportedLocale,
    ) => {
      const groups = new Map<string, string[]>()
      for (const { name, group } of permissions) {
        const about = group === null ? '' : render(group, { locale })
        groups.set(about, [...(groups.get(about) ?? []), render(name, { locale })])
      }
      return [...groups].map(([about, names]) => ({ about, names }))
    }

    return {
      units: ({ query, page: asked = 1 }, { principal, locale }) =>
        Effect.map(unitsOf(principal, locale), (all) => {
          const names = new Map(all.map(({ id, name }) => [id, name]))
          const words = query?.trim().toLowerCase() ?? ''
          const found = all.filter(({ name }) => name.toLowerCase().includes(words))
          return {
            total: found.length,
            page: asked,
            pages: pagesOf(found.length, UNITS_TOLD),
            units: found
              .slice((asked - 1) * UNITS_TOLD, asked * UNITS_TOLD)
              .map(({ id, name, kind, parentId, people: many }) => {
                const under = parentId === null ? undefined : names.get(parentId)
                return {
                  unitId: id,
                  unit: name,
                  kind,
                  ...(under === undefined ? {} : { under }),
                  people: many,
                }
              }),
          }
        }),

      unit: Effect.fn('Directory.unit')(function* ({ unitId }, { principal, locale }) {
        const all = yield* unitsOf(principal, locale)
        const byId = new Map(all.map((one) => [one.id, one]))
        const here = byId.get(unitId.toLowerCase())
        if (!here) return yield* refused('not-found')
        const within: string[] = []
        for (let up = byId.get(here.parentId ?? ''); up; up = byId.get(up.parentId ?? ''))
          within.unshift(up.name)
        const children = new Map<string, ReadUnit[]>()
        for (const one of all)
          if (one.parentId !== null)
            children.set(one.parentId, [...(children.get(one.parentId) ?? []), one])
        const inAll = (one: ReadUnit): number =>
          (children.get(one.id) ?? []).reduce((sum, child) => sum + inAll(child), one.people)
        const below = children.get(here.id) ?? []
        const duties = yield* access
          .duties(principal, here.id)
          .pipe(Effect.orElseSucceed(() => undefined))
        const further = yield* access
          .dutiesBelow(principal, here.id)
          .pipe(Effect.orElseSucceed(() => undefined))
        return {
          unitId: here.id,
          unit: here.name,
          kind: here.kind,
          within,
          below: below.slice(0, UNITS_TOLD).map(({ id, name, kind, people: many }) => ({
            unitId: id,
            unit: name,
            kind,
            people: many,
          })),
          unitsBelow: below.length,
          peopleHere: here.people,
          peopleInAll: inAll(here),
          ...(duties === undefined
            ? {}
            : {
                duties: duties.map(({ role, unit: heldAt, holders: who, total }) => ({
                  roleId: role.id,
                  role: role.name,
                  heldAt,
                  holders: who,
                  total,
                })),
              }),
          ...(further === undefined
            ? {}
            : {
                dutiesBelow: further.map(({ role, people: many, units: places }) => ({
                  roleId: role.id,
                  role: role.name,
                  people: many,
                  units: places,
                })),
              }),
        }
      }),

      people: Effect.fn('Directory.people')(function* (
        { query, unitId, page: asked = 1 },
        { principal },
      ) {
        const found = yield* reading.find(principal, {
          search: query?.trim() || undefined,
          unitId: unitId?.toLowerCase(),
          page: asked,
          pageSize: PAGE,
        })
        if (found === null) return yield* forbidden()
        return {
          total: found.total,
          page: found.page,
          pages: pagesOf(found.total),
          people: found.items.map(({ id, name, number, type, unit: at, roles: theirs, state }) => ({
            personId: id,
            name,
            ...(number === null ? {} : { number }),
            type,
            unit: at.name,
            roles: theirs,
            account: ACCOUNT[state],
          })),
        }
      }),

      person: Effect.fn('Directory.person')(function* ({ personId }, { principal, zone }) {
        const one = yield* personOf(principal, personId)
        const on = day(zone)
        const grants = yield* access.holders(
          principal,
          { userId: one.id },
          { page: 1, pageSize: 50 },
        )
        return {
          personId: one.id,
          name: one.name,
          ...(one.number === null ? {} : { number: one.number }),
          type: one.type,
          units: one.units,
          switchedOff: one.disabled,
          ...(one.lastSignInAt === null ? {} : { lastSignIn: on(one.lastSignInAt) }),
          roles: grants.items.map(({ role, scoped, until, ...where }) => ({
            role: role.name,
            ...held(where),
            ...(scoped ? { oneThingOnly: true as const } : {}),
            ...(until === null ? {} : { until: on(until) }),
          })),
          waysIn: one.waysIn.map(({ name, open, admits, ready }) => ({
            way: name,
            open,
            admitsTheirType: admits,
            needs:
              ready === null
                ? ('nothing' as const)
                : ready
                  ? ('set' as const)
                  : ('still-to-be-set' as const),
          })),
        }
      }),

      roles: Effect.fn('Directory.roles')(function* (
        { permission, roleId },
        { principal, locale },
      ) {
        const all = yield* access.roles(principal).pipe(Effect.mapError(forbidden))
        const words = permission?.trim().toLowerCase()
        const named = (one: (typeof all)[number]) =>
          one.permissions.map(({ name }) => render(name, { locale }))
        const found = all
          .filter((one) => roleId === undefined || one.id === roleId.toLowerCase())
          .map((one) => ({
            one,
            has: words ? named(one).filter((name) => name.toLowerCase().includes(words)) : [],
          }))
          .filter(({ has }) => !words || has.length > 0)
        return {
          roles: found.map(({ one, has }) => ({
            roleId: one.id,
            role: one.name,
            ...(one.disabled ? { switchedOff: true as const } : {}),
            people: one.people,
            permissions: one.permissions.length,
            ...(words ? { has } : {}),
            ...(roleId === undefined ? {} : { allows: grouped(one.permissions, locale) }),
          })),
          ...(words && found.length === 0
            ? { permissionsThereAre: [...new Set(all.flatMap(named))] }
            : {}),
        }
      }),

      holders: Effect.fn('Directory.holders')(function* (
        { roleId, unitId, page: asked = 1 },
        { principal, zone },
      ) {
        const on = day(zone)
        const found = yield* access.holders(
          principal,
          { roleId: roleId.toLowerCase(), unitId: unitId?.toLowerCase() },
          { page: asked, pageSize: HELD },
        )
        return {
          total: found.total,
          page: found.page,
          pages: pagesOf(found.total, HELD),
          ...(found.items[0] ? { role: found.items[0].role.name } : {}),
          holders: found.items.map(({ person: who, until, unit: at, below }) => ({
            personId: who.id,
            name: who.name,
            ...held({ unit: at, below }),
            ...(until === null ? {} : { until: on(until) }),
          })),
        }
      }),

      explain: Effect.fn('Directory.explain')(function* (
        { personId, unitId, pageId },
        { principal, locale },
      ) {
        const one = yield* personOf(principal, personId)
        const may = yield* access
          .explain(principal, one.id, unitId?.toLowerCase())
          .pipe(Effect.mapError(forbidden))
        if (may === null) return yield* refused('not-found')
        const who = { personId: one.id, name: one.name }
        if (pageId !== undefined) {
          const shownTo = (reader: Principal) =>
            manifest.build(reader, locale).pipe(Effect.provideService(UiAuthorizer, authorizer))
          // a page the one who asks does not have is not spoken of to them
          const mine = (yield* shownTo(principal)).pages.find(({ id }) => id === pageId)
          if (!mine) return yield* refused('unknown-page')
          const theirs = yield* shownTo({
            tenantId: principal.tenantId,
            userId: one.id,
            sessionId: '',
          })
          const gate = yield* manifest.gateOf(pageId)
          const code = gate?.kind === 'permission' ? gate.code : undefined
          const takes = code === undefined ? undefined : (yield* rbac.getPermission(code))?.name
          const having =
            code === undefined
              ? undefined
              : yield* access.roles(principal).pipe(
                  Effect.map((all) =>
                    all
                      .filter(
                        ({ disabled, permissions }) =>
                          !disabled &&
                          takes !== undefined &&
                          permissions.some(
                            ({ name }) => render(name, { locale }) === render(takes, { locale }),
                          ),
                      )
                      .map(({ name }) => name),
                  ),
                  Effect.orElseSucceed(() => undefined),
                )
          const from = may.find((allowed) => allowed.code === code)
          return {
            ...who,
            page: {
              page: mine.title ?? pageId,
              canOpen: !one.disabled && theirs.pages.some(({ id }) => id === pageId),
              ...(takes === undefined ? {} : { takes: render(takes, { locale }) }),
              ...(having === undefined ? {} : { rolesThatHaveIt: having }),
            },
            ...(from
              ? {
                  may: [
                    {
                      what: render(from.name, { locale }),
                      about: from.group === null ? '' : render(from.group, { locale }),
                      from: from.from.map(({ role, ...where }) => ({ role, ...held(where) })),
                    },
                  ],
                }
              : {}),
          }
        }
        return {
          ...who,
          may: may.map(({ name, group, from }) => ({
            what: render(name, { locale }),
            about: group === null ? '' : render(group, { locale }),
            from: from.map(({ role, ...where }) => ({ role, ...held(where) })),
          })),
        }
      }),
    }
  }),
)
