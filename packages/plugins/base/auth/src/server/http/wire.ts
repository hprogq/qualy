import { Effect } from 'effect'
import { isReadableTimestamp } from '@qualy/api-kit'
import { BadRequest, pageSize } from '@qualy/api-kit/schema'
import type { AuthBindingDeclaration } from '@qualy/auth-contract/login'
import type { Principal } from '@qualy/rbac-contract'
import { Iam } from '../index.ts'
import type { UserTypeRow } from '../user-types.ts'
import type { UserProjection } from '../users/rows.ts'

// What the services answer, as the wire carries it.

// Rows leave the database in snake_case; the contract describes camelCase.
/**
 * What a reader is told, which for a system identity is not what the row stores.
 *
 * The rule enforced for a system type ignores placement_mode entirely: it may
 * stand at the tenant root and nowhere else. Reporting the stored column told
 * an administrator the recovery account may stand anywhere while every write
 * refused anything but the root.
 */
export const placementModeOf = (row: { isSystem: boolean; placementMode: string }) =>
  row.isSystem ? ('tenant-root' as const) : (row.placementMode as 'unrestricted' | 'allow-list')

export const toUserTypeDto = (row: UserTypeRow) => ({
  id: row.id,
  code: row.code,
  name: row.name,
  description: row.description,
  status: row.enabled ? ('active' as const) : ('disabled' as const),
  isSystem: row.isSystem,
  sortOrder: row.sortOrder,
  version: row.version,
  userCount: row.userCount,
  createdAt: new Date(row.createdAt).toISOString(),
  placementPolicy:
    placementModeOf(row) === 'allow-list'
      ? { mode: 'allow-list' as const, orgTypeIds: row.allowedOrgTypes }
      : { mode: placementModeOf(row) as 'unrestricted' | 'tenant-root' },
})

/** a binding declaration without its function: what to ask for, never how */
export const bindingView = (binding: AuthBindingDeclaration | null | undefined) =>
  binding === undefined || binding === null
    ? null
    : binding.mode === 'managed'
      ? {
          mode: 'managed' as const,
          secret: {
            label: binding.secret.label,
            hint: binding.secret.hint ?? null,
            minLength: binding.secret.minLength,
            maxLength: binding.secret.maxLength,
          },
        }
      : { mode: 'self' as const }

/** a page of the reader's own sign-ins or sessions */
export const SELF_PAGE_SIZE = 20

/** a page of the reader's own records, as asked for, within bounds */
export const numberedPageSize = (limit: string | undefined) => pageSize(limit, SELF_PAGE_SIZE)

/**
 * The stretch of time a reader asked for, refused when postgres could not
 * read it rather than failing when it tries.
 */
export const periodOf = Effect.fnUntraced(function* (query: {
  readonly from?: string | undefined
  readonly to?: string | undefined
}) {
  for (const bound of [query.from, query.to]) {
    if (bound !== undefined && !isReadableTimestamp(bound)) {
      return yield* new BadRequest({ message: `not a timestamp: ${bound}` })
    }
  }
  return {
    ...(query.from === undefined ? {} : { from: query.from }),
    ...(query.to === undefined ? {} : { to: query.to }),
  }
})

/** a timestamp as the wire carries it; the driver hands back either shape */
export const instant = (value: Date | string | null): string | null =>
  value === null ? null : value instanceof Date ? value.toISOString() : String(value)

type SignInRow = Effect.Success<
  ReturnType<Iam['Service']['selfSecurity']['signIns']>
>['rows'][number]
type SessionRow = Effect.Success<ReturnType<Iam['Service']['selfSecurity']['sessions']>>[number]

/** one attempt to sign in, as the record reads it to `reader`, whoever it is about */
export const signInItem = (reader: Principal) => (row: SignInRow) => ({
  id: row.id,
  occurredAt: instant(row.occurredAt) ?? '',
  outcome: row.outcome === 'success' ? ('success' as const) : ('failure' as const),
  entrance: row.providerName === null ? null : { name: row.providerName, type: row.providerType },
  current: row.sessionId !== null && row.sessionId === reader.sessionId,
  clientIp: row.clientIp,
  userAgent: row.userAgent,
})

/** one open session, as the record reads it to `reader`, whoever it is about */
export const sessionItem = (reader: Principal) => (row: SessionRow) => ({
  id: row.id,
  current: row.id === reader.sessionId,
  entrance:
    row.providerName === null || row.providerType === null
      ? null
      : { name: row.providerName, type: row.providerType },
  createdAt: instant(row.createdAt) ?? '',
  lastUsedAt: instant(row.lastUsedAt),
  expiresAt: instant(row.expiresAt) ?? '',
  clientIp: row.loginIp,
  userAgent: row.userAgent,
})

export const toUserDto = (row: UserProjection) => ({
  id: row.id,
  businessNo: row.businessNo,
  email: row.email,
  emailVerifiedAt: instant(row.emailVerifiedAt),
  displayName: row.displayName,
  status: row.enabled ? ('active' as const) : ('disabled' as const),
  version: row.version,
  userType: { id: row.userTypeId, code: row.userTypeCode, name: row.userTypeName },
  primaryOrgNode: { id: row.primaryOrgNodeId, name: row.primaryOrgNodeName },
  manageable: row.manageable,
})
