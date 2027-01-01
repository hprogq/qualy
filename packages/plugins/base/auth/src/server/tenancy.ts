import { Context, Data, Effect, Layer, Option } from 'effect'
import { sql } from 'kysely'
import { addressOf } from '@qualy/api-kit/address'
import { currentRequestContext } from '@qualy/api-kit/request'
import { Places, type Place } from '@qualy/auth-contract/place'
import { withDatabase, type Orm } from '@qualy/plugin-database/server'
import { AuthConfig } from './auth-config.ts'
import { db } from './db.ts'

// Which institution a visitor who has not signed in is at.
//
// Everything anonymous needs an answer to this: which entrances the sign-in
// page lists, which row a provider code names, whose account a proof is
// about. It is one question with one answer, the address the request came to,
// as the http layer resolved it through its own trust policy - never the raw
// header here. An address says a name; whether there is an institution of that
// name, and whether anybody may sign in to it, is asked of the database.
//
// Outside a request nobody is at any, and there is nobody to fall back on: a
// command says which institution it means.

export interface AnonymousTenant {
  readonly id: string
  readonly slug: string
  readonly name: string
}

/** nobody can sign in here: no such tenant, or one that has lapsed */
export class TenantUnavailable extends Data.TaggedError('TenantUnavailable')<{}> {}

export class AnonymousTenantResolver extends Context.Service<
  AnonymousTenantResolver,
  { readonly resolve: Effect.Effect<AnonymousTenant, TenantUnavailable> }
>()('@qualy/plugin-auth/AnonymousTenantResolver') {}

/**
 * The tenants anybody can sign in to.
 *
 * A lapsed tenant is not a tenant one may sign in to, so the liveness test
 * travels with the lookup rather than being a second thing to remember.
 */
export const liveTenants = () =>
  db.query((k) =>
    k
      .selectFrom('Tenant')
      .select(['id', 'slug', 'name'])
      .where('enabled', '=', true)
      .where((eb) => eb.or([eb('expiresAt', 'is', null), eb('expiresAt', '>', sql<Date>`now()`)]))
      .orderBy('slug')
      .execute(),
  )

/** the ones a visitor chooses from */
export const listedTenants = () =>
  db.query((k) =>
    k
      .selectFrom('Tenant')
      .select(['id', 'slug', 'name'])
      .where('enabled', '=', true)
      .where('listed', '=', true)
      .where((eb) => eb.or([eb('expiresAt', 'is', null), eb('expiresAt', '>', sql<Date>`now()`)]))
      .execute(),
  )

const liveTenantBySlug = (slug: string) =>
  db.query((k) =>
    k
      .selectFrom('Tenant')
      .select(['id', 'slug', 'name'])
      .where('slug', '=', slug)
      .where('enabled', '=', true)
      .where((eb) => eb.or([eb('expiresAt', 'is', null), eb('expiresAt', '>', sql<Date>`now()`)]))
      .executeTakeFirst(),
  )

/** both answers to where somebody is, from the address they came to */
export const addressedTenantLayer: Layer.Layer<
  AnonymousTenantResolver | Places,
  never,
  Orm | AuthConfig
> = Layer.effectContext(
  Effect.gen(function* () {
    const { addresses } = yield* AuthConfig
    const withDb = yield* withDatabase
    const nowhere: Place = {
      kind: 'nowhere',
      ...(addresses === undefined ? {} : { entrance: addresses.base.origin }),
    }
    const here = Effect.gen(function* () {
      const request = Option.getOrUndefined(yield* currentRequestContext)
      const addressed = request?.addressed
      if (addressed === undefined || addressed.kind === 'nowhere') return nowhere
      if (addressed.kind === 'entrance') return addressed
      const tenant = yield* withDb(liveTenantBySlug(addressed.slug)).pipe(Effect.orDie)
      return tenant === undefined ? nowhere : ({ kind: 'institution', ...tenant } satisfies Place)
    })
    return Context.empty().pipe(
      Context.add(Places, {
        here,
        addressOf: (slug) => addresses && addressOf(addresses, slug)?.origin,
        institutions: withDb(
          db.query((k) =>
            k.selectFrom('Tenant').select(['id', 'slug', 'name']).orderBy('slug').execute(),
          ),
        ).pipe(Effect.orDie),
      }),
      Context.add(AnonymousTenantResolver, {
        resolve: Effect.flatMap(here, (place) =>
          place.kind === 'institution'
            ? Effect.succeed({ id: place.id, slug: place.slug, name: place.name })
            : Effect.fail(new TenantUnavailable()),
        ),
      }),
    )
  }),
)
