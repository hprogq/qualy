// The demonstration from nothing to a packed baseline, in one command.
//
//   pnpm demo:make                     everything, told from today
//   pnpm demo:make --without-ai        no conversations and no advice in it
//   pnpm demo:make --go-on <stamp>     from the checks on, over a story that is there
//
// What it takes: docker with the demo database running (docker compose
// --profile demo up -d postgres-demo), data/demo-private.env with the
// accounts' passwords and numbers, and for the last part the keys of the
// model providers in .env. About a quarter of an hour.
//
//   1. the pictures and the regulations, dated for today
//   2. the story, in a database kept in memory and in a process beside it:
//      a hundred thousand calls wait for the network or they do not
//   3. that database into the demo container, where every reference is checked
//   4. tools/demo/check.ts over it
//   5. the product served over it, and used (served.ts)
//   6. the baseline packed (snapshot.ts)
//
// Nothing that was there before is touched: the database gets a name of its
// own, and what it was made in is gone afterwards. The baseline of the last
// time is moved aside and not written over.

import { execFileSync, spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { NOW_VARIABLE } from './calendar.ts'

const { values: asked } = parseArgs({
  options: {
    'without-ai': { type: 'boolean', default: false },
    'go-on': { type: 'string' },
  },
})
const ROOT = process.cwd()
const goOn = asked['go-on']
if (goOn !== undefined && !/^\d{8}t\d{6}$/.test(goOn)) {
  throw new Error('--go-on takes the stamp of a story, as in qualy_demo_<stamp>')
}
// one that is there is told from the moment it was begun
const now =
  goOn === undefined
    ? new Date()
    : new Date(goOn.replace(/(....)(..)(..)t(..)(..)(..)/, '$1-$2-$3T$4:$5:$6Z'))
const stamp = goOn ?? now.toISOString().replaceAll(/[-:]/g, '').slice(0, 15).toLowerCase()
const DATABASE = `qualy_demo_${stamp}`
const WORK = path.join('data', 'demo-made', stamp)
const STORAGE = path.join(WORK, 'storage')
const BASELINE = process.env.QUALY_DEMO_SNAPSHOT_ROOT ?? path.join('data', 'demo-baseline')
const KEPT = 'qualy-postgres-demo'
const FORGE = `qualy-demo-forge-${stamp}`
const PORT = 3480

/** the images the release and the development stack are pinned to, read where they are pinned */
const pinned = (file: string, image: RegExp) => {
  const found = image.exec(fs.readFileSync(file, 'utf8'))
  if (found === null) throw new Error(`${file} pins no image like ${String(image)}`)
  return found[0]
}
const NODE = pinned('Dockerfile', /node:[\w.-]+@sha256:[0-9a-f]{64}/)
const POSTGRES = pinned('docker-compose.yml', /pgvector\/pgvector:[\w.-]+@sha256:[0-9a-f]{64}/)

const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim()
/** one of the tools in a container beside a database, with a sandbox of its own */
const beside = (container: string, database: string, script: string) =>
  spawnSync(
    'docker',
    [
      ...['run', '--rm', '--network', `container:${container}`, '--tmpfs', '/tmp:size=4g'],
      ...['-v', `${ROOT}:${ROOT}`, '-w', ROOT, '--env-file', given],
      ...Object.entries({
        ...shared,
        QUALY_DEMO_DATABASE_URL: `postgres://qualy:qualy@localhost:5432/${database}`,
        QUALY_SANDBOX_SOCKET: '/tmp/sandbox.sock',
      }).flatMap(([name, value]) => ['-e', `${name}=${value}`]),
      NODE,
      ...['sh', '-c', `node apps/sandbox/src/main.ts & sleep 3; exec node tools/demo/${script}`],
    ],
    { stdio: 'inherit' },
  ).status
const began = Date.now()
const say = (what: string) =>
  console.log(`\n[${String(Math.round((Date.now() - began) / 1000)).padStart(4)}s] ${what}`)

const shared = {
  [NOW_VARIABLE]: now.toISOString(),
  QUALY_DEMO_STORAGE_ROOT: STORAGE,
  QUALY_DEMO_PICTURES: path.join(WORK, 'pictures'),
}
// said in a file the container is given, never on a command line
const given = path.join(WORK, 'story.env')
const PRIVATE = [
  'QUALY_DEMO_ADMIN_PASSWORD',
  'QUALY_DEMO_PERSONA_PASSWORD',
  'QUALY_DEMO_STUDENT_BUSINESS_NO',
  'QUALY_DEMO_CLASS_LEAD_BUSINESS_NO',
  'QUALY_DEMO_EMAIL_DOMAIN',
  'QUALY_DEMO_TERMS',
  'QUALY_DEMO_EPISODES',
]
const keptUrl = `postgres://qualy:qualy@localhost:5434/${DATABASE}`
/** one of the tools beside this, over the finished database */
const tool = (script: string, args: readonly string[] = [], env: NodeJS.ProcessEnv = {}) => {
  const ended = spawnSync(process.execPath, [`tools/demo/${script}`, ...args], {
    stdio: 'inherit',
    env: { ...process.env, ...shared, QUALY_DEMO_DATABASE_URL: keptUrl, ...env },
  })
  if (ended.status !== 0) throw new Error(`${script} ended with ${String(ended.status)}`)
}

if (docker('inspect', '-f', '{{.State.Running}}', KEPT) !== 'true') {
  throw new Error(`${KEPT} is not running: docker compose --profile demo up -d postgres-demo`)
}
fs.mkdirSync(STORAGE, { recursive: true, mode: 0o700 })

fs.writeFileSync(
  given,
  PRIVATE.flatMap((name) => (process.env[name] ? [`${name}=${process.env[name]}`] : [])).join('\n'),
  { mode: 0o600 },
)
/** the story from nothing, as a database in the demo container */
const tell = async () => {
  let whole = false
  say('drawing what is dated')
  tool('render-assets.ts', ['--dated'])

  say('telling the story')
  try {
    docker(
      ...['run', '-d', '--name', FORGE, '-p', '127.0.0.1::5432', '--shm-size=1g'],
      ...['--tmpfs', '/var/lib/postgresql:size=6g'],
      ...['-e', 'POSTGRES_USER=qualy', '-e', 'POSTGRES_PASSWORD=qualy', '-e', 'POSTGRES_DB=story'],
      POSTGRES,
      'postgres',
      // it is made once and thrown away: nothing of it has to outlive a power cut
      ...['fsync=off', 'synchronous_commit=off', 'full_page_writes=off', 'shared_buffers=1GB']
        .concat(['max_connections=200', 'jit=off', 'autovacuum_naptime=5s'])
        .concat(['plan_cache_mode=force_generic_plan'])
        .flatMap((setting) => ['-c', setting]),
    )
    const port = docker('port', FORGE, '5432').split(':').at(-1)!
    for (let tries = 0; ; tries++) {
      // over the network: while it sets itself up it listens on its socket alone
      const ready = spawnSync('docker', [
        'exec',
        FORGE,
        'pg_isready',
        '-h',
        '127.0.0.1',
        '-U',
        'qualy',
      ])
      if (ready.status === 0) break
      if (tries > 60) throw new Error('the database of the story did not start')
      await new Promise((go) => setTimeout(go, 1000))
    }
    execFileSync(process.execPath, ['apps/cli/src/main.ts', 'deploy'], {
      stdio: 'inherit',
      env: { ...process.env, DATABASE_URL: `postgres://qualy:qualy@localhost:${port}/story` },
    })
    const told = beside(FORGE, 'story', 'seed.ts')
    if (told !== 0) throw new Error(`the story ended with ${String(told)}`)
    say(`putting it into ${KEPT} as ${DATABASE}`)
    const dump = execFileSync(
      'docker',
      ['exec', FORGE, 'pg_dump', '-U', 'qualy', '-Fc', '--no-owner', '--no-acl', 'story'],
      { maxBuffer: 1024 ** 3 },
    )
    docker('exec', KEPT, 'createdb', '-U', 'qualy', DATABASE)
    // its references are made after its rows, so a row that names nothing stops it
    execFileSync(
      'docker',
      [
        'exec',
        '-i',
        KEPT,
        'pg_restore',
        '-U',
        'qualy',
        '-d',
        DATABASE,
        '--no-owner',
        '--exit-on-error',
      ],
      { input: dump, stdio: ['pipe', 'inherit', 'inherit'] },
    )
    docker('exec', KEPT, 'psql', '-U', 'qualy', '-d', DATABASE, '-qc', 'analyze')
    whole = true
  } finally {
    if (whole) spawnSync('docker', ['rm', '-f', '-v', FORGE], { stdio: 'ignore' })
    else console.log(`what there was of it is in ${FORGE}; take it away with docker rm -f ${FORGE}`)
  }
}
try {
  if (goOn === undefined) await tell()
  say('checking what everybody opens onto')
  // what was told is kept to be looked at, and not handed to anybody
  if (beside(KEPT, DATABASE, 'check.ts') !== 0) {
    throw new Error(`something is missing; once it is right, go on with --go-on ${stamp}`)
  }
} finally {
  fs.rmSync(given, { force: true })
}

const keys = ['QUALY_LLM_BAILIAN_API_KEY', 'QUALY_LLM_TOKENHUB_API_KEY']
if (asked['without-ai'] || keys.some((name) => !process.env[name])) {
  say('no conversations: the keys of the model providers are missing, or nobody wants any')
} else {
  say('serving it, and using it')
  const site = `http://dlufl.localhost:${PORT}`
  const log = path.join(WORK, 'served.log')
  const out = fs.openSync(log, 'w', 0o600)
  const server = spawn(process.execPath, ['tools/demo/serve.ts', String(PORT)], {
    stdio: ['ignore', out, out],
    env: { ...process.env, ...shared, QUALY_DEMO_DATABASE_URL: keptUrl },
  })
  try {
    for (let tries = 0; ; tries++) {
      const answer = await fetch(`${site}/health/ready`).catch(() => undefined)
      if (answer?.ok) break
      if (server.exitCode !== null || tries > 90) throw new Error(`it is not served; see ${log}`)
      await new Promise((go) => setTimeout(go, 1000))
    }
    tool('served.ts', ['--site', site])
    tool('features.ts', ['--served'])
  } finally {
    server.kill('SIGTERM')
    await new Promise((go) => (server.exitCode === null ? server.once('exit', go) : go(0)))
  }
}

say('packing it')
if (fs.existsSync(path.join(BASELINE, 'qualy-demo.dump'))) {
  const aside = path.join(BASELINE, `previous-${stamp}`)
  fs.mkdirSync(aside, { mode: 0o700 })
  for (const file of ['qualy-demo.dump', 'storage.tar.gz']) {
    if (fs.existsSync(path.join(BASELINE, file))) {
      fs.renameSync(path.join(BASELINE, file), path.join(aside, file))
    }
  }
}
tool('snapshot.ts', ['--clear-runtime'], { QUALY_DEMO_SNAPSHOT_ROOT: BASELINE })
say(`done: ${BASELINE}, and the database ${DATABASE} in ${KEPT}`)
