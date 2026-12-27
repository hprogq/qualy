import { Effect } from 'effect'
import { HttpServerResponse } from 'effect/http'
import { DEFAULT_PAGE_SIZE, encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { requestLocale } from '@qualy/api-kit/locale'
import { cursorUnusable, pageNumber, pageSize } from '@qualy/api-kit/schema'
import { PeopleChangeCatalog } from '@qualy/auth-contract/changes'
import { CurrentUser } from '@qualy/auth-contract/session'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied, Rbac } from '@qualy/rbac-contract/effect'
import { render, renderTexts } from '@qualy/text'
import { EmailFlows } from '../email-flows.ts'
import { Iam } from '../index.ts'
import { recipientLocaleOf } from '../locale.ts'
import { handlersOf } from './handler.ts'
import {
  bindingView,
  instant,
  numberedPageSize,
  periodOf,
  SELF_PAGE_SIZE,
  sessionItem,
  signInItem,
  toUserDto,
} from './wire.ts'

// People, as whoever administers them reads and changes them.

/**
 * How much of a tree a picker will render before it says it stopped.
 *
 * Not a page: this list is a tree the screen expands, so a cursor would be
 * meaningless. It reports truncation instead, which lets the screen ask for a
 * search rather than quietly presenting a prefix as the whole.
 */
const USER_OPTIONS_LIMIT = 200

/**
 * Reading users is org-scope and held per anchor, so the gate is "anywhere at
 * all"; which users come back is the query's own decision.
 *
 * `require` refuses an org-node code as a caller mistake and dies, so using it
 * here answered 500 for everyone, including a tenant administrator holding the
 * permission tenant-wide.
 */
const requireUserRead = Effect.fn('iam.requireUserRead')(function* (principal: Principal) {
  const rbac = yield* Rbac
  if (!(yield* rbac.hasPermission(principal, 'auth.user.read'))) {
    return yield* new AccessDenied({ reason: 'permission not held' })
  }
})

/** what was read of people, or that this caller may read nobody */
const told = <A, E, R>(read: Effect.Effect<A | null, E, R>) =>
  Effect.flatMap(read, (answer) =>
    answer === null
      ? Effect.fail(new AccessDenied({ reason: 'cannot read people' }))
      : Effect.succeed(answer),
  )

/** held anywhere at all: which people it is held over is decided for each of them */
const requireUserManage = Effect.fn('iam.requireUserManage')(function* (principal: Principal) {
  const rbac = yield* Rbac
  if (!(yield* rbac.hasPermission(principal, 'auth.user.manage'))) {
    return yield* new AccessDenied({ reason: 'permission not held' })
  }
})

export const userHandlers = handlersOf({
  getHeadcounts: Effect.fn('iam.getHeadcounts.handler')(function* () {
    const { users } = yield* Iam
    const counts = yield* told(users.headcounts(yield* CurrentUser))
    return { units: Object.fromEntries(counts) }
  }),

  getPeopleUnits: Effect.fn('iam.getPeopleUnits.handler')(function* () {
    const { users } = yield* Iam
    return yield* told(users.unitsToChooseFrom(yield* CurrentUser, yield* requestLocale))
  }),

  findPeople: Effect.fn('iam.findPeople.handler')(function* ({ query }) {
    const { users } = yield* Iam
    const search = query.search?.trim()
    return yield* told(
      users.findPeople(yield* CurrentUser, {
        ...query,
        search: search === '' ? undefined : search,
      }),
    )
  }),

  findPeopleByNumber: Effect.fn('iam.findPeopleByNumber.handler')(function* ({ payload }) {
    const { users } = yield* Iam
    return yield* told(users.findPeopleByNumber(yield* CurrentUser, payload.numbers))
  }),

  namePeople: Effect.fn('iam.namePeople.handler')(function* ({ payload }) {
    const { users } = yield* Iam
    return yield* told(users.namePeople(yield* CurrentUser, payload))
  }),

  getPeopleFrame: Effect.fn('iam.getPeopleFrame.handler')(function* () {
    const { users } = yield* Iam
    return yield* told(users.frame(yield* CurrentUser, yield* requestLocale))
  }),

  listPeople: Effect.fn('iam.listPeople.handler')(function* ({ query }) {
    const { users } = yield* Iam
    return yield* told(users.table(yield* CurrentUser, query))
  }),

  exportPeople: Effect.fn('iam.exportPeople.handler')(function* ({ payload }) {
    const { users } = yield* Iam
    const file = users.exportPeople(yield* CurrentUser, payload, yield* requestLocale)
    return HttpServerResponse.uint8Array(yield* told(file), {
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      headers: { 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' },
    })
  }),

  planPeopleChange: Effect.fn('iam.planPeopleChange.handler')(function* ({ payload }) {
    const { users } = yield* Iam
    const principal = yield* CurrentUser
    yield* requireUserManage(principal)
    const locale = yield* requestLocale
    const catalog = yield* PeopleChangeCatalog
    const { tenantId } = principal
    const { refusals, changing, effects } = yield* users.planChange(tenantId, payload, principal)
    const others =
      changing.length === 0
        ? []
        : yield* catalog.effectsOf({
            tenantId,
            actor: principal,
            userIds: changing,
            change: payload.change,
          })
    const all = [...effects, ...others].toSorted((one, other) => one.order - other.order)
    return {
      refusals,
      changing: changing.length,
      effects: all.map(({ key, label, says, due }) => ({
        key,
        label: render(label, { locale }),
        says: render(says, { locale }),
        due: due === true,
      })),
    }
  }),

  changePeople: Effect.fn('iam.changePeople.handler')(function* ({ payload }) {
    const { users } = yield* Iam
    const principal = yield* CurrentUser
    yield* requireUserManage(principal)
    return yield* users.changePeople(principal.tenantId, payload, principal)
  }),

  getUserOptions: Effect.fn('iam.getUserOptions.handler')(function* ({ query }) {
    const iam = yield* Iam
    const principal = yield* CurrentUser
    yield* requireUserRead(principal)
    return yield* iam.users.options(
      principal,
      query.search,
      pageSize(query.limit, USER_OPTIONS_LIMIT),
    )
  }),

  listUsers: Effect.fn('iam.listUsers.handler')(function* ({ query }) {
    const iam = yield* Iam
    const principal = yield* CurrentUser
    yield* requireUserRead(principal)
    const limit = pageSize(query.limit, DEFAULT_PAGE_SIZE)
    const scope = query.scope ?? 'subtree'
    if (query.page !== undefined) {
      const found = yield* iam.users.page(principal, {
        orgNodeId: query.orgNodeId,
        scope,
        status: query.status,
        search: query.search,
        userTypeId: query.userTypeId,
        page: pageNumber(query.page),
        limit,
      })
      return {
        items: found.items.map(toUserDto),
        nextCursor: null,
        total: found.total,
        page: found.page,
        pageSize: limit,
      }
    }
    const status = query.status
    // the cursor belongs to this anchor, scope and search and no other
    // every filter is in the fingerprint: a cursor from one question
    // applied to another silently skips or repeats people
    const fingerprint = `users:${query.orgNodeId}:${scope}:${query.search ?? ''}:${query.userTypeId ?? ''}:${query.status ?? ''}`
    const key = readQueryCursor(query.cursor, fingerprint, ['text', 'text', 'uuid'])
    if (key === null) return yield* cursorUnusable()
    const found = yield* iam.users.list(principal, {
      orgNodeId: query.orgNodeId,
      scope,
      status,
      search: query.search,
      userTypeId: query.userTypeId,
      after: key,
      limit: limit + 1,
    })
    const items = found.slice(0, limit)
    const last = items.at(-1)
    return {
      items: items.map(toUserDto),
      nextCursor:
        found.length > limit && last
          ? encodeQueryCursor(fingerprint, [last.businessNo ?? '', last.displayName, last.id])
          : null,
      total: null,
      page: null,
      pageSize: null,
    }
  }),

  getUser: Effect.fn('iam.getUser.handler')(function* ({ params }) {
    const iam = yield* Iam
    const principal = yield* CurrentUser
    yield* requireUserRead(principal)
    const detail = yield* iam.users.detail(principal, params.userId)
    return {
      ...detail,
      user: toUserDto(detail.user),
      lastSignInAt: instant(detail.lastSignInAt),
    }
  }),

  createUser: Effect.fn('iam.createUser.handler')(function* ({ payload }) {
    const iam = yield* Iam
    const principal = yield* CurrentUser
    // authorization is per node and decided in the service, on the locked
    // connection, so there is no tenant-wide pre-check to make here
    return { id: yield* iam.users.create(principal.tenantId, payload, principal) }
  }),

  updateUser: Effect.fn('iam.updateUser.handler')(function* ({ params, payload }) {
    const iam = yield* Iam
    const principal = yield* CurrentUser
    const { version, ...fields } = payload
    const changed = yield* iam.users.update(
      principal.tenantId,
      params.userId,
      fields,
      version,
      principal,
    )
    // committed: the address the person left is told, as a change of
    // their own would tell it
    if (changed.addressLeft !== undefined) {
      const flows = yield* EmailFlows
      // the mail is theirs, so it is in their language, not the administrator's
      yield* flows.tellAddressLeft(principal.tenantId, {
        ...changed.addressLeft,
        locale: yield* recipientLocaleOf(principal.tenantId, params.userId).pipe(Effect.orDie),
      })
    }
    return { ok: true as const }
  }),

  setUserPlacement: Effect.fn('iam.setUserPlacement.handler')(function* ({ params, payload }) {
    const iam = yield* Iam
    const principal = yield* CurrentUser
    yield* iam.users.setPlacement(
      principal.tenantId,
      params.userId,
      payload.primaryOrgNodeId,
      payload.version,
      principal,
    )
    return { ok: true as const }
  }),

  setUserStatus: Effect.fn('iam.setUserStatus.handler')(function* ({ params, payload }) {
    const iam = yield* Iam
    const principal = yield* CurrentUser
    yield* iam.users.setStatus(
      principal.tenantId,
      params.userId,
      { status: payload.status, expectedVersion: payload.version },
      principal,
    )
    return { ok: true as const }
  }),

  deleteUser: Effect.fn('iam.deleteUser.handler')(function* ({ params, query }) {
    const iam = yield* Iam
    const principal = yield* CurrentUser
    yield* iam.users.remove(principal.tenantId, params.userId, Number(query.version), principal)
    return { ok: true as const }
  }),

  createUserEmailVerification: Effect.fn('iam.createUserEmailVerification.handler')(function* ({
    params,
  }) {
    const iam = yield* Iam
    const flows = yield* EmailFlows
    const principal = yield* CurrentUser
    // One's own address, reached through one's own record, is proven the
    // way one proves it from one's own page: the mail says the person
    // asked for it, which is what happened, and not that an
    // administrator did.
    if (params.userId === principal.userId) {
      return yield* flows.requestVerification(principal, yield* requestLocale)
    }
    // the address is the account's, so it is asked of whoever may
    // administer the account, inside the lock the link is written under
    return yield* flows.requestVerificationFor(
      principal.tenantId,
      params.userId,
      yield* recipientLocaleOf(principal.tenantId, params.userId).pipe(Effect.orDie),
      iam.users.accountGuard(principal.tenantId, params.userId, principal),
    )
  }),

  listUserSessions: Effect.fn('iam.listUserSessions.handler')(function* ({ params, query }) {
    const iam = yield* Iam
    const principal = yield* CurrentUser
    const limit = pageSize(query.limit, SELF_PAGE_SIZE)
    const key = readQueryCursor(query.cursor, `user-sessions:${params.userId}`, [
      'timestamp',
      'uuid',
    ])
    if (key === null) return yield* cursorUnusable()
    const found = yield* iam.selfSecurity.person.sessions(
      principal,
      params.userId,
      {
        ...(key === undefined ? {} : { after: [key[0]!, key[1]!] as const }),
        limit: limit + 1,
      },
      iam.users.accountGuard(principal.tenantId, params.userId, principal),
    )
    const items = found.slice(0, limit)
    const last = items.at(-1)
    return {
      items: items.map(sessionItem(principal)),
      nextCursor:
        found.length > limit && last !== undefined
          ? encodeQueryCursor(`user-sessions:${params.userId}`, [last.cursorAt, last.id])
          : null,
    }
  }),

  deleteUserSession: Effect.fn('iam.deleteUserSession.handler')(function* ({ params }) {
    const iam = yield* Iam
    const principal = yield* CurrentUser
    yield* iam.selfSecurity.person.endSession(
      principal,
      params.userId,
      params.sessionId,
      iam.users.accountGuard(principal.tenantId, params.userId, principal),
    )
    return { ok: true as const }
  }),

  deleteUserSessions: Effect.fn('iam.deleteUserSessions.handler')(function* ({ params }) {
    const iam = yield* Iam
    const principal = yield* CurrentUser
    return {
      ended: yield* iam.selfSecurity.person.endSessions(
        principal,
        params.userId,
        iam.users.accountGuard(principal.tenantId, params.userId, principal),
      ),
    }
  }),

  listUserSignIns: Effect.fn('iam.listUserSignIns.handler')(function* ({ params, query }) {
    const iam = yield* Iam
    const principal = yield* CurrentUser
    const period = yield* periodOf(query)
    const pageSize = numberedPageSize(query.limit)
    const found = yield* iam.selfSecurity.person.signIns(
      principal,
      params.userId,
      { ...period, ...(query.outcome === undefined ? {} : { outcome: query.outcome }) },
      { page: pageNumber(query.page), pageSize },
      iam.users.accountGuard(principal.tenantId, params.userId, principal),
    )
    return {
      items: found.rows.map(signInItem(principal)),
      total: found.total,
      page: found.page,
      pageSize,
    }
  }),

  listUserEntrances: Effect.fn('iam.listUserEntrances.handler')(function* ({ params }) {
    const iam = yield* Iam
    const principal = yield* CurrentUser
    yield* requireUserRead(principal)
    const found = yield* iam.users.entrances(principal, params.userId)
    const locale = yield* requestLocale
    return renderTexts(
      {
        manageable: found.manageable,
        entrances: found.entrances.map((entrance) => ({
          providerId: entrance.providerId,
          code: entrance.code,
          name: entrance.name,
          type: entrance.type,
          icon: entrance.icon,
          status: entrance.enabled ? ('active' as const) : ('disabled' as const),
          // Kysely types a boolean expression as SqlBool, which is a
          // number on some drivers; the wire says boolean
          admits: entrance.admits === true,
          resolution: entrance.resolution ?? null,
          binding: bindingView(entrance.binding),
          lastSignInAt: instant(entrance.lastSignInAt),
          bound:
            entrance.bindingId === null
              ? null
              : {
                  id: entrance.bindingId,
                  subject: entrance.subject,
                  displayLabel: entrance.displayLabel,
                  boundAt: instant(entrance.boundAt) ?? '',
                  lastUsedAt: instant(entrance.lastUsedAt),
                  hasCredential: entrance.hasCredential === true,
                },
        })),
      },
      { locale },
    )
  }),

  createUserAuthBindingAssessment: Effect.fn('iam.createUserAuthBindingAssessment.handler')(
    function* ({ params, payload }) {
      const iam = yield* Iam
      const principal = yield* CurrentUser
      const checks = yield* iam.users.assessBinding(
        principal.tenantId,
        params.userId,
        params.providerId,
        { secret: payload.secret },
        principal,
      )
      return { checks }
    },
  ),

  putUserAuthBinding: Effect.fn('iam.putUserAuthBinding.handler')(function* ({ params, payload }) {
    const iam = yield* Iam
    const principal = yield* CurrentUser
    const id = yield* iam.users.putBinding(
      principal.tenantId,
      params.userId,
      params.providerId,
      { secret: payload.secret },
      principal,
    )
    return { id }
  }),

  deleteUserAuthBinding: Effect.fn('iam.deleteUserAuthBinding.handler')(function* ({ params }) {
    const iam = yield* Iam
    const principal = yield* CurrentUser
    yield* iam.users.revokeBinding(principal.tenantId, params.userId, params.providerId, principal)
    return { ok: true as const }
  }),
})
