import { Effect } from 'effect'
import type { ObjectReader } from '@qualy/plugin-ui-registry/plugin'
import { Rbac } from '@qualy/rbac-contract/effect'
import { Iam } from './index.ts'

// What one person, one kind of person and one way to sign in is called, by the
// rule of the page it is on.

export const personName = Effect.map(
  Iam,
  (iam) =>
    (id: string, { principal }: ObjectReader) =>
      Effect.map(iam.users.get(principal, id), ({ displayName }) => ({ name: displayName })),
)

export const userTypeName = Effect.map(
  Effect.all([Iam, Rbac]),
  ([iam, rbac]) =>
    (id: string, { principal }: ObjectReader) =>
      Effect.gen(function* () {
        yield* rbac.require(principal, 'auth.user-type.read')
        const types = yield* iam.userTypes.list(principal.tenantId)
        const type = types.find((one) => one.id === id)
        return type && { name: type.name }
      }),
)

export const signInName = Effect.map(
  Effect.all([Iam, Rbac]),
  ([iam, rbac]) =>
    (id: string, { principal }: ObjectReader) =>
      Effect.gen(function* () {
        yield* rbac.require(principal, 'auth.provider.read')
        const doors = yield* iam.providers.list(principal.tenantId)
        const door = doors.find((one) => one.id === id)
        return door && { name: door.name }
      }),
)
