import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

// The deploy scripts' own rules, run as the scripts run them: deploy/lib.sh
// sourced by sh, against a stand-in `docker` and `curl` first on PATH that
// answer from files - which server of which color runs on which release, and
// what each release image's db/migrations holds - and write down what they
// were asked. The release smoke drives the real thing end to end on every CI
// run, but with no edge in front; this pins what it cannot reach: a move of
// a Caddy edge, a step killed between moving the edge and writing .env, an
// edge left on the maintenance page, two steps at once, and a migration's
// rollout line.

const ROOT = path.resolve(import.meta.dirname, '../..')
const LIB = path.join(ROOT, 'deploy/lib.sh')

const FAKE_DOCKER = `#!/bin/sh
# docker, as far as lib.sh asks it
printf '%s\\n' "$*" >> "$FAKE/docker.log"
printf 'release=%s %s\\n' "\${QUALY_RELEASE:-}" "$*" >> "$FAKE/docker-release.log"
if [ "$1" = compose ]; then
  case "$*" in
    *'up -d server-green '*) [ "\${FAKE_FAIL_TARGET_START:-}" != 1 ] || exit 1 ;;
    *'web-release collect '*) [ "\${FAKE_FAIL_COLLECTION:-}" != 1 ] || exit 1 ;;
    *'tools -s prepare /var/lib/qualy/storage'*) [ "\${FAKE_FAIL_KEEP_FILES:-}" != 1 ] || { echo 'kept icon missing' >&2; exit 1; } ;;
    *'stop -t 40 server-blue '*) [ "\${FAKE_FAIL_OLD_STOP:-}" != 1 ] || exit 1 ;;
  esac
  case "$*" in
    *'exec -T postgres sh -s'*)
      cat > "$FAKE/copy-sign-in.sh"
      [ "\${FAKE_FAIL_SIGN_IN_SNAPSHOT:-}" != 1 ] || exit 2
      exit 0
      ;;
    *'-v email_domain='*)
      cat > "$FAKE/baseline-account-query.sql"
      if [ "\${FAKE_FAIL_BASELINE_QUERY:-}" = 1 ]; then echo 'account query failed' >&2; exit 2; fi
      printf '%s\\n' "\${FAKE_BASELINE_ACCOUNT_COUNT:-5}"
      exit 0
      ;;
    *'select a.storage_key from storage_attachments a'*)
      printf '%s' "\${FAKE_KEEP_KEYS:-}"
      exit 0
      ;;
    *'select name from mikro_orm_migrations order by name'*)
      if [ "\${FAKE_FAIL_LEDGER:-}" = 1 ]; then echo 'ledger query failed' >&2; exit 2; fi
      [ ! -f "$FAKE/ledger" ] || cat "$FAKE/ledger"
      exit 0
      ;;
  esac
  service=; saw_ps=
  for arg in "$@"; do
    if [ -n "$saw_ps" ] && [ "$arg" != -q ]; then service=$arg; fi
    [ "$arg" = ps ] && saw_ps=1
  done
  [ -n "$saw_ps" ] && [ -f "$FAKE/running/$service" ] && printf 'id-%s\\n' "$service"
  exit 0
fi
if [ "$1" = inspect ]; then
  id=$(eval "printf '%s' \\"\\\${$#}\\"")
  service=\${id#id-}
  case "$3" in
    *State.Running*) printf 'true\\n' ;;
    *Config.Image*) printf 'qualy-server:%s\\n' "$(cat "$FAKE/running/$service")" ;;
  esac
  exit 0
fi
if [ "$1" = run ]; then
  image=; command=; next_is_command=
  for arg in "$@"; do
    if [ -n "$next_is_command" ]; then command=$arg; next_is_command=; fi
    [ "$arg" = -c ] && next_is_command=1
    case $arg in qualy-server:*) image=\${arg#qualy-server:} ;; esac
  done
  case "$command" in
    *'for name in '*.sql*)
      if [ "\${FAKE_FAIL_ROLLOUT:-}" = "$image" ]; then echo 'rollout image read failed' >&2; exit 125; fi
      ;;
    *)
      if [ "\${FAKE_FAIL_LINEAGE:-}" = "$image" ]; then echo 'lineage image read failed' >&2; exit 125; fi
      ;;
  esac
  cd "$FAKE/images/$image" && sh -c "$command"
  exit $?
fi
exit 0
`

// every server is ready, says which web release it serves, and lists the
// institutions it was given
const FAKE_CURL = `#!/bin/sh
printf '%s\\n' "$*" >> "$FAKE/curl.log"
for url; do :; done
case $url in
  "\${FAKE_UNREACHED:-none}"*) exit 7 ;;
  */__qualy/release) printf '{"releaseId":"r_web"}\\n' ;;
  */api/auth/institutions) printf '%s' "\${FAKE_INSTITUTIONS:-}" ;;
esac
exit 0
`

let fake: string
let envFile: string
let snippet: string

const run = (script: string, extra: Record<string, string> = {}) =>
  spawnSync('sh', ['-c', `here="$1"; . "$2"; ${script}`, 'sh', path.dirname(LIB), LIB], {
    env: {
      ...process.env,
      PATH: `${path.join(fake, 'bin')}:${process.env.PATH ?? ''}`,
      FAKE: fake,
      QUALY_ENV_FILE: envFile,
      QUALY_PROXY_UPSTREAM: snippet,
      ...extra,
    },
    encoding: 'utf8',
  })

const serverRuns = (color: string, release: string) => {
  fs.mkdirSync(path.join(fake, 'running'), { recursive: true })
  fs.writeFileSync(path.join(fake, 'running', `server-${color}`), release)
}
const edgeOn = (port: number) =>
  fs.writeFileSync(snippet, `reverse_proxy 127.0.0.1:${String(port)} {\n\tflush_interval -1\n}\n`)
const envOf = () => fs.readFileSync(envFile, 'utf8')

beforeEach(() => {
  fake = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-deploy-scripts-'))
  fs.mkdirSync(path.join(fake, 'bin'))
  fs.writeFileSync(path.join(fake, 'bin', 'docker'), FAKE_DOCKER, { mode: 0o755 })
  fs.writeFileSync(path.join(fake, 'bin', 'curl'), FAKE_CURL, { mode: 0o755 })
  envFile = path.join(fake, 'deployment.env')
  snippet = path.join(fake, 'upstream.caddy')
  fs.writeFileSync(
    envFile,
    [
      'POSTGRES_PASSWORD=kept as it was',
      'QUALY_PORT_BLUE=3001',
      'QUALY_PORT_GREEN=3002',
      'QUALY_ACTIVE_COLOR=blue',
      'QUALY_RELEASE=r1',
      'QUALY_RELEASE_BLUE=r1',
      'QUALY_RELEASE_GREEN=r2',
      '',
    ].join('\n'),
    { mode: 0o600 },
  )
})

afterEach(() => {
  fs.rmSync(fake, { recursive: true, force: true })
})

describe('the demonstration baseline account domain', () => {
  const restore = (
    domain: string | undefined,
    extra: Record<string, string> = {},
    options: readonly string[] = [],
  ) => {
    const baseline = path.join(fake, 'baseline')
    fs.mkdirSync(baseline)
    fs.writeFileSync(path.join(baseline, 'qualy-demo.dump'), '')
    fs.writeFileSync(path.join(baseline, 'storage.tar.gz'), '')
    if (domain !== undefined) {
      fs.appendFileSync(envFile, `QUALY_DEMO_EMAIL_DOMAIN=${domain}\n`)
    }
    if (!/^QUALY_DEMO_TENANT=/m.test(envOf()))
      fs.appendFileSync(envFile, 'QUALY_DEMO_TENANT=demo-campus\n')
    for (const account of ['ADMIN', 'STUDENT', 'CLASS_LEAD', 'COUNSELLOR', 'LEAD']) {
      fs.appendFileSync(envFile, `QUALY_BASELINE_PASSWORD_${account}=fixture-password-only\n`)
    }
    return spawnSync('sh', [path.join(ROOT, 'deploy/demo/restore.sh'), ...options, baseline], {
      env: {
        ...process.env,
        PATH: `${path.join(fake, 'bin')}:${process.env.PATH ?? ''}`,
        FAKE: fake,
        QUALY_ENV_FILE: envFile,
        QUALY_PROXY: 'none',
        ...extra,
      },
      encoding: 'utf8',
    })
  }

  it('uses the configured account domain independently of the website and sender', () => {
    fs.appendFileSync(
      envFile,
      'QUALY_PUBLIC_URL=https://site.example.test\nQUALY_MAIL_FROM=Qualy <mail@sender.example.test>\n',
    )
    const ran = restore('  MAIL.Example.Test  ')
    expect(ran.status, ran.stderr).toBe(0)
    const asked = fs.readFileSync(path.join(fake, 'docker.log'), 'utf8')
    for (const [local, variable] of [
      ['admin', 'ADMIN'],
      ['student', 'STUDENT'],
      ['class-lead', 'CLASS_LEAD'],
      ['counsellor', 'COUNSELLOR'],
      ['lead', 'LEAD'],
    ]) {
      expect(asked).toContain(
        `auth set-password --tenant demo-campus --email ${local}@mail.example.test --from-env QUALY_BASELINE_PASSWORD_${variable}`,
      )
    }
    expect(asked).not.toContain('fixture-password-only')
    expect(asked.indexOf('-v email_domain=')).toBeLessThan(asked.indexOf('stop -t 40'))
  })

  it.each([
    '"mail.example.test"',
    "'mail.example.test'",
    'mail.example.test # deployment mailbox domain',
    '"  MAIL.Example.Test  " # deployment mailbox domain',
    "'  MAIL.Example.Test  ' # deployment mailbox domain",
  ])('reads the same dotenv scalar as the demo tools: %s', (domain) => {
    const ran = restore(domain)
    expect(ran.status, ran.stderr).toBe(0)
    expect(fs.readFileSync(path.join(fake, 'docker.log'), 'utf8')).toContain(
      'auth set-password --tenant demo-campus --email admin@mail.example.test --from-env QUALY_BASELINE_PASSWORD_ADMIN',
    )
  })

  it.each(['"other-campus" # its slug', "'other-campus'", 'other-campus # its slug'])(
    "checks the decoded slug of the baseline's institution without treating it as shell syntax: %s",
    (tenant) => {
      fs.appendFileSync(envFile, `QUALY_DEMO_TENANT=${tenant}\n`)
      const ran = restore('mail.example.test')
      expect(ran.status, ran.stderr).toBe(0)
      const asked = fs.readFileSync(path.join(fake, 'docker.log'), 'utf8')
      expect(asked).toContain('sh mail.example.test other-campus')
      expect(asked).toContain('auth set-password --tenant other-campus ')
    },
  )

  // whose baseline it is has to be said: there is no institution to fall back on
  it.each(['', '""', "''", ' # which one', '"" # which one', '" "', 'Demo', 'demo--campus', 'a b'])(
    'refuses a baseline of nobody in particular before contacting the deployment: %s',
    (tenant) => {
      fs.appendFileSync(envFile, `QUALY_DEMO_TENANT=${tenant}\n`)
      const ran = restore('mail.example.test')
      expect(ran.status).toBe(1)
      expect(ran.stderr).toContain('QUALY_DEMO_TENANT')
      expect(fs.existsSync(path.join(fake, 'docker.log'))).toBe(false)
    },
  )

  it.each([
    undefined,
    '',
    'localhost',
    '127.0.0.1',
    'https://demo.example.test',
    'demo.example.test:443',
    'user@demo.example.test',
    '-demo.example.test',
    'demo-.example.test',
    'demo..example.test',
    '"mail.example.test',
    "'mail.example.test' trailing-data",
    '"mail.example.test\nother.example.test"',
    '"mail.example.test\n"',
    `${'a'.repeat(64)}.example.test`,
    `${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(48)}`,
  ])('rejects an invalid or missing domain before contacting the deployment: %s', (domain) => {
    const ran = restore(domain)
    expect(ran.status).toBe(1)
    expect(ran.stderr).toContain('QUALY_DEMO_EMAIL_DOMAIN')
    expect(fs.existsSync(path.join(fake, 'docker.log'))).toBe(false)
  })

  it('keeps the serving color up when the restored accounts do not match', () => {
    const ran = restore('other.example.test', { FAKE_BASELINE_ACCOUNT_COUNT: '0' })
    expect(ran.status).toBe(1)
    expect(ran.stderr).toContain('baseline accounts do not match')
    const asked = fs.readFileSync(path.join(fake, 'docker.log'), 'utf8')
    expect(asked).toContain('pg_restore')
    expect(asked).not.toContain('stop -t')
    expect(asked).not.toContain('auth set-password')
  })

  it('migrates the scratch copy before stopping and captures sign-in before the swap', () => {
    const ran = restore('mail.example.test', {}, ['--keep-sign-in'])
    expect(ran.status, ran.stderr).toBe(0)
    const asked = fs.readFileSync(path.join(fake, 'docker.log'), 'utf8')
    let previous = -1
    for (const step of [
      'pg_restore',
      'run --rm --no-deps -T --entrypoint sh migrate -c',
      'stop -t 40',
      'exec -T postgres sh -s',
      'select a.storage_key from storage_attachments a',
      'tools -s prepare /var/lib/qualy/storage',
      '-d postgres -v ON_ERROR_STOP=1',
      'tools -s swap /var/lib/qualy/storage',
    ]) {
      const at = asked.indexOf(step, previous + 1)
      expect(at, step).toBeGreaterThan(previous)
      previous = at
    }
  })

  it('restarts the original color if the sign-in snapshot fails', () => {
    serverRuns('blue', 'r1')
    const ran = restore('mail.example.test', { FAKE_FAIL_SIGN_IN_SNAPSHOT: '1' }, [
      '--keep-sign-in',
    ])
    expect(ran.status).not.toBe(0)
    expect(ran.stderr).toContain('the original database is serving again')
    const asked = fs.readFileSync(path.join(fake, 'docker.log'), 'utf8')
    expect(asked.indexOf('up -d server-blue')).toBeGreaterThan(asked.indexOf('stop -t 40'))
    expect(asked).not.toContain('tools -s swap')
  })

  it('uses the reconciled serving release for both scratch and live migrations', () => {
    edgeOn(3002)
    serverRuns('green', 'r2')
    const ran = restore(
      'mail.example.test',
      { QUALY_PROXY: 'caddy', QUALY_PROXY_UPSTREAM: snippet },
      ['--keep-sign-in'],
    )
    expect(ran.status, ran.stderr).toBe(0)
    expect(ran.stdout).toContain('RECONCILED: the edge serves green running r2')
    const calls = fs.readFileSync(path.join(fake, 'docker-release.log'), 'utf8')
    const migrations = calls.split('\n').filter((line) => line.includes(' migrate'))
    expect(migrations.length).toBeGreaterThanOrEqual(2)
    for (const call of migrations) expect(call).toMatch(/^release=r2 /)
  })

  it('carries an image kept on the local backend into the restored volume', () => {
    const key =
      'attachments/0190a7a0-0000-7000-8000-000000000001/0190a7a0-0000-7000-8000-000000000002'
    const ran = restore('mail.example.test', { FAKE_KEEP_KEYS: key }, ['--keep-sign-in'])
    expect(ran.status, ran.stderr).toBe(0)
    expect(fs.readFileSync(path.join(fake, 'docker.log'), 'utf8')).toContain(
      `QUALY_KEEP_KEYS=${key}`,
    )
  })

  it('restarts the original color if a kept local icon cannot be saved', () => {
    serverRuns('blue', 'r1')
    const key =
      'attachments/0190a7a0-0000-7000-8000-000000000001/0190a7a0-0000-7000-8000-000000000002'
    const ran = restore('mail.example.test', { FAKE_KEEP_KEYS: key, FAKE_FAIL_KEEP_FILES: '1' }, [
      '--keep-sign-in',
    ])
    expect(ran.status).not.toBe(0)
    expect(ran.stderr).toContain('kept icon missing')
    const asked = fs.readFileSync(path.join(fake, 'docker.log'), 'utf8')
    expect(asked).toContain('tools -s prepare /var/lib/qualy/storage')
    expect(asked).toContain('up -d server-blue')
    expect(asked).not.toContain('tools -s swap')
  })

  it('restarts the original color if a kept image has an unexpected key', () => {
    serverRuns('blue', 'r1')
    const ran = restore('mail.example.test', { FAKE_KEEP_KEYS: '../../etc/passwd' }, [
      '--keep-sign-in',
    ])
    expect(ran.status).toBe(1)
    expect(ran.stderr).toContain('unexpected key')
    expect(ran.stderr).toContain('the original database is serving again')
  })

  it('without --keep-sign-in, carries nothing over and leaves the scratch copy unmigrated', () => {
    const ran = restore('mail.example.test')
    expect(ran.status, ran.stderr).toBe(0)
    const asked = fs.readFileSync(path.join(fake, 'docker.log'), 'utf8')
    expect(asked).not.toContain('qualy_keep_')
    expect(asked).not.toContain('--entrypoint sh migrate')
    expect(asked).toContain('QUALY_KEEP_KEYS= ')
  })

  it('refuses an option it does not know before contacting the deployment', () => {
    const ran = restore('mail.example.test', {}, ['--keep-everything'])
    expect(ran.status).toBe(1)
    expect(ran.stderr).toContain('unknown option --keep-everything')
    expect(fs.existsSync(path.join(fake, 'docker.log'))).toBe(false)
  })

  it('keeps the serving color up when the account check cannot run', () => {
    const ran = restore('mail.example.test', { FAKE_FAIL_BASELINE_QUERY: '1' })
    expect(ran.status).toBe(1)
    expect(ran.stderr).toContain('could not verify the baseline')
    expect(fs.readFileSync(path.join(fake, 'docker.log'), 'utf8')).not.toContain('stop -t')
  })
})

describe("the deploy scripts' record of what serves", () => {
  it('writes several keys in one replacement, keeping the rest and the mode', () => {
    fs.appendFileSync(envFile, 'QUALY_LAST=no newline after me')
    const ran = run('env_set QUALY_ACTIVE_COLOR green QUALY_RELEASE r2 QUALY_NEW value')
    expect(ran.status, ran.stderr).toBe(0)
    const written = envOf()
    expect(written).toContain('POSTGRES_PASSWORD=kept as it was\n')
    expect(written).toMatch(/^QUALY_ACTIVE_COLOR=green$/m)
    expect(written).toMatch(/^QUALY_RELEASE=r2$/m)
    expect(written).toMatch(/^QUALY_LAST=no newline after me$/m)
    expect(written).toMatch(/^QUALY_NEW=value$/m)
    expect(fs.statSync(envFile).mode & 0o777).toBe(0o600)
    // nothing left beside it
    expect(fs.readdirSync(fake).filter((name) => name.startsWith('.'))).toEqual([])
  })

  it('reads where the edge sends traffic from the snippet, not from .env', () => {
    expect(run('serving_color').stdout).toBe('none')
    edgeOn(3002)
    expect(run('serving_color').stdout).toBe('green')
    fs.writeFileSync(snippet, 'error "maintenance" 503\n')
    expect(run('serving_color').stdout).toBe('maintenance')
    edgeOn(4000)
    expect(run('serving_color').stdout).toBe('unclear')
  })

  // the window a cancelled job leaves: the edge moved, .env did not
  it('brings the record back to the color the edge serves, and says so', () => {
    edgeOn(3002)
    serverRuns('green', 'r2')
    const ran = run('reconcile')
    expect(ran.status, ran.stderr).toBe(0)
    expect(ran.stdout).toContain('RECONCILED: the edge serves green running r2')
    expect(envOf()).toMatch(/^QUALY_ACTIVE_COLOR=green$/m)
    expect(envOf()).toMatch(/^QUALY_RELEASE=r2$/m)
    // and says nothing when the two already agree
    expect(run('reconcile').stdout).toBe('')
  })

  it('refuses when the fact cannot settle it', () => {
    // the edge on a color whose server is not running
    edgeOn(3002)
    expect(run('reconcile').stderr).toContain('its server is not running')
    // a maintenance page an upgrade left up, while a color is on record
    fs.writeFileSync(snippet, 'error "maintenance" 503\n')
    expect(run('reconcile').stderr).toContain('while')
    expect(run('reconcile').status).toBe(1)
    // with no edge, both servers running
    serverRuns('blue', 'r1')
    serverRuns('green', 'r2')
    expect(run('reconcile', { QUALY_PROXY: 'none' }).stderr).toContain(
      'cannot tell which color serves',
    )
    expect(envOf()).toMatch(/^QUALY_ACTIVE_COLOR=blue$/m)
  })

  // a restore runs on a deployment that is down, or again after one that
  // stopped halfway
  it('lets a restore through when the stopped color is the one on record', () => {
    // no edge, nothing running: only the record speaks
    expect(run('reconcile --stopped-ok', { QUALY_PROXY: 'none' }).status).toBe(0)
    expect(run('reconcile', { QUALY_PROXY: 'none' }).status).toBe(1)
    // the edge on the recorded color, stopped
    edgeOn(3001)
    expect(run('reconcile --stopped-ok').status).toBe(0)
    expect(run('reconcile').status).toBe(1)
    // the edge on the other one, stopped: which release it ran is not known
    edgeOn(3002)
    expect(run('reconcile --stopped-ok').stderr).toContain('its server is not running')
    expect(envOf()).toMatch(/^QUALY_ACTIVE_COLOR=blue$/m)
  })

  it('lets a first deployment through: nothing serves and nothing is on record', () => {
    fs.writeFileSync(envFile, 'QUALY_PORT_BLUE=3001\n', { mode: 0o600 })
    fs.writeFileSync(snippet, 'error "maintenance" 503\n')
    expect(run('reconcile').status).toBe(0)
  })
})

describe('moving the edge from one color to the other', () => {
  const caddy = {
    QUALY_PROXY_VALIDATE: 'true',
    QUALY_PROXY_RELOAD: 'true',
    QUALY_DRAIN_SECONDS: '0',
    QUALY_READY_TIMEOUT: '5',
  }
  const asked = () => fs.readFileSync(path.join(fake, 'docker.log'), 'utf8')

  it('starts the idle color, points the edge at it, records it and stops the other', () => {
    edgeOn(3001)
    const ran = run('take_over green r3 blue', caddy)
    expect(ran.status, ran.stderr).toBe(0)
    expect(fs.readFileSync(snippet, 'utf8')).toMatch(/^reverse_proxy 127\.0\.0\.1:3002 \{$/m)
    expect(envOf()).toMatch(/^QUALY_ACTIVE_COLOR=green$/m)
    expect(envOf()).toMatch(/^QUALY_RELEASE=r3$/m)
    expect(envOf()).toMatch(/^QUALY_RELEASE_GREEN=r3$/m)
    expect(envOf()).toMatch(/^QUALY_RELEASE_BLUE=r1$/m)
    expect(asked()).toContain('up -d server-green sandbox-green')
    expect(asked()).toContain('stop -t 40 server-blue sandbox-blue')
  })

  it('leaves the edge, the record and the serving color as they were when the edge will not move', () => {
    edgeOn(3001)
    const ran = run('take_over green r3 blue', { ...caddy, QUALY_PROXY_VALIDATE: 'false' })
    expect(ran.status).toBe(1)
    expect(fs.readFileSync(snippet, 'utf8')).toMatch(/^reverse_proxy 127\.0\.0\.1:3001 \{$/m)
    expect(envOf()).toMatch(/^QUALY_ACTIVE_COLOR=blue$/m)
    // the idle color names what it ran before, for a later rollback
    expect(envOf()).toMatch(/^QUALY_RELEASE_GREEN=r2$/m)
    expect(asked()).toContain('stop -t 10 server-green sandbox-green')
    expect(asked()).not.toContain('server-blue sandbox-blue')
  })

  // a color asked by this host's own address is nobody's: it is warmed up as
  // its visitors come, at the deployment's name and at an institution's
  it('warms the new color up by name, where somebody chooses and where somebody signs in', () => {
    edgeOn(3001)
    fs.appendFileSync(envFile, 'QUALY_PUBLIC_URL=https://qualy.example.test\n')
    const listed = [
      { name: 'Law, and Economics', address: 'https://law.qualy.example.test' },
      { name: 'Arts', address: 'https://arts.qualy.example.test' },
    ]
    const ran = run('take_over green r3 blue', {
      ...caddy,
      FAKE_INSTITUTIONS: JSON.stringify({ institutions: listed }),
    })
    expect(ran.status, ran.stderr).toBe(0)
    const visits = fs
      .readFileSync(path.join(fake, 'curl.log'), 'utf8')
      .split('\n')
      .filter((line) => / -H Host: /.test(line))
      .map((line) => line.replace(/^.* -H Host: /, ''))
    expect(visits).toEqual([
      'qualy.example.test http://127.0.0.1:3002/api/auth/institutions',
      'qualy.example.test http://127.0.0.1:3002/login',
      'qualy.example.test http://127.0.0.1:3002/api/app/manifest',
      'law.qualy.example.test http://127.0.0.1:3002/login',
      'law.qualy.example.test http://127.0.0.1:3002/api/app/manifest',
    ])
  })

  // sh has one namespace: a helper that assigned `release` or `target` once
  // upgraded a deployment to the release already serving, and wrote a file
  // path where a color belonged
  it("keeps the calling script's names as they were", () => {
    edgeOn(3001)
    serverRuns('blue', 'r0')
    const ran = run(
      'release=r9 target=green previous=blue; reconcile; env_set QUALY_X y; proxy_point http://127.0.0.1:3002; wait_ready http://x 1; printf "%s %s %s" "$release" "$target" "$previous"',
      caddy,
    )
    expect(ran.status, ran.stderr).toBe(0)
    expect(ran.stdout).toMatch(/r9 green blue$/)
  })
})

describe("the product's own commands on a deployment", () => {
  const qualy = (args: readonly string[], extra: Record<string, string> = {}) =>
    run(`sh "$QUALY" ${args.join(' ')}`, { QUALY: path.join(ROOT, 'deploy/qualy.sh'), ...extra })

  it('runs them as the release that serves, and says who is at the host', () => {
    const ran = qualy(['tenant', 'set', 'law', '--name', "'Law, and Economics'"], {
      SUDO_USER: 'dean',
    })
    expect(ran.status, ran.stderr).toBe(0)
    const [asked, ...more] = fs
      .readFileSync(path.join(fake, 'docker.log'), 'utf8')
      .trimEnd()
      .split('\n')
    expect(more).toEqual([])
    expect(asked).toMatch(
      / run --rm --no-deps -T -e QUALY_OPERATOR=dean@\S+ tools node apps\/cli\/src\/main\.ts tenant set law --name Law, and Economics$/,
    )
  })

  // a name of its own beneath the deployment's takes the name service, the
  // edge and the certificate, and nothing else says which of them is missing
  it('has the doctor ask for each listed institution where its people will', () => {
    serverRuns('blue', 'r1')
    fs.appendFileSync(envFile, 'QUALY_PUBLIC_URL=https://qualy.example.test\n')
    // the certificate is read over the network, which a test does not have
    fs.writeFileSync(path.join(fake, 'bin', 'openssl'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
    const institutionsSaid = (extra: Record<string, string>) =>
      run('sh "$DOCTOR"', { DOCTOR: path.join(ROOT, 'deploy/doctor.sh'), ...extra })
        .stdout.split('\n')
        .find((line) => / institutions /.test(line))
    const listed = JSON.stringify({
      institutions: ['law', 'arts'].map((slug) => ({
        name: slug,
        address: `https://${slug}.qualy.example.test`,
      })),
    })
    expect(institutionsSaid({ FAKE_INSTITUTIONS: listed })).toMatch(/^PASS .* 2 listed/)
    expect(
      institutionsSaid({
        FAKE_INSTITUTIONS: listed,
        FAKE_UNREACHED: 'https://arts.qualy.example.test',
      }),
    ).toMatch(/^FAIL .*not reached over https: https:\/\/arts\.qualy\.example\.test$/)
    expect(institutionsSaid({})).toMatch(/^WARN .*none is open and listed/)
  })

  it('says how it is used when nothing is asked of it', () => {
    const ran = qualy([])
    expect(ran.status).toBe(1)
    expect(ran.stderr).toContain('usage: deploy/qualy.sh')
    expect(fs.existsSync(path.join(fake, 'docker.log'))).toBe(false)
  })
})

describe('migration safety when a prerequisite cannot be read', () => {
  const options = { QUALY_PROXY: 'none', QUALY_DRAIN_SECONDS: '0' }
  const image = (release: string, names: readonly string[]) => {
    const migrations = path.join(fake, 'images', release, 'db', 'migrations')
    fs.mkdirSync(migrations, { recursive: true })
    for (const name of names) {
      fs.writeFileSync(path.join(migrations, name), '-- rollout: maintenance\nselect 1;\n')
    }
  }

  beforeEach(() => {
    serverRuns('blue', 'r1')
    fs.writeFileSync(path.join(fake, 'ledger'), '1_base.sql\n2_new.sql\n')
    image('r1', ['1_base.sql', '2_new.sql'])
    image('r2', ['1_base.sql'])
    image('r3', ['1_base.sql', '2_new.sql', '3_next.sql'])
  })

  it.each([
    ['ledger', { FAKE_FAIL_LEDGER: '1' }],
    ['target lineage', { FAKE_FAIL_LINEAGE: 'r2' }],
    ['serving lineage', { FAKE_FAIL_LINEAGE: 'r1' }],
    ['serving rollout rules', { FAKE_FAIL_ROLLOUT: 'r1' }],
  ])('refuses rollback before deploying when it cannot read the %s', (_name, failure) => {
    const before = envOf()
    const ran = run('sh "$ROLLBACK"', {
      ...options,
      ...failure,
      ROLLBACK: path.join(ROOT, 'deploy/rollback.sh'),
    })
    expect(ran.status, ran.stdout).toBe(1)
    expect(ran.stderr).toContain('rollback refused')
    expect(envOf()).toBe(before)
    const asked = fs.readFileSync(path.join(fake, 'docker.log'), 'utf8')
    expect(asked).not.toContain('run --rm migrate')
    expect(asked).not.toContain('up -d server-')
    expect(asked).not.toContain('stop -t')
  })

  it.each([
    ['ledger', { FAKE_FAIL_LEDGER: '1' }],
    ['target rollout rules', { FAKE_FAIL_ROLLOUT: 'r3' }],
  ])('refuses upgrade before deploying when it cannot read the %s', (_name, failure) => {
    const before = envOf()
    const ran = run('sh "$UPGRADE" r3', {
      ...options,
      ...failure,
      UPGRADE: path.join(ROOT, 'deploy/upgrade.sh'),
    })
    expect(ran.status, ran.stdout).toBe(1)
    expect(ran.stderr).toContain('upgrade refused')
    expect(envOf()).toBe(before)
    const asked = fs.readFileSync(path.join(fake, 'docker.log'), 'utf8')
    expect(asked).not.toContain('run --rm migrate')
    expect(asked).not.toContain('up -d server-')
    expect(asked).not.toContain('stop -t')
  })

  it('still rolls back when every newer migration is known to expand', () => {
    fs.writeFileSync(
      path.join(fake, 'images/r1/db/migrations/2_new.sql'),
      '-- rollout: expand\nselect 1;\n',
    )
    const ran = run('sh "$ROLLBACK"', {
      ...options,
      ROLLBACK: path.join(ROOT, 'deploy/rollback.sh'),
    })
    expect(ran.status, ran.stderr).toBe(0)
    expect(envOf()).toMatch(/^QUALY_ACTIVE_COLOR=green$/m)
    expect(envOf()).toMatch(/^QUALY_RELEASE=r2$/m)
    const asked = fs.readFileSync(path.join(fake, 'docker.log'), 'utf8')
    expect(asked).toContain('run --rm -e QUALY_WEB_RELEASE_RETAIN_COUNT=999999999 migrate')
    expect(asked.indexOf('stop -t 40 server-blue')).toBeLessThan(
      asked.indexOf('web-release collect r_web'),
    )
  })

  it('still upgrades when the unread migrations all expand', () => {
    fs.writeFileSync(
      path.join(fake, 'images/r3/db/migrations/3_next.sql'),
      '-- rollout: expand\nselect 1;\n',
    )
    const ran = run('sh "$UPGRADE" r3', {
      ...options,
      UPGRADE: path.join(ROOT, 'deploy/upgrade.sh'),
    })
    expect(ran.status, ran.stderr).toBe(0)
    expect(envOf()).toMatch(/^QUALY_ACTIVE_COLOR=green$/m)
    expect(envOf()).toMatch(/^QUALY_RELEASE=r3$/m)
    const asked = fs.readFileSync(path.join(fake, 'docker.log'), 'utf8')
    expect(asked).toContain('run --rm -e QUALY_WEB_RELEASE_RETAIN_COUNT=999999999 migrate')
    expect(asked.indexOf('stop -t 40 server-blue')).toBeLessThan(
      asked.indexOf('web-release collect r_web'),
    )
  })

  it('retains all releases through a failed switch and restoration without running collection', () => {
    fs.writeFileSync(
      path.join(fake, 'images/r3/db/migrations/3_next.sql'),
      '-- rollout: expand\nselect 1;\n',
    )
    fs.appendFileSync(
      envFile,
      'QUALY_WEB_RELEASE_RETAIN_COUNT=0\nQUALY_WEB_RELEASE_RETAIN_HOURS=0\n',
    )
    const ran = run('sh "$UPGRADE" r3', {
      ...options,
      FAKE_FAIL_TARGET_START: '1',
      UPGRADE: path.join(ROOT, 'deploy/upgrade.sh'),
    })
    expect(ran.status).toBe(1)
    const asked = fs.readFileSync(path.join(fake, 'docker.log'), 'utf8')
    expect(
      asked.match(/run --rm -e QUALY_WEB_RELEASE_RETAIN_COUNT=999999999 migrate/g),
    ).toHaveLength(2)
    expect(asked).not.toContain('web-release collect')
    expect(envOf()).toMatch(/^QUALY_WEB_RELEASE_RETAIN_COUNT=0$/m)
    expect(envOf()).toMatch(/^QUALY_ACTIVE_COLOR=blue$/m)
  })

  it('keeps the successful switch when the independent collection fails', () => {
    fs.writeFileSync(
      path.join(fake, 'images/r3/db/migrations/3_next.sql'),
      '-- rollout: expand\nselect 1;\n',
    )
    const ran = run('sh "$UPGRADE" r3', {
      ...options,
      FAKE_FAIL_COLLECTION: '1',
      UPGRADE: path.join(ROOT, 'deploy/upgrade.sh'),
    })
    expect(ran.status, ran.stderr).toBe(0)
    expect(ran.stderr).toContain('collection deferred')
    expect(envOf()).toMatch(/^QUALY_ACTIVE_COLOR=green$/m)
    expect(envOf()).toMatch(/^QUALY_RELEASE=r3$/m)
  })

  it('defers collection when the previous color cannot be stopped', () => {
    fs.writeFileSync(
      path.join(fake, 'images/r3/db/migrations/3_next.sql'),
      '-- rollout: expand\nselect 1;\n',
    )
    const ran = run('sh "$UPGRADE" r3', {
      ...options,
      FAKE_FAIL_OLD_STOP: '1',
      UPGRADE: path.join(ROOT, 'deploy/upgrade.sh'),
    })
    expect(ran.status, ran.stderr).toBe(0)
    expect(ran.stderr).toContain('web release collection deferred')
    expect(fs.readFileSync(path.join(fake, 'docker.log'), 'utf8')).not.toContain(
      'web-release collect',
    )
    expect(envOf()).toMatch(/^QUALY_ACTIVE_COLOR=green$/m)
  })

  it('does not require a migration ledger before the first deployment', () => {
    fs.rmSync(path.join(fake, 'running/server-blue'))
    fs.writeFileSync(envFile, 'QUALY_PORT_BLUE=3001\nQUALY_PORT_GREEN=3002\n')
    const ran = run('sh "$UPGRADE" r3', {
      ...options,
      FAKE_FAIL_LEDGER: '1',
      UPGRADE: path.join(ROOT, 'deploy/upgrade.sh'),
    })
    expect(ran.status, ran.stderr).toBe(0)
    expect(envOf()).toMatch(/^QUALY_ACTIVE_COLOR=blue$/m)
    const asked = fs.readFileSync(path.join(fake, 'docker.log'), 'utf8')
    expect(asked).not.toContain('select name from mikro_orm_migrations')
  })
})

describe('one deployment step at a time', () => {
  it('waits for an interruptible step and preserves all of its output', () => {
    const ran = run("run_interruptible sh -c 'sleep 0.1; printf complete'")
    expect(ran.status, ran.stderr).toBe(0)
    expect(ran.stdout).toBe('complete')
  })

  it('refuses a second step while the first holds the lock', async () => {
    const holder = spawn(
      'sh',
      ['-c', 'here="$1"; . "$2"; take_lock; echo held; sleep 3', 'sh', path.dirname(LIB), LIB],
      { env: { ...process.env, QUALY_ENV_FILE: envFile } },
    )
    await new Promise<void>((resolve) => holder.stdout.once('data', () => resolve()))
    const second = run('take_lock')
    holder.kill()
    await new Promise((resolve) => holder.once('exit', resolve))
    expect(second.status).toBe(1)
    expect(second.stderr).toContain('another deployment step holds')
  })

  it('stops a backup after TERM instead of continuing outside its released lock', async () => {
    const script = path.join(fake, 'interruptible-step.sh')
    // Paths are arguments, even when their spelling has shell meaning.
    const fixtureDeploy = path.join(fake, 'deploy $(touch injected) "quoted"; test')
    fs.mkdirSync(fixtureDeploy)
    const fixtureLib = path.join(fixtureDeploy, 'lib.sh')
    fs.copyFileSync(LIB, fixtureLib)
    fs.writeFileSync(
      script,
      `here="$1"; . "$2"
cleanup() { echo cleanup; }
trap cleanup EXIT
trap 'interrupt_step INT 130' INT
trap 'interrupt_step TERM 143' TERM
run_interruptible sh -c 'sleep 0.1; echo ready; sleep 10'
echo continued
`,
    )
    const started = Date.now()
    const child = spawn('sh', [script, fixtureDeploy, fixtureLib], {
      cwd: fake,
      env: { ...process.env, QUALY_ENV_FILE: envFile },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      output += chunk
    })
    await new Promise<void>((resolve) => child.stdout.once('data', () => resolve()))
    child.kill('SIGTERM')
    const code = await new Promise<number | null>((resolve) =>
      child.once('exit', (exitCode) => resolve(exitCode)),
    )
    expect(code).toBe(143)
    expect(Date.now() - started).toBeLessThan(2_000)
    expect(output).toContain('cleanup')
    expect(output).not.toContain('continued')
    expect(fs.existsSync(path.join(fake, 'injected'))).toBe(false)
  })
})

describe('an append-only offsite backup command', () => {
  it('refuses the documented COS client when overwrite protection is absent', () => {
    const unsafe = run(
      'assert_immutable_offsite \'coscli -c /etc/qualy/coscli.yaml cp -r "$1" cos://backup/qualy/\'',
    )
    expect(unsafe.status).toBe(1)
    expect(unsafe.stderr).toContain('without --forbid-overwrite')

    const safe = run(
      'assert_immutable_offsite \'coscli -c /etc/qualy/coscli.yaml cp -r --forbid-overwrite=true "$1" cos://backup/qualy/\'',
    )
    expect(safe.status, safe.stderr).toBe(0)

    const productionCompatible = run(
      'assert_immutable_offsite \'coscli -c /etc/qualy/coscli.yaml cp -r --forbid-overwrite true "$1" cos://backup/qualy/\'; printf "%s" "$immutable_offsite_command"',
    )
    expect(productionCompatible.status, productionCompatible.stderr).toBe(0)
    expect(productionCompatible.stdout).toBe(
      'coscli -c=/etc/qualy/coscli.yaml cp -r --forbid-overwrite=true "$1" cos://backup/qualy/',
    )

    for (const configFlag of [
      '--config-path /etc/qualy/coscli.yaml',
      '--config-path=/etc/qualy/coscli.yaml',
      '-c=/etc/qualy/coscli.yaml',
    ]) {
      const compatible = run(
        'assert_immutable_offsite "$OFFSITE"; printf "%s" "$immutable_offsite_command"',
        {
          OFFSITE: `coscli ${configFlag} cp -r --forbid-overwrite true "$1" cos://backup/qualy/`,
        },
      )
      expect(compatible.status, compatible.stderr).toBe(0)
      expect(compatible.stdout).toBe(
        `coscli ${configFlag.startsWith('-c') ? '-c' : '--config-path'}=/etc/qualy/coscli.yaml cp -r --forbid-overwrite=true "$1" cos://backup/qualy/`,
      )
    }

    const inlineCredentials = run(
      'assert_immutable_offsite "$OFFSITE"; printf "%s" "$immutable_offsite_command"',
      {
        OFFSITE:
          'coscli --init-skip true -i secret-id -k secret-key -e cos.ap-shanghai.myqcloud.com cp -r --forbid-overwrite true "$1" cos://backup/qualy/',
      },
    )
    expect(inlineCredentials.status, inlineCredentials.stderr).toBe(0)
    expect(inlineCredentials.stdout).toBe(
      'coscli --init-skip=true -i=secret-id -k=secret-key -e=cos.ap-shanghai.myqcloud.com cp -r --forbid-overwrite=true "$1" cos://backup/qualy/',
    )

    const credential = run('assert_immutable_offsite "$OFFSITE"', {
      OFFSITE:
        'coscli --unknown=supersecret cp -r --forbid-overwrite=true "$1" cos://backup/qualy/',
    })
    expect(credential.status).toBe(1)
    expect(credential.stderr).toContain('must use coscli cp after supported global options')
    expect(credential.stderr).not.toContain('supersecret')

    const misplacedCredential = run('assert_immutable_offsite "$OFFSITE"', {
      OFFSITE:
        'coscli cp --secret-key=supersecret -r --forbid-overwrite=true "$1" cos://backup/qualy/',
    })
    expect(misplacedCredential.status).toBe(1)
    expect(misplacedCredential.stderr).toContain('uses an unsupported coscli cp option')
    expect(misplacedCredential.stderr).not.toContain('supersecret')

    for (const disguised of [
      'coscli -c /etc/qualy/coscli.yaml cp -r "$1" cos://backup/qualy/ # --forbid-overwrite true',
      'coscli -c /etc/qualy/coscli.yaml cp -r "$1" cos://backup/qualy/ --meta "--forbid-overwrite true"',
      'coscli -c /etc/qualy/coscli.yaml cp -r "$1" cos://backup/qualy/\nprintf -- "--forbid-overwrite true"',
    ]) {
      const ran = run('assert_immutable_offsite "$OFFSITE"', { OFFSITE: disguised })
      expect(ran.status).toBe(1)
      expect(ran.stderr).toContain('unsupported shell syntax')
    }

    for (const invalidBoolean of [
      'coscli cp -r --forbid-overwrite false "$1" cos://backup/qualy/',
      'coscli cp -r --forbid-overwrite=true "$1" cos://backup/qualy/ --forbid-overwrite=false',
      'coscli cp -r --forbid-overwrite true "$1" cos://backup/qualy/ --forbid-overwrite=true',
      'coscli cp -r --process-log-path --forbid-overwrite=true "$1" cos://backup/qualy/',
    ]) {
      const ran = run('assert_immutable_offsite "$OFFSITE"', { OFFSITE: invalidBoolean })
      expect(ran.status).toBe(1)
      expect(ran.stderr).toContain('QUALY_BACKUP_OFFSITE')
    }

    const unrelated = run(
      'assert_immutable_offsite \'rclone copy --immutable "$1" remote:coscli-backups/\'',
    )
    expect(unrelated.status, unrelated.stderr).toBe(0)

    const hidden = run(
      'assert_immutable_offsite \'sh -c "coscli cp --forbid-overwrite=true source target"\'',
    )
    expect(hidden.status).toBe(1)
    expect(hidden.stderr).toContain('must execute coscli directly')

    for (const quoted of [
      '"coscli" cp -r "$1" cos://backup/qualy/',
      '"/usr/local/bin/coscli" cp -r "$1" cos://backup/qualy/',
      'c"oscli" cp -r --forbid-overwrite=false "$1" cos://backup/qualy/',
      '"$COSCLI" cp -r --forbid-overwrite=false "$1" cos://backup/qualy/',
    ]) {
      const ran = run('assert_immutable_offsite "$OFFSITE"', { OFFSITE: quoted })
      expect(ran.status).toBe(1)
      expect(ran.stderr).toMatch(/unsupported (shell|executable) syntax/)
    }
  })
})

describe("a pending migration's rollout", () => {
  it('holds back every migration that does not say expand, the silent ones included', () => {
    const migrations = path.join(fake, 'images', 'r2', 'db', 'migrations')
    fs.mkdirSync(migrations, { recursive: true })
    fs.writeFileSync(
      path.join(migrations, '1_expand.sql'),
      '-- rollout: expand\ncreate table a (id int);\n',
    )
    fs.writeFileSync(
      path.join(migrations, '2_maintenance.sql'),
      '-- rollout: maintenance\nalter table a rename to b;\n',
    )
    fs.writeFileSync(path.join(migrations, '3_silent.sql'), 'create table c (id int);\n')
    fs.writeFileSync(path.join(migrations, '4_mention.sql'), 'select 1; -- rollout: expand\n')
    const ran = run('not_expand_in r2')
    expect(ran.status, ran.stderr).toBe(0)
    expect(ran.stdout.trim().split('\n').sort()).toEqual([
      '2_maintenance.sql',
      '3_silent.sql',
      '4_mention.sql',
    ])
  })
})
