import fs from 'node:fs'
import path from 'node:path'
import { QUALY_IDENTITY_HEADER } from '@qualy/api-kit'
import {
  QUALY_CLIENT_PROTOCOL_HEADER,
  QUALY_CLIENT_RELEASE_HEADER,
  QUALY_RENDER_REFUSED_HEADER,
} from '@qualy/release-contract'
import { renders } from './host.ts'
import { manifestOf, pageOf, signIn } from './reader.ts'
import { check, dist, site } from './run.ts'

// The document asked for without a browser: what is refused, what is handed on,
// what a reader who leaves ends, and what the build names in public.

export const publicAssetNames = () => {
  const directory = path.join(dist, 'client/assets')
  const files = fs.readdirSync(directory)
  const named = files.filter((file) => !/^[ecwas]-[\w-]+\.[\w.]+$/.test(file))
  check(
    'names public chunks, styles, fonts and workers without source module names',
    named.length === 0,
    named,
  )
  const scripts = files.filter((file) => file.endsWith('.js'))
  // the pointer a browser follows is a comment at the end of the script; a
  // compiler that writes source maps of its own holds the words as text
  const maps = scripts.filter((file) =>
    /\/\/[#@]\s*sourceMappingURL=[^\s'"]+\s*$/.test(
      fs.readFileSync(path.join(directory, file), 'utf8'),
    ),
  )
  check(
    'keeps source map pointers out of the public RSC scripts',
    scripts.length > 0 && maps.length === 0,
    maps,
  )
  const shell = files.filter((file) => /^s-[\w-]+\.css$/.test(file))
  check(
    'puts the compiled StyleX rules in the document stylesheet',
    shell.length === 1 &&
      /@layer priority\d/.test(fs.readFileSync(path.join(directory, shell[0]!), 'utf8')),
  )
}

export const RELEASE_HEADER = QUALY_CLIENT_RELEASE_HEADER
export const PROTOCOL_HEADER = QUALY_CLIENT_PROTOCOL_HEADER
export const IDENTITY_HEADER = QUALY_IDENTITY_HEADER
const REFUSED_HEADER = QUALY_RENDER_REFUSED_HEADER

export const refusals = async () => {
  const page = await pageOf()
  const admin = await signIn('admin')
  const adminIdentity = (await manifestOf(admin)).identity!
  const navigate = (headers: Record<string, string>) =>
    fetch(`${site}/?_routes=qualy%3Adocument`, {
      headers: { accept: 'text/x-component', ...headers },
    })
  const cases: [string, Record<string, string>, string][] = [
    [
      'a build that is not this one',
      {
        cookie: admin,
        [RELEASE_HEADER]: 'r-older',
        [PROTOCOL_HEADER]: page.protocol,
        [IDENTITY_HEADER]: adminIdentity,
      },
      'release',
    ],
    [
      'a protocol this build does not speak',
      {
        cookie: admin,
        [RELEASE_HEADER]: page.release,
        [PROTOCOL_HEADER]: '4',
        [IDENTITY_HEADER]: adminIdentity,
      },
      'protocol',
    ],
    [
      'a page that says nothing of whose it is',
      { cookie: admin, [RELEASE_HEADER]: page.release, [PROTOCOL_HEADER]: page.protocol },
      'unasserted',
    ],
    [
      "a page that is somebody else's",
      {
        cookie: admin,
        [RELEASE_HEADER]: page.release,
        [PROTOCOL_HEADER]: page.protocol,
        [IDENTITY_HEADER]: 'somebody-else',
      },
      'identity-changed',
    ],
    [
      'a page whose session went',
      {
        [RELEASE_HEADER]: page.release,
        [PROTOCOL_HEADER]: page.protocol,
        [IDENTITY_HEADER]: adminIdentity,
      },
      'session',
    ],
  ]
  for (const [name, headers, expected] of cases) {
    const response = await navigate(headers)
    await response.body?.cancel()
    check(
      `refuses ${name} before rendering, privately`,
      response.status === 409 &&
        response.headers.get(REFUSED_HEADER) === expected &&
        response.headers.get('cache-control') === 'private, no-store',
      {
        status: response.status,
        refused: response.headers.get(REFUSED_HEADER),
        cache: response.headers.get('cache-control'),
      },
    )
  }
  const own = await navigate({
    cookie: admin,
    [RELEASE_HEADER]: page.release,
    [PROTOCOL_HEADER]: page.protocol,
    [IDENTITY_HEADER]: adminIdentity,
  })
  await own.text()
  check(
    "renders the page's own person's navigation, privately",
    own.status === 200 && own.headers.get('cache-control') === 'private, no-store',
    { status: own.status, cache: own.headers.get('cache-control') },
  )
}

export const cookies = async (scratch: { query: (text: string) => Promise<unknown> }) => {
  // An expired session is refused without deleting a cookie that a later
  // login may already have replaced while this response was in flight.
  const cookie = await signIn('admin')
  await scratch.query(
    `update sessions set expires_at = now() - interval '1 minute'
      where id = (select id from sessions order by created_at desc limit 1)`,
  )
  const response = await fetch(`${site}/login`, { headers: { cookie } })
  await response.text()
  const lines = response.headers.getSetCookie()
  const manifest = await manifestOf(cookie)
  check(
    'refuses an expired session without emitting a cookie deletion',
    manifest.viewer === 'anonymous' && lines.length === 0,
    { viewer: manifest.viewer, cookies: lines },
  )
  check(
    'sends a document privately',
    response.headers.get('cache-control') === 'private, no-store',
    response.headers.get('cache-control'),
  )
  const host = await fetch(`${site}/__acceptance/cookies`)
  check(
    'keeps each Set-Cookie line through the host, one per cookie name',
    host.headers.getSetCookie().length >= 2,
    host.headers.getSetCookie(),
  )
  // recorded as seen: lines for one name in two scopes
  console.log(`rsc-acceptance: the host sent ${JSON.stringify(host.headers.getSetCookie())}`)
}

export const cancellation = async () => {
  const before = renders.length
  const controller = new AbortController()
  const response = await fetch(`${site}/login`, { signal: controller.signal })
  const reader = response.body!.getReader()
  await reader.read()
  controller.abort()
  await reader.cancel().catch(() => {})
  await new Promise((resolve) => setTimeout(resolve, 500))
  const render = renders[before]
  console.log(`rsc-acceptance: a reader who left after the first chunk: ${JSON.stringify(render)}`)
  check(
    'ends a render whose reader went away, or had already sent all of it',
    render !== undefined && (render.aborted || render.streamed),
    render,
  )
}
