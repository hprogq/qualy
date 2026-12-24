import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { text } from 'node:stream/consumers'
import { setTimeout as delay } from 'node:timers/promises'
import { ADMIN_FORMULAS, FORMULAS } from '../demo/formulas.ts'

// What the sandbox of a release takes and how fast it answers, sealed and
// limited as deploy/compose.yaml runs it. Asked from a container of its own,
// the way a server asks: through the product's client, over the socket.
//
//   node tools/benchmarks/sandbox.ts <image> [--memory 1g] [--cpus 2]
//
// Run by hand: before the limits in compose.yaml are changed, and after a
// language moved to another compiler. docs/notes/formula-engines.md has the
// figures the present limits were chosen by.

const [image, ...rest] = process.argv.slice(2)
if (image === undefined || image.startsWith('--')) {
  console.error('usage: node tools/benchmarks/sandbox.ts <image> [--memory 1g] [--cpus 2]')
  process.exit(2)
}
const option = (name: string, otherwise: string): string => {
  const at = rest.indexOf(`--${name}`)
  return (at >= 0 ? rest[at + 1] : undefined) ?? otherwise
}
const memory = option('memory', '1g')
const cpus = option('cpus', '2')

const name = `qualy-benchmark-${process.pid.toString(36)}`
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-benchmark-'))
const probe = path.join(import.meta.dirname, 'support', 'sandbox-probe.mjs')

const docker = (...args: readonly string[]): string => {
  const ran = spawnSync('docker', args, { encoding: 'utf8' })
  if (ran.status !== 0) throw new Error(`docker ${args.join(' ')}:\n${ran.stderr}`)
  return ran.stdout.trim()
}

const counted = (file: string): string => docker('exec', name, 'cat', `/sys/fs/cgroup/${file}`)

/**
 * Megabytes the box cannot do without: what its processes have written, and
 * its files in memory. The kernel also counts the parts of the image it has
 * read, which it gives back whenever somebody needs the room.
 */
const holding = (): number => {
  const stat = counted('memory.stat')
  const bytes = (kind: string) => Number(new RegExp(`^${kind} (\\d+)`, 'm').exec(stat)?.[1])
  return Math.round((bytes('anon') + bytes('shmem')) / 1_048_576)
}

/** has the probe do one thing, and watches what the box takes meanwhile */
const watched = async (step: string): Promise<string> => {
  // where the packages it asks through are
  const inside = 'packages/plugins/assessment/formula/sandbox-probe.mjs'
  // prettier-ignore
  const child = spawn('docker', [
    'run', '--rm', '--network', 'none', '-v', `${name}:/run/qualy-sandbox:ro`,
    '-v', `${work}:/given:ro`, '-v', `${probe}:/app/${inside}:ro`,
    image, 'node', inside, step,
  ], { stdio: ['ignore', 'pipe', 'inherit'] })
  const said = text(child.stdout)
  const ended = once(child, 'exit')
  let most = 0
  while (child.exitCode === null) {
    most = Math.max(most, holding())
    await Promise.race([ended, delay(250)])
  }
  if (child.exitCode !== 0) throw new Error(`the probe failed at "${step}"`)
  const killed = /^oom_kill (\d+)/m.exec(counted('memory.events'))?.[1]
  return `${(await said).trimEnd()}\nholds ${String(holding())} MB after it, ${String(most)} at most; ${counted('pids.peak')} processes and threads at most; ${killed ?? '?'} ended for memory`
}

fs.writeFileSync(
  path.join(work, 'formulas.json'),
  JSON.stringify([...FORMULAS, ...ADMIN_FORMULAS].flatMap(({ versions }) => versions)),
)
docker('volume', 'create', name)
try {
  // prettier-ignore
  docker(
    'run', '-d', '--name', name, '--init', '--network', 'none', '--read-only',
    '--user', '1000:1000', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true',
    '--pids-limit', '256', '--tmpfs', '/tmp:size=128m,noexec,nosuid,nodev',
    '--memory', memory, '--memory-swap', memory, '--cpus', cpus,
    '-e', 'QUALY_SANDBOX_SOCKET=/run/qualy-sandbox/sandbox.sock',
    '-v', `${name}:/run/qualy-sandbox`,
    image, 'node', 'apps/sandbox/src/main.ts',
  )
  const socket = ['exec', name, 'test', '-S', '/run/qualy-sandbox/sandbox.sock']
  while (spawnSync('docker', socket).status !== 0) await delay(50)
  // the language servers are made ready after the socket is there
  await delay(4_000)
  console.log(`${image}, ${memory} and ${cpus} processors`)
  console.log(`at rest it holds ${String(holding())} MB`)
  for (const [step, title] of [
    ['compile', 'compiling, one after another'],
    ['run', 'running, one call at a time'],
    ['page', 'running, 100 calls at the same moment'],
    ['write', 'help for six people writing'],
    ['everything', 'help for six people writing, while others publish and score'],
  ] as const) {
    console.log(`${title}:\n${(await watched(step)).replace(/^/gm, '  ')}`)
  }
} finally {
  spawnSync('docker', ['rm', '-f', name])
  spawnSync('docker', ['volume', 'rm', name])
  fs.rmSync(work, { recursive: true, force: true })
}
