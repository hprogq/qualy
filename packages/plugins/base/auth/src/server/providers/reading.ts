import { Effect } from 'effect'
import { effectiveValues, wireOf } from '../entrance-values.ts'
import { ProviderNotFound } from '../errors.ts'
import { iconOf } from '../login-icons.ts'
import { configOf, entranceSecrets, type ReadinessGap, unreadableSecretsOf } from '../readiness.ts'
import type { ProvidersDeps } from './deps.ts'
import { providerRows, sessionsByUserType, tenantSlug, usageOf } from './rows.ts'

// The ways in as an administrator reads them.

export const makeProviderReading = (deps: ProvidersDeps) => {
  const { withDb, drivers, secrets, readiness, origin } = deps

  return {
    list: Effect.fn('Iam.providers.list')(function* (tenantId: string) {
      const found = yield* withDb(providerRows(tenantId)).pipe(
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
      )
      const rows = []
      for (const row of found) {
        const answer = yield* readiness(row)
        const driver = (yield* drivers.forType(row.type))?.driver
        const provisioning = driver?.provisioning
        rows.push({
          id: row.id,
          code: row.code,
          type: row.type,
          // what its driver calls the kind; none where no installed driver claims it
          kindLabel:
            provisioning === undefined
              ? null
              : provisioning.mode === 'tenant-managed'
                ? provisioning.entrance.label
                : provisioning.label,
          name: row.name,
          status: row.enabled ? ('active' as const) : ('disabled' as const),
          setup: answer.ready ? ('complete' as const) : ('incomplete' as const),
          isSystem: row.isSystem,
          sortOrder: row.sortOrder,
          prominence: row.prominence,
          recommended: row.recommended,
          icon: iconOf(row.icon, driver?.icon),
          iconChosen: row.icon !== null,
          version: row.version,
          audience:
            row.audienceMode === 'unrestricted'
              ? ({ mode: 'unrestricted' } as const)
              : ({ mode: 'allow-list', userTypeIds: row.userTypeIds } as const),
        })
      }
      return rows
    }),

    /**
     * One door as its settings screen reads it: what it still lacks, the
     * settings it holds, which secrets are stored (never what they are), and
     * what deleting it would end.
     */
    detail: Effect.fn('Iam.providers.detail')(function* (tenantId: string, providerId: string) {
      return yield* withDb(
        Effect.gen(function* () {
          const provider = (yield* providerRows(tenantId)).find((row) => row.id === providerId)
          if (provider === undefined) return yield* new ProviderNotFound()
          const answer = yield* readiness(provider)
          const kind = (yield* drivers.forType(provider.type))?.driver.provisioning
          const fields = kind?.mode === 'tenant-managed' ? kind.entrance.fields : []
          const owner = entranceSecrets(tenantId, providerId)
          const stored = fields.some((field) => field.kind === 'secret')
            ? yield* secrets.keysOf(owner)
            : []
          const unreadable = yield* unreadableSecretsOf(secrets, owner, stored)
          const config = configOf(provider.config)
          // where its kind expects to be called back, when it has one and
          // this deployment has an address to be called back at
          const driver = (yield* drivers.forType(provider.type))?.driver
          const callbackPath = driver?.callback?.({ code: provider.code })
          const callbackUrl =
            callbackPath === undefined
              ? null
              : yield* origin.resolve({ id: tenantId, slug: yield* tenantSlug(tenantId) }).pipe(
                  Effect.map((base) => new URL(callbackPath, base).toString()),
                  Effect.catchTag('PublicOriginUnavailable', () => Effect.succeed(null)),
                )
          return {
            callbackUrl,
            provider: {
              id: provider.id,
              code: provider.code,
              type: provider.type,
              kindLabel:
                kind === undefined
                  ? null
                  : kind.mode === 'tenant-managed'
                    ? kind.entrance.label
                    : kind.label,
              name: provider.name,
              status: provider.enabled ? ('active' as const) : ('disabled' as const),
              setup: answer.ready ? ('complete' as const) : ('incomplete' as const),
              isSystem: provider.isSystem,
              sortOrder: provider.sortOrder,
              prominence: provider.prominence,
              recommended: provider.recommended,
              icon: iconOf(provider.icon, driver?.icon),
              iconChosen: provider.icon !== null,
              version: provider.version,
              audience:
                provider.audienceMode === 'unrestricted'
                  ? ({ mode: 'unrestricted' } as const)
                  : ({ mode: 'allow-list', userTypeIds: provider.userTypeIds } as const),
            },
            missing: answer.missing as ReadinessGap[],
            // every setting as its box shows it, defaults included, so the
            // form and the fields it shows conditionally read the same values
            config:
              kind?.mode === 'tenant-managed'
                ? Object.fromEntries(
                    Object.entries(effectiveValues(kind.entrance, config)).map(([key, value]) => [
                      key,
                      wireOf(value),
                    ]),
                  )
                : {},
            secrets: fields
              .filter((field) => field.kind === 'secret')
              .map((field) => ({
                key: field.key,
                stored: stored.includes(field.key),
                // stored and not openable here: it has to be typed again
                readable: !unreadable.includes(field.key),
              })),
            usage: {
              ...(yield* usageOf(tenantId, providerId)),
              sessionsByUserType: yield* sessionsByUserType(tenantId, providerId),
            },
          }
        }),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
    }),
  }
}
