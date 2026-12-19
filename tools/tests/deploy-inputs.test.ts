import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

// The addresses a deployment's parts see each other at, stated in several
// files that have to agree.
//
// An edge proxy on the host connects to the loopback-bound published port,
// and the container sees that connection come from its compose network's
// gateway. If .env.example trusts anything else, the server believes no
// forwarded header and every visitor shares the gateway's address in the
// sign-in rate limits. Nothing fails loudly when these drift apart, so this
// file is where they are compared.

const ROOT = path.resolve(import.meta.dirname, '../..')
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8')

const composeGateway = () => {
  const gateway = /gateway: \$\{QUALY_NETWORK_GATEWAY:-([\d.]+)\}/.exec(read('deploy/compose.yaml'))
  if (gateway === null) throw new Error('deploy/compose.yaml fixes no network gateway')
  return gateway[1]!
}

describe('the deployment topology', () => {
  it('trusts the compose network gateway as the proxy by default', () => {
    const trusted = /^QUALY_TRUSTED_PROXIES=(.*)$/m.exec(read('deploy/.env.example'))?.[1]
    expect(trusted).toBe(composeGateway())
  })

  it('points the reverse proxy examples at the gateway, not loopback', () => {
    const gateway = composeGateway()
    for (const file of ['ops/reverse-proxy/Caddyfile', 'ops/reverse-proxy/nginx.conf']) {
      const text = read(file)
      expect(text, file).toContain(gateway)
      expect(text, file).not.toMatch(/e\.g\. 127\.0\.0\.1/)
    }
  })

  it('is a compose project apart from the development one', () => {
    // docker-compose.yml names no project, so it takes the checkout's
    // directory name, and it has services and volumes of the same names
    const project = /^name: (\S+)$/m.exec(read('deploy/compose.yaml'))?.[1]
    expect(project).toBeDefined()
    expect(project).not.toBe(path.basename(ROOT))
    expect(project).not.toBe('qualy')
  })

  it('publishes the development containers on loopback only', () => {
    const published = [...read('docker-compose.yml').matchAll(/^\s+- '([^']*:\d+)'$/gm)].map(
      (match) => match[1]!,
    )
    expect(published.length).toBeGreaterThan(0)
    expect(published.filter((port) => !port.startsWith('127.0.0.1:'))).toEqual([])
  })
})

describe('the deployment public URL', () => {
  const workflow = parse(read('.github/workflows/deploy.yml')) as {
    jobs: {
      production: {
        environment: { url: string }
        env: Record<string, string>
        steps: { name?: string; run?: string }[]
      }
    }
  }
  const production = workflow.jobs.production
  const validation = production.steps.find(
    (step) => step.name === 'validate the deployment public URL',
  )!.run!
  const validate = (publicUrl: string) =>
    spawnSync('sh', ['-c', validation], {
      env: { ...process.env, PUBLIC_URL: publicUrl },
      encoding: 'utf8',
    })

  it('uses the configured origin for the environment link and validates before remote work', () => {
    expect(production.environment.url).toBe('${{ vars.QUALY_PUBLIC_URL }}')
    expect(production.env.PUBLIC_URL).toBe('${{ vars.QUALY_PUBLIC_URL }}')
    expect(production.steps[0]!.run).toBe(validation)
    for (const origin of ['https://qualy.example.test', 'https://demo.example.test:8443/']) {
      const ran = validate(origin)
      expect(ran.status, ran.stderr).toBe(0)
    }
  })

  it.each([
    '',
    'http://qualy.example.test',
    'https://user:secret@qualy.example.test',
    'https://qualy.example.test/path',
    'https://qualy.example.test/?query=1',
    'https://qualy.example.test/#fragment',
    'https://qualy.example.test/?',
  ])('rejects a missing or non-origin URL: %s', (publicUrl) => {
    const ran = validate(publicUrl)
    expect(ran.status).toBe(1)
    expect(ran.stderr).toContain('repository variable QUALY_PUBLIC_URL')
  })
})

// The repository is public, and so are its Actions logs. What the deploy job
// prints after the switch is the doctor's verdict per fact, never the detail
// beside it: an internal address, a backup path, free disk.
describe('the deploy job after the switch', () => {
  const steps = (
    parse(read('.github/workflows/deploy.yml')) as {
      jobs: { production: { steps: { name?: string; run?: string }[] } }
    }
  ).jobs.production.steps
  const script = (name: string) => steps.find((step) => step.name === name)!.run!

  // a directory holding a stand-in for ssh, and a home for the job's files
  const runner = (ssh: string) => {
    const dir = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR ?? '/tmp'), 'deploy-'))
    fs.mkdirSync(path.join(dir, 'bin'))
    fs.writeFileSync(path.join(dir, 'bin', 'ssh'), `#!/bin/sh\n${ssh}\n`, { mode: 0o755 })
    const summary = path.join(dir, 'summary.md')
    const run = (name: string, env: Record<string, string> = {}) =>
      spawnSync('bash', ['-e', '-c', script(name)], {
        env: {
          PATH: `${path.join(dir, 'bin')}:${process.env.PATH ?? ''}`,
          HOME: dir,
          GITHUB_STEP_SUMMARY: summary,
          ...env,
        },
        encoding: 'utf8',
      })
    return { dir, summary, run }
  }

  const report = [
    'PASS  release            v9.9.9 on blue (.env)',
    'PASS  ready              http://127.0.0.1:3001/health/ready 200',
    'WARN  tls                qualy.example.test certificate has 9 days left',
    'FAIL  backup             last whole backup 20990101T000000Z, 30h ago',
    'PASS  disk               /var/backups/qualy: 12 GB free',
  ].join('\n')

  it('prints each verdict and name, and fails on a failing fact without its detail', () => {
    const { summary, run } = runner(`cat <<'REPORT'\n${report}\nREPORT\nexit 1`)
    const ran = run('doctor')
    expect(ran.status).toBe(1)
    const shown = ran.stdout + ran.stderr + fs.readFileSync(summary, 'utf8')
    for (const line of ['PASS release', 'PASS ready', 'WARN tls', 'FAIL backup', 'PASS disk']) {
      expect(shown).toContain(line)
    }
    expect(ran.stdout).toContain('failing: backup')
    for (const detail of ['127.0.0.1', '3001', '/var/backups', 'GB', '30h', 'v9.9.9', '9 days']) {
      expect(shown).not.toContain(detail)
    }
  })

  it('passes when the doctor does', () => {
    const passing = report.replace('FAIL  backup', 'PASS  backup')
    const ran = runner(`cat <<'REPORT'\n${passing}\nREPORT`).run('doctor')
    expect(ran.status, ran.stdout + ran.stderr).toBe(0)
    expect(ran.stdout).not.toContain('::error::')
  })

  it('reaches the host it deploys to with the host key checked', () => {
    // the stand-in keeps the config the step wrote; the real ssh reads it
    const { dir, run } = runner(`cp "$HOME/.ssh/config" "$HOME/kept-config"`)
    const ran = run('run it on the server', {
      KEY: 'not a key',
      KNOWN_HOSTS: 'deploy.example.test ssh-ed25519 AAAA',
      HOST: 'deploy.example.test',
      PORT: '2222',
      COMMAND: 'doctor',
    })
    expect(ran.status, ran.stderr).toBe(0)
    const resolved = spawnSync('ssh', ['-G', '-F', path.join(dir, 'kept-config'), 'production'], {
      env: { ...process.env, HOME: dir },
      encoding: 'utf8',
    })
    expect(resolved.status, resolved.stderr).toBe(0)
    const options = resolved.stdout.toLowerCase()
    for (const option of [
      'hostname deploy.example.test',
      'port 2222',
      'user qualy-deploy',
      'batchmode yes',
      'identitiesonly yes',
      'stricthostkeychecking true',
      'globalknownhostsfile /dev/null',
    ]) {
      expect(options).toContain(option)
    }
    expect(options).toContain(`identityfile ${path.join(dir, '.ssh/deploy')}`.toLowerCase())
    expect(options).toContain(
      `userknownhostsfile ${path.join(dir, '.ssh/known_hosts')}`.toLowerCase(),
    )
  })
})
