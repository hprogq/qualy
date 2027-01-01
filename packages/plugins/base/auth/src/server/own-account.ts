import { Effect } from 'effect'
import type { OwnAccount } from '@qualy/auth-contract'
import { deviceWords } from '@qualy/auth-contract/user-agent'
import type { Iam } from './index.ts'

// The account somebody reads on its pages, for whoever else tells it to them
// (`OwnAccount` in the contract). Nothing is read here that the pages do not
// read, and what stays on them is left out.

const at = (moment: Date | string) => new Date(moment).getTime()
const maybe = (moment: Date | string | null) => (moment === null ? null : at(moment))
const instant = (ms: number) => new Date(ms).toISOString()

export const ownAccountOf = ({
  self,
  selfSecurity,
}: Pick<typeof Iam.Service, 'self' | 'selfSecurity'>): typeof OwnAccount.Service => ({
  read: Effect.fn('OwnAccount.read')(
    function* (as) {
      const [profile, doors] = yield* Effect.all([self.profile(as), self.entrances(as)], {
        concurrency: 'unbounded',
      })
      const { displayName: name, businessNo, email, emailVerified: verified } = profile
      return {
        name,
        businessNo,
        userType: profile.userType.name,
        units: profile.unitLineage.map((unit) => unit.name),
        email: email === null ? null : { address: email, verified },
        password: profile.passwordStatus,
        waysIn: doors.map(({ name, binding, bound, bindHref, lastSignInAt }) => ({
          name,
          bound: binding?.mode === 'self' ? bound !== null : null,
          bindable: bindHref !== null,
          lastUsedAt: maybe(lastSignInAt),
        })),
      }
    },
    Effect.catchTag('USER_NOT_FOUND', () => Effect.succeed(null)),
  ),
  signIns: (as, { succeeded, from, to, page, pageSize }) =>
    selfSecurity
      .signIns(
        as,
        {
          ...(succeeded === undefined ? {} : { outcome: succeeded ? 'success' : 'failure' }),
          ...(from === undefined ? {} : { from: instant(from) }),
          ...(to === undefined ? {} : { to: instant(to) }),
        },
        { page, pageSize },
      )
      .pipe(
        Effect.map(({ rows, total, page }) => ({
          items: rows.map((row) => ({
            at: at(row.occurredAt),
            succeeded: row.outcome === 'success',
            way: row.providerName,
            device: deviceWords(row.userAgent),
            current: row.sessionId !== null && row.sessionId === as.sessionId,
          })),
          total,
          page,
        })),
      ),
  devices: (as, most) =>
    selfSecurity.sessions(as, { limit: most + 1 }).pipe(
      Effect.map((rows) => ({
        items: rows.slice(0, most).map((row) => ({
          way: row.providerName,
          device: deviceWords(row.userAgent),
          current: row.id === as.sessionId,
          since: at(row.createdAt),
          lastUsedAt: maybe(row.lastUsedAt),
        })),
        more: rows.length > most,
      })),
    ),
  changes: (as, page) =>
    selfSecurity.accountChanges(as, {}, page).pipe(
      Effect.map(({ items, total, page }) => ({
        items: items.map(({ occurredAt, name, actor }) => ({
          at: at(occurredAt),
          what: name,
          bySelf: actor === 'self',
        })),
        total,
        page,
      })),
    ),
})
