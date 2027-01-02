import { Config, Effect, Option } from 'effect'
import { isIP } from 'node:net'

// How this deployment is reached, and which tenant an address is one of.
//
// Every tenant has an address of its own, its slug in front of the
// deployment's: QUALY_PUBLIC_URL is https://qualy.example.edu, and the
// tenant `law` is at https://law.qualy.example.edu. The deployment's own
// address belongs to none of them: it is the way in to all of them, where
// somebody says which is theirs.
//
// An IP address names nobody - a phone that tries a development machine has
// nothing else to go by - so whoever runs such a process says which
// tenant it is then (QUALY_TENANT), and nowhere is the answer where
// nobody did. Nothing else has a default either: an address that is not one of
// these leads nowhere.
//
// Whether a tenant of that name exists is not known here. One that one
// day brings a domain of its own would be looked up by it where this answers
// "nowhere", and nothing behind this would have to change for it.
//
// Its own subpath, like ./request: nothing here belongs in a browser bundle.

export interface Addresses {
  /** the deployment's own, an origin with nothing after it */
  readonly base: URL
  /** the tenant whoever goes by an IP address is at, where one is named */
  readonly atIp?: string | undefined
}

export type Addressed =
  | { readonly kind: 'tenant'; readonly slug: string }
  /** the deployment's own address, where the tenants are to be chosen from */
  | { readonly kind: 'entrance' }
  /** no address of this deployment; `beneath` its own, a mistyped one of a tenant */
  | { readonly kind: 'nowhere'; readonly beneath?: true }

const ENTRANCE: Addressed = { kind: 'entrance' }
const NOWHERE: Addressed = { kind: 'nowhere' }
const MISTYPED: Addressed = { kind: 'nowhere', beneath: true }

/** the same shape the database holds a slug to: lowercase, digits and single hyphens */
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
/** a label of a hostname, and no longer than one may be */
export const isSlug = (value: string): boolean => SLUG.test(value) && value.length <= 63

/** the name a Host header or an origin gives, without its port, the brackets of an IPv6 address or a last dot */
const hostnameOf = (host: string): string | undefined => {
  let name: string
  try {
    name = new URL(`http://${host}`).hostname
  } catch {
    return undefined
  }
  return name.replace(/^\[|\]$/g, '').replace(/\.$/, '')
}

/** where a request to this host is; a port says nothing of it */
export const addressedAt = ({ base, atIp }: Addresses, host: string | undefined): Addressed => {
  const name = host === undefined ? undefined : hostnameOf(host)
  if (name === undefined || name === '') return NOWHERE
  if (isIP(name) !== 0) return atIp === undefined ? NOWHERE : { kind: 'tenant', slug: atIp }
  const own = hostnameOf(base.host)
  if (name === own) return ENTRANCE
  const slug = name.endsWith(`.${own}`) ? name.slice(0, -`.${own}`.length) : undefined
  if (slug === undefined) return NOWHERE
  return isSlug(slug) ? { kind: 'tenant', slug } : MISTYPED
}

/**
 * The address a tenant is reached at. A deployment that is itself only
 * an IP address has no names to put before it: it is the one tenant's
 * that is named for it, and there is no address for any other.
 */
export const addressOf = ({ base, atIp }: Addresses, slug: string): URL | undefined => {
  const own = hostnameOf(base.host)
  if (own === undefined || isIP(own) !== 0) return atIp === slug ? new URL(base.origin) : undefined
  const address = new URL(base.origin)
  address.hostname = `${slug}.${own}`
  return address
}

/** where a development machine is reached, which is where the browser is served */
export const DEVELOPMENT_PUBLIC_URL = 'http://localhost:5180'

export const PUBLIC_URL_MALFORMED =
  'QUALY_PUBLIC_URL must be an absolute http(s) origin with no path, such as https://qualy.example.edu'

export const PUBLIC_URL_INSECURE =
  'QUALY_PUBLIC_URL must be https in production: a sign-in redirected back over http is one anybody on the path can take'

export const PUBLIC_URL_REQUIRED =
  'QUALY_PUBLIC_URL must be set in production: every tenant is reached at an address beneath it, and every link the product mails and every sign-in sent back from another server is addressed with it'

export const TENANT_MALFORMED =
  'QUALY_TENANT names the tenant somebody is at who comes by an IP address: lowercase letters, digits and hyphens, such as law'

/**
 * An origin and nothing else: no path, no query, no fragment, no credentials.
 *
 * Everything built from it is built by appending, so a trailing path would
 * quietly move every callback; a query or a credential in it would be carried
 * into addresses handed to somebody else's server.
 */
export const publicOriginFrom = (raw: string): string | undefined => {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return undefined
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined
  if (url.username !== '' || url.password !== '') return undefined
  if (url.search !== '' || url.hash !== '') return undefined
  if (url.pathname !== '/' && url.pathname !== '') return undefined
  return url.origin
}

const said = (name: string) =>
  Effect.map(
    Config.option(Config.String(name)),
    Option.match({
      onNone: () => undefined,
      onSome: (value) => (value.trim() === '' ? undefined : value.trim()),
    }),
  )

/**
 * What the environment says of this deployment's addresses. A development
 * machine is reached at the vite server; a production process says where it
 * is, over https, or does not start.
 */
export const addressesFromEnvironment = Effect.gen(function* () {
  const production =
    (yield* Config.String('NODE_ENV').pipe(Config.withDefault('development'))) === 'production'
  const refuse = (why: string) => Effect.die(new Error(why))
  const asked = yield* said('QUALY_PUBLIC_URL')
  if (production && asked === undefined) return yield* refuse(PUBLIC_URL_REQUIRED)
  const origin = asked === undefined ? DEVELOPMENT_PUBLIC_URL : publicOriginFrom(asked)
  if (origin === undefined) return yield* refuse(PUBLIC_URL_MALFORMED)
  if (production && !origin.startsWith('https:')) return yield* refuse(PUBLIC_URL_INSECURE)
  const atIp = yield* said('QUALY_TENANT')
  if (atIp !== undefined && !isSlug(atIp)) return yield* refuse(TENANT_MALFORMED)
  const addresses: Addresses = { base: new URL(origin), atIp }
  return addresses
})
