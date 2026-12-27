import { Effect, Redacted } from 'effect'
import { sql } from 'kysely'
import { DERIVED_CONFIG_KEY } from '@qualy/auth-contract/login'
import { translateConstraints } from '@qualy/plugin-database/server/constraints'
import type { Principal } from '@qualy/rbac-contract'
import { ProviderCreated, ProviderUpdated } from '../../actions.ts'
import { actorOf } from '../audit-actor.ts'
import { iconOf } from '../login-icons.ts'
import { db } from '../db.ts'
import {
  effectiveValues,
  explicitValues,
  parseTyped,
  visibleIn,
  wireOf,
} from '../entrance-values.ts'
import {
  ProviderConfigInvalid,
  providerConstraints,
  ProviderIdentityNamespaceInUse,
} from '../errors.ts'
import { configOf, entranceSecrets } from '../readiness.ts'
import { MANAGE, type ProvidersAuthority, TRUST } from './authority.ts'
import type { ProvidersDeps } from './deps.ts'
import { everBound, everSignedIn, jsonb } from './rows.ts'

// Adding a way in, saying what it needs, and taking a secret back out.

export const makeConfiguring = (
  deps: ProvidersDeps,
  { write, requireEither, current, kindOf, stillReady }: ProvidersAuthority,
) => {
  const { rbac, audit, drivers, secrets, readiness } = deps

  return {
    /**
     * The kinds of entrance an administrator may add, each with what it
     * needs to be told. Only drivers that say entrances of their kind can be
     * made are listed; the rest are provisioned and never offered.
     */
    kinds: Effect.gen(function* () {
      return (yield* drivers.all).flatMap(({ driver }) =>
        driver.provisioning.mode !== 'tenant-managed'
          ? []
          : [
              {
                type: driver.type,
                label: driver.provisioning.entrance.label,
                about: driver.provisioning.entrance.about ?? null,
                icon: iconOf(null, driver.icon),
                // flat rather than a union per kind: a screen reads every
                // field the same way and ignores what its kind does not use
                fields: driver.provisioning.entrance.fields.map((field) => ({
                  key: field.key,
                  label: field.label,
                  hint: field.hint ?? null,
                  kind: field.kind,
                  required: field.required,
                  section: field.section ?? ('basic' as const),
                  visibleWhen:
                    field.visibleWhen === undefined
                      ? null
                      : {
                          field: field.visibleWhen.field,
                          equals: wireOf(field.visibleWhen.equals),
                        },
                  options:
                    field.kind === 'choice'
                      ? field.options.map((option) => ({
                          value: option.value,
                          label: option.label,
                        }))
                      : [],
                  defaultValue:
                    (field.kind === 'choice' ||
                      field.kind === 'toggle' ||
                      field.kind === 'number') &&
                    field.defaultValue !== undefined
                      ? wireOf(field.defaultValue)
                      : null,
                  min: field.kind === 'number' ? (field.min ?? null) : null,
                  max: field.kind === 'number' ? (field.max ?? null) : null,
                  step: field.kind === 'number' ? (field.step ?? null) : null,
                })),
              },
            ],
      )
    }),

    /** a new door: its kind, its name and its address, and nothing else yet */
    create: Effect.fn('Iam.providers.create')(function* (
      tenantId: string,
      input: { type: string; code: string; name: string },
      as: Principal,
    ) {
      yield* kindOf(input.type)
      return yield* write(tenantId, as, [TRUST], () =>
        Effect.gen(function* () {
          // a new entrance goes to the end of the sign-in page
          const last = yield* db.query((k) =>
            k
              .selectFrom('AuthProvider')
              .select((eb) => eb.fn.max('sortOrder').as('sortOrder'))
              .where('tenantId', '=', tenantId)
              .where('deletedAt', 'is', null)
              .executeTakeFirst(),
          )
          // only an insert can land on an address already taken
          const created = yield* db
            .query((k) =>
              k
                .insertInto('AuthProvider')
                .values({
                  tenantId,
                  code: input.code,
                  type: input.type,
                  name: input.name,
                  config: jsonb({}),
                  // out of service until it has what its kind needs
                  enabled: false,
                  sortOrder: Number(last?.sortOrder ?? -1) + 1,
                } as never)
                .returning('id')
                .executeTakeFirstOrThrow(),
            )
            .pipe(translateConstraints(providerConstraints))
          yield* audit.record(ProviderCreated, {
            tenantId,
            actor: yield* actorOf(tenantId, as),
            target: { id: created.id, label: input.name },
            details: { type: input.type, code: input.code },
          })
          return created.id
        }),
      )
    }),

    /**
     * The name, and whichever settings were sent.
     *
     * A text or url box sent empty clears that setting; a box not sent keeps
     * it. A secret sent empty, or not sent, keeps what is stored - clearing
     * one is its own request. What is saved need not be complete: only a
     * door in service has to stay ready. The address and the kind never move.
     */
    update: Effect.fn('Iam.providers.update')(function* (
      tenantId: string,
      providerId: string,
      input: {
        expectedVersion: number
        name?: string | undefined
        values?: Readonly<Record<string, string>> | undefined
      },
      as: Principal,
    ) {
      return yield* write(tenantId, as, [], () =>
        Effect.gen(function* () {
          const provider = yield* current(tenantId, providerId, input.expectedVersion)
          const lacked = provider.enabled ? (yield* readiness(provider)).missing : []
          const previous = configOf(provider.config)
          const changed: string[] = []
          const renamed = input.name !== undefined && input.name !== provider.name
          // A name is arranging the door; a setting is what it believes.
          // Each is asked for what the save touches, before anything is
          // judged, so a caller with neither learns nothing about the door.
          const configuring = input.values !== undefined && Object.keys(input.values).length > 0
          if (renamed) yield* rbac.require(as, MANAGE)
          if (configuring) yield* rbac.require(as, TRUST)
          if (!renamed && !configuring) yield* requireEither(as)
          if (renamed) changed.push('name')
          let config: Readonly<Record<string, unknown>> = previous
          const replacedSecrets: [string, string][] = []

          if (input.values !== undefined) {
            const kind = yield* kindOf(provider.type)
            const fields = new Map(kind.fields.map((field) => [field.key, field]))
            const next = explicitValues(kind, previous)
            let typedChanged = false
            for (const [key, raw] of Object.entries(input.values)) {
              const field = fields.get(key)
              if (field === undefined) return yield* new ProviderConfigInvalid({ field: key })
              if (field.kind === 'secret') {
                const typed = raw.trim()
                if (typed === '') continue
                replacedSecrets.push([key, typed])
                changed.push(key)
                continue
              }
              const parsed = parseTyped(field, raw)
              if (!parsed.ok) return yield* new ProviderConfigInvalid({ field: key })
              if (next[key] === parsed.value) continue
              if (parsed.value === undefined) delete next[key]
              else next[key] = parsed.value
              typedChanged = true
              changed.push(key)
            }
            if (typedChanged) {
              // what the driver derives is worked out from the values as the
              // form will show them: defaults applied, hidden fields left out
              const effective = effectiveValues(kind, next)
              const shown = Object.fromEntries(
                kind.fields
                  .filter((field) => field.kind !== 'secret' && visibleIn(field, effective))
                  .flatMap((field) =>
                    effective[field.key] === undefined ? [] : [[field.key, effective[field.key]!]],
                  ),
              )
              let derived: Readonly<Record<string, unknown>> | undefined
              if (kind.prepareConfig !== undefined) {
                const prepared = yield* kind.prepareConfig({ values: shown })
                if (!prepared.ok)
                  return yield* new ProviderConfigInvalid({ field: prepared.invalid })
                derived = prepared.derived
              }
              config = {
                ...next,
                ...(derived === undefined ? {} : { [DERIVED_CONFIG_KEY]: derived }),
              }
              // who the door speaks for is fixed once it has spoken for
              // anybody - an account bound through it, even one since
              // withdrawn, or anybody let in through it: another server
              // behind the same door would start answering for the people it
              // already let in. A door that finds people by a field of their
              // own binds nothing, so for it the first sign-in is the first
              // time its settings named anybody. Both are asked under the
              // lock, where a bind and a sign-in wait their turn.
              const before = effectiveValues(kind, previous)
              const moved = (kind.identityNamespaceKeys ?? []).find(
                (key) => before[key] !== effective[key],
              )
              if (
                moved !== undefined &&
                ((yield* everBound(tenantId, providerId)) ||
                  (yield* everSignedIn(tenantId, providerId)))
              ) {
                return yield* new ProviderIdentityNamespaceInUse({ field: moved })
              }
            }
          }

          if (changed.length === 0) return provider.version
          yield* db.query((k) =>
            k
              .updateTable('AuthProvider')
              .set({
                ...(renamed ? { name: input.name! } : {}),
                ...(config === previous ? {} : { config: jsonb(config) }),
                version: provider.version + 1,
                updatedAt: sql<Date>`now()`,
              } as never)
              .where('tenantId', '=', tenantId)
              .where('id', '=', providerId)
              .execute(),
          )
          for (const [key, value] of replacedSecrets) {
            yield* secrets.put(
              { ...entranceSecrets(tenantId, providerId), key },
              Redacted.make(value),
            )
          }
          yield* stillReady(provider, config, lacked)
          yield* audit.record(ProviderUpdated, {
            tenantId,
            actor: yield* actorOf(tenantId, as),
            target: { id: provider.id, label: renamed ? input.name! : provider.name },
            details: {
              fields: [
                ...(renamed ? (['name'] as const) : []),
                ...(changed.some((key) => key !== 'name') ? (['settings'] as const) : []),
              ],
              keys: changed.filter((key) => key !== 'name'),
            },
          })
          return provider.version + 1
        }),
      )
    }),

    /** one stored secret, taken away; refused while the door needs it in service */
    clearSecret: Effect.fn('Iam.providers.clearSecret')(function* (
      tenantId: string,
      providerId: string,
      key: string,
      expectedVersion: number,
      as: Principal,
    ) {
      return yield* write(tenantId, as, [TRUST], () =>
        Effect.gen(function* () {
          const provider = yield* current(tenantId, providerId, expectedVersion)
          const kind = yield* kindOf(provider.type)
          if (!kind.fields.some((field) => field.key === key && field.kind === 'secret')) {
            return yield* new ProviderConfigInvalid({ field: key })
          }
          const lacked = provider.enabled ? (yield* readiness(provider)).missing : []
          const removed = yield* secrets.delete({ ...entranceSecrets(tenantId, providerId), key })
          if (!removed) return provider.version
          yield* stillReady(provider, provider.config, lacked)
          yield* db.query((k) =>
            k
              .updateTable('AuthProvider')
              .set({ version: provider.version + 1, updatedAt: sql<Date>`now()` })
              .where('tenantId', '=', tenantId)
              .where('id', '=', providerId)
              .execute(),
          )
          yield* audit.record(ProviderUpdated, {
            tenantId,
            actor: yield* actorOf(tenantId, as),
            target: { id: provider.id, label: provider.name },
            details: { fields: ['settings'], keys: [key] },
          })
          return provider.version + 1
        }),
      )
    }),
  }
}
