import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

// The host's keeper of github.com (ops/deploy-host/github-hosts), run as its
// timer runs it over a hosts file of its own, with a network made of files:
// an address answers as quickly as $FAKE/answers/<address> says, or not at all.

const SCRIPT = path.resolve(import.meta.dirname, '../../ops/deploy-host/github-hosts')
const FAKES = {
  curl: `#!/bin/sh
for last; do :; done
printf '%s\\n' "$*" >> "$FAKE/asked"
while [ $# -gt 0 ]; do
  [ "$1" != --resolve ] || address=\${2##*:}
  shift
done
case $last in
  https://github.com/*) took=$(cat "$FAKE/answers/$address" 2> /dev/null) && printf '404 %s' "$took" || { printf '000 7.0'; exit 28; } ;;
  *) cat "$FAKE/list" ;;
esac
`,
  dig: `#!/bin/sh
cat "$FAKE/names"
`,
  resolvectl: `#!/bin/sh
echo flushed >> "$FAKE/flushed"
`,
}

let fake: string
const at = (name: string) => path.join(fake, name)
const hosts = () => fs.readFileSync(at('hosts'), 'utf8')
const given = () =>
  hosts()
    .split('\n')
    .filter((line) => line.endsWith(' github.com'))
    .map((line) => line.split(' ')[0])
const answers = (took: Readonly<Record<string, number>>) => {
  fs.rmSync(at('answers'), { recursive: true, force: true })
  fs.mkdirSync(at('answers'))
  for (const [address, seconds] of Object.entries(took)) {
    fs.writeFileSync(at(`answers/${address}`), String(seconds))
  }
}
const run = (...args: string[]) =>
  spawnSync('bash', [SCRIPT, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${at('bin')}:${process.env.PATH}`,
      FAKE: fake,
      GITHUB_HOSTS_FILE: at('hosts'),
      GITHUB_HOSTS_STATE: at('state'),
      GITHUB_HOSTS_PAUSE: '0',
    },
  })

const OTHERS =
  '127.0.0.1 localhost\n# somebody else wrote this\n203.0.114.9 registry.example.test\n'

beforeEach(() => {
  fake = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-github-hosts-'))
  fs.mkdirSync(at('bin'))
  for (const [name, text] of Object.entries(FAKES)) {
    fs.writeFileSync(at(`bin/${name}`), text, { mode: 0o755 })
  }
  fs.writeFileSync(at('names'), '')
  fs.writeFileSync(at('list'), '')
})
afterEach(() => fs.rmSync(fake, { recursive: true, force: true }))

describe('keeping github.com reachable', () => {
  it('asks once and touches nothing while the address in use answers', () => {
    fs.writeFileSync(at('hosts'), `${OTHERS}20.1.1.1 github.com\n`)
    answers({ '20.1.1.1': 0.3, '20.2.2.2': 0.1 })
    fs.writeFileSync(at('names'), '20.2.2.2\n')
    const before = hosts()
    const done = run()
    expect([done.status, done.stdout]).toEqual([0, ''])
    expect(hosts()).toBe(before)
    expect(fs.readFileSync(at('asked'), 'utf8').trim().split('\n')).toHaveLength(1)
  })

  it('takes the two quickest that answer here in place of one that went, and leaves every other line', () => {
    fs.writeFileSync(at('hosts'), `${OTHERS}20.1.1.1 github.com\n`)
    answers({ '20.2.2.2': 0.9, '20.3.3.3': 0.2, '20.4.4.4': 0.4 })
    fs.writeFileSync(at('names'), '20.2.2.2\n20.5.5.5\n')
    fs.writeFileSync(
      at('list'),
      '20.3.3.3   github.com\n20.4.4.4 github.com # new\n20.9.9.9 api.github.com\n',
    )
    const done = run()
    expect(done.status, done.stderr).toBe(0)
    expect(given()).toEqual(['20.3.3.3', '20.4.4.4'])
    expect(hosts().startsWith(OTHERS)).toBe(true)
    expect(fs.existsSync(at('flushed'))).toBe(true)

    // and the next time writes over its own lines and not after them
    answers({ '20.2.2.2': 0.5 })
    expect(run().status).toBe(0)
    expect(given()).toEqual(['20.2.2.2'])
    expect(hosts().match(/github-hosts/g)).toHaveLength(2)
  })

  it('goes back to one that worked before when nobody names it any more', () => {
    fs.writeFileSync(at('hosts'), OTHERS)
    answers({ '20.3.3.3': 0.2 })
    fs.writeFileSync(at('names'), '20.3.3.3\n')
    expect(run().status).toBe(0)
    answers({ '20.6.6.6': 0.2 })
    fs.writeFileSync(at('names'), '20.6.6.6\n')
    expect(run().status).toBe(0)
    expect(given()).toEqual(['20.6.6.6'])
    answers({ '20.3.3.3': 0.2 })
    expect(run().status).toBe(0)
    expect(given()).toEqual(['20.3.3.3'])
  })

  it('leaves what there is where nothing answers, and says so by failing', () => {
    fs.writeFileSync(at('hosts'), `${OTHERS}20.1.1.1 github.com\n`)
    answers({})
    fs.writeFileSync(at('names'), '20.2.2.2\n')
    const before = hosts()
    const done = run()
    expect(done.status).toBe(1)
    expect(done.stderr).toContain('no address of github.com answers')
    expect(hosts()).toBe(before)
  })

  it('takes no address from a list that is not a public one, whatever it answers', () => {
    fs.writeFileSync(at('hosts'), OTHERS)
    const inside = ['127.0.0.1', '10.0.0.8', '172.30.53.1', '192.168.1.1', '169.254.169.254']
    answers(Object.fromEntries([...inside, '20.3.3.3'].map((address) => [address, 0.1])))
    fs.writeFileSync(
      at('list'),
      [...inside, '999.1.1.1', '$(id)', '20.3.3.3'].map((one) => `${one} github.com\n`).join(''),
    )
    expect(run().status).toBe(0)
    expect(given()).toEqual(['20.3.3.3'])
  })
})
