import { Effect } from 'effect'
import type { PeopleReading } from '@qualy/auth-contract/people'
import type { Iam } from './index.ts'

// The people on the pages of people, for whoever else tells of them
// (`PeopleReading` in the contract). Whom somebody may read is decided by the
// reads of those pages.

export const peopleReadingOf = ({
  users,
}: Pick<typeof Iam.Service, 'users'>): typeof PeopleReading.Service => ({
  units: Effect.fn('PeopleReading.units')(function* (as, locale) {
    const [frame, counts] = yield* Effect.all([users.frame(as, locale), users.headcounts(as)], {
      concurrency: 'unbounded',
    })
    if (frame === null) return null
    const kinds = new Map(frame.orgTypes.map(({ id, name }) => [id, name]))
    return frame.units.map(({ id, name, parentId, orgTypeId }) => ({
      id,
      name,
      parentId,
      kind: kinds.get(orgTypeId) ?? '',
      people: counts?.get(id) ?? 0,
    }))
  }),
  find: (as, { search, unitId, page, pageSize }) =>
    users
      .table(as, {
        ...(search === undefined ? {} : { search }),
        ...(unitId === undefined ? {} : { unitId }),
        page: String(page),
        limit: String(pageSize),
      })
      .pipe(
        // nothing it is asked here narrows by a column
        Effect.catchTag('BAD_REQUEST', (error) => Effect.die(error)),
        Effect.map(
          (found) =>
            found && {
              total: found.total,
              page: found.page,
              items: found.items.map((one) => ({
                id: one.id,
                name: one.displayName,
                number: one.businessNo,
                type: one.userType.name,
                unit: one.unit,
                roles: one.roles.map(({ name }) => name),
                state: one.state,
              })),
            },
        ),
      ),
  read: Effect.fn('PeopleReading.read')(
    function* (as, userId) {
      const [{ user, orgPath, lastSignInAt }, { entrances }] = yield* Effect.all(
        [users.detail(as, userId), users.entrances(as, userId)],
        { concurrency: 'unbounded' },
      )
      return {
        id: user.id,
        name: user.displayName,
        number: user.businessNo,
        type: user.userTypeName,
        units: orgPath.map(({ name }) => name),
        unitId: user.primaryOrgNodeId,
        disabled: !user.enabled,
        lastSignInAt: lastSignInAt === null ? null : new Date(lastSignInAt).getTime(),
        waysIn: entrances.map(({ name, enabled, admits, binding, bindingId }) => ({
          name,
          open: enabled,
          admits: Boolean(admits),
          ready: binding == null ? null : bindingId !== null,
        })),
      }
    },
    Effect.catchTag('USER_NOT_FOUND', () => Effect.succeed(null)),
  ),
})
