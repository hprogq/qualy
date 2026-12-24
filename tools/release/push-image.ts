import { spawnSync } from 'node:child_process'
import fs from 'node:fs'

// Publishes a release build-image.ts built: the image pushed under the
// registry path production pulls from, and a manifest naming it by digest. A
// tag is a name anyone with push rights can move; the digest is the image, so
// a deployment pulls the digest and nothing else.
//
//   node tools/release/push-image.ts <release> <registry> [--out <file>]
//
// <registry> is the path the image goes under (for CNB,
// docker.cnb.cool/<org>/<repo>); the caller has logged in to it. The image
// must be the one build-image.ts labelled: <release> as its version, built
// from a commit. The manifest (release.json by default) also carries the web
// release the image installs, which is what the public address answers once
// the release serves. The push is timed: the registry is on the other side of
// the world from the builder.

const args = process.argv.slice(2)
const outAt = args.indexOf('--out')
const out = outAt >= 0 ? args[outAt + 1] : 'release.json'
const [release, registry] = outAt >= 0 ? args.toSpliced(outAt, 2) : args
if (release === undefined || registry === undefined || out === undefined) {
  console.error('usage: node tools/release/push-image.ts <release> <registry> [--out <file>]')
  process.exit(2)
}
if (!/^[a-z0-9.-]+(:\d+)?(\/[a-z0-9._-]+)+$/.test(registry)) {
  console.error(
    `push-image: ${JSON.stringify(registry)} is not a registry path like docker.cnb.cool/<org>/<repo>`,
  )
  process.exit(2)
}

const NAME = 'qualy-server'
const image = `${NAME}:${release}`

function refuse(message: string): never {
  console.error(`push-image: ${message}`)
  process.exit(1)
}

const docker = (dockerArgs: readonly string[], inherit = false) => {
  const ran = spawnSync('docker', [...dockerArgs], {
    encoding: 'utf8',
    stdio: inherit ? 'inherit' : 'pipe',
  })
  if (ran.status !== 0) {
    refuse(`docker ${dockerArgs.join(' ')} failed${inherit ? '' : `:\n${ran.stderr}`}`)
  }
  return inherit ? '' : ran.stdout.trim()
}

// what build-image.ts made, before anything leaves this machine
const [platform = '', revision = '', version] = docker([
  'image',
  'inspect',
  image,
  '--format',
  '{{.Os}}/{{.Architecture}} {{index .Config.Labels "org.opencontainers.image.revision"}} {{index .Config.Labels "org.opencontainers.image.version"}}',
]).split(' ')
if (version !== release) refuse(`${image} is labelled ${version ?? '?'}`)
if (revision === '' || revision.endsWith('-dirty')) {
  refuse(`${release} was built from a working directory, not a commit (${revision || 'none'})`)
}

const current = JSON.parse(
  docker([
    'run',
    '--rm',
    '--entrypoint',
    'cat',
    image,
    '/app/packages/plugins/infra/web/client-dist/current.json',
  ]),
) as { releaseId?: unknown }
if (typeof current.releaseId !== 'string') refuse('the image names no web release')

const remote = `${registry}/${NAME}`
docker(['tag', image, `${remote}:${release}`])
const started = Date.now()
docker(['push', `${remote}:${release}`], true)
const seconds = Math.round((Date.now() - started) / 1000)
const digests = JSON.parse(
  docker(['image', 'inspect', `${remote}:${release}`, '--format', '{{json .RepoDigests}}']),
) as string[]
const pinned = digests.find((digest) => digest.startsWith(`${remote}@sha256:`))
if (pinned === undefined) refuse(`the registry gave ${remote}:${release} no digest`)
console.log(`push-image: ${NAME} in ${String(seconds)}s as ${pinned}`)

const manifest = {
  schema: 2,
  release,
  revision,
  platform,
  webRelease: current.releaseId,
  image: pinned,
}
fs.writeFileSync(out, `${JSON.stringify(manifest, null, 2)}\n`)
console.log(`push-image: ${release} recorded in ${out}`)
