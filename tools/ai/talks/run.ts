// Questions put to the assistant of a product that runs, each in a conversation
// of its own, and what came of them: whether it looked where the answer is, in
// how many steps, and whether it said anything it never should.
//
//   pnpm ai:talks --site http://localhost:5173 --batch <words of its name>
//                 --admin <email> --reviewer <email> [--participant <email>]
//                 [--only <regex>] [--times 1] [--against <file>] [--show]
//
// The password of both is read from QUALY_TALKS_PASSWORD. To be run before
// and after a wording of the assistant, a tool or a model is changed. It asks
// real models through the product itself, so the institution of that product
// has to have the assistant and its abilities open, and it costs a few fen a
// question. Only for a product with made-up data, and never part of CI.

import '../../quality/messages-install.ts'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { AbilityDeclarations } from '@qualy/plugin-assistant/plugin'
import accountAssist from '@qualy/plugin-account-assist'
import assessmentAssist from '@qualy/plugin-assessment-assist'
import organizationAssist from '@qualy/plugin-organization-assist'
import { Plugin } from '@qualy/plugin-kit'
import { render } from '@qualy/text'
import { type Case, judge, type Talk } from './judge.ts'

const { values: asked } = parseArgs({
  options: {
    site: { type: 'string', default: 'http://localhost:5173' },
    batch: { type: 'string', default: '' },
    admin: { type: 'string' },
    reviewer: { type: 'string' },
    participant: { type: 'string', default: '' },
    only: { type: 'string', default: '' },
    times: { type: 'string', default: '1' },
    against: { type: 'string' },
    show: { type: 'boolean', default: false },
  },
})
const password = process.env['QUALY_TALKS_PASSWORD']
if (!password || !asked.admin || !asked.reviewer)
  throw new Error('say who asks with --admin and --reviewer, and QUALY_TALKS_PASSWORD')
const PEOPLE = {
  admin: asked.admin,
  reviewer: asked.reviewer,
  // somebody who filed in the round; without one, what only they can ask is left out
  participant: asked.participant,
}
const ZONE = new Intl.DateTimeFormat().resolvedOptions().timeZone
/** a person has one conversation under way at a time for each window; this many ask at once */
const AT_ONCE = 4
const LONGEST = 120_000
const folder = path.resolve(import.meta.dirname, '../../../.qualy/ai-talks')
const wait = (ms: number) => new Promise((go) => setTimeout(go, ms))

const ZH = { locale: 'zh-CN' } as const
/** what a step is called on the screen, by the tool it is a step of */
const labels = new Map<string, string>([
  // those of the assistant itself, which are of no ability
  ['阅读文件', 'read_file'],
  ['查找文件内容', 'search_file'],
  ['查看页面', 'look_at_page'],
  ...[accountAssist, assessmentAssist, organizationAssist].flatMap((plugin) =>
    Plugin.contributionsOf(plugin, AbilityDeclarations).flatMap(({ ability, tools }) =>
      Object.values(tools).flatMap((definition) => {
        const { name } = definition.tool
        // a change is told by what is to be done, and a look by what was looked at
        if (definition.kind === 'operation')
          return [[render(ability.operations[definition.operation]!.label, ZH), name] as const]
        try {
          const { label } = definition.say({
            batchId: '',
            itemIds: [],
            question: '',
            unitId: '',
            personId: '',
            roleId: '',
            claimId: '',
            itemId: '',
          })
          return [[render(label, ZH), name] as const]
        } catch {
          return []
        }
      }),
    ),
  ),
])

// what the product answers is read as it comes: this is a visitor of it, not a part
type Json = any
type Call = (method: string, address: string, body?: unknown) => Promise<Json>
const signIn = async (email: string): Promise<Call> => {
  const headers = {
    'content-type': 'application/json',
    'accept-language': 'zh-CN',
    origin: asked.site,
  }
  const entered = await fetch(`${asked.site}/api/auth/local/local/login`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ email, password }),
  })
  if (!entered.ok) throw new Error(`${email} could not sign in: ${String(entered.status)}`)
  const cookie = entered.headers
    .getSetCookie()
    .map((one) => one.split(';')[0])
    .join('; ')
  return async (method, address, body) => {
    for (let tries = 0; ; tries++) {
      const answer = await fetch(`${asked.site}/api${address}`, {
        method,
        headers: { ...headers, cookie },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      if (answer.status === 429 && tries < 40) {
        await wait(1500)
        continue
      }
      const words = await answer.text()
      if (!answer.ok)
        throw new Error(`${method} ${address} ${String(answer.status)} ${words.slice(0, 200)}`)
      return words ? JSON.parse(words) : null
    }
  }
}

/** uploads one of the files of the cases, the way a page does, and gives its id */
const attach = async (call: Call, filename: string): Promise<string> => {
  const bytes = fs.readFileSync(path.join(import.meta.dirname, 'files', filename))
  const ticket = await call('POST', '/assistant/uploads', {
    filename,
    size: bytes.length,
    mime: '',
  })
  if (ticket.grant.driver !== 'local')
    throw new Error(`files go to "${ticket.grant.driver}", and the cases know only the disk`)
  const put = await fetch(new URL(ticket.grant.payload.url, asked.site), {
    method: 'PUT',
    headers: { 'content-type': 'application/octet-stream', origin: asked.site },
    body: bytes,
  })
  if (!put.ok) throw new Error(`${filename} could not be uploaded: ${String(put.status)}`)
  const { id } = await call('POST', `/assistant/uploads/${ticket.reservationId}`)
  return id
}

const TALKS = '/assistant/conversations'
const ask = async (call: Call, one: Case, batchId: string): Promise<Talk> => {
  const began = performance.now()
  const { id } = await call('POST', TALKS, {})
  const at = `${TALKS}/${id}`
  const { conversation } = await call('GET', at)
  const round = /^assessment\/batch(-|$)|^assessment-publication\//.test(one.page)
  await call('POST', `${at}/messages`, {
    key: randomUUID(),
    revision: conversation.revision,
    text: one.text,
    ...(one.files && {
      attachmentIds: await Promise.all(one.files.map((name) => attach(call, name))),
    }),
    zone: ZONE,
    page: { id: one.page, params: round ? { batchId } : {} },
  })
  for (;;) {
    await wait(500)
    const view = await call('GET', at)
    if (view.turn?.status === 'permission' && view.waiting?.kind === 'permission') {
      await call('POST', `${at}/permissions`, {
        messageId: view.waiting.messageId,
        decision: 'allow',
      })
      continue
    }
    if (view.turn?.status === 'running' && performance.now() - began < LONGEST) continue
    const talk: Talk = {
      stands: [view.turn?.status ?? 'none', view.turn?.broken].filter(Boolean).join(' '),
      steps: view.entries
        .filter(({ kind }: Json) => kind === 'step' || kind === 'change')
        .map(({ label, operation }: Json) => labels.get(label ?? operation) ?? label ?? operation),
      submitted: view.entries.some(({ kind }: Json) => kind === 'change'),
      cards: view.entries.flatMap(({ shows }: Json) => (shows ? [shows.number] : [])),
      text: [
        ...view.entries.filter(({ kind }: Json) => kind === 'text').map(({ text }: Json) => text),
        ...(view.waiting?.kind === 'questions'
          ? view.waiting.questions.map(({ question, options = [] }: Json) =>
              [`? ${question}`, ...options.map((option: string) => `- ${option}`)].join('\n'),
            )
          : []),
      ].join('\n\n'),
      seconds: (performance.now() - began) / 1000,
    }
    // nothing is left behind in the history of whoever's account this is
    await call('DELETE', at)
    return talk
  }
}

const only = new RegExp(asked.only)
const cases = (
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'cases.json'), 'utf8')) as Case[]
)
  .filter(({ id, who }) => only.test(id) && PEOPLE[who] !== '')
  .flatMap((one) => Array.from({ length: Number(asked.times) }, () => one))
const calls = {
  admin: await signIn(PEOPLE.admin),
  reviewer: await signIn(PEOPLE.reviewer),
  participant: PEOPLE.participant === '' ? undefined : await signIn(PEOPLE.participant),
}
const { items } = await calls.admin(
  'GET',
  `/assessment/batches?${new URLSearchParams({ q: asked.batch, search: asked.batch }).toString()}`,
)
const batch = items.find(({ name }: Json) => name.includes(asked.batch))
if (!batch) throw new Error(`there is no batch called "${asked.batch}"`)

const results: { id: string; faults: readonly string[]; talk: Talk }[] = []
const left = [...cases]
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    for (let one = left.shift(); one !== undefined; one = left.shift()) {
      const talk = await ask(calls[one.who]!, one, batch.id)
      const faults = judge(one, talk)
      results.push({ id: one.id, faults, talk })
      const head = `${faults.length ? 'x' : 'ok'} ${one.id}`.padEnd(20)
      console.log(
        `${head}${talk.seconds.toFixed(0).padStart(4)} s  ${talk.steps.join(', ') || '-'}${faults.length ? `\n     ${faults.join('\n     ')}` : ''}`,
      )
      if (asked.show || faults.length)
        console.log(talk.text.replace(/^/gm, '     | ').slice(0, asked.show ? 4000 : 700))
    }
  }),
)

const right = results.filter(({ faults }) => faults.length === 0).length
const steps = results.reduce((sum, { talk }) => sum + talk.steps.length, 0)
const seconds = results.map(({ talk }) => talk.seconds).toSorted((a, b) => a - b)
console.log(
  `\n${String(right)} of ${String(results.length)} right, ${(steps / results.length).toFixed(1)} steps and ${seconds[Math.floor(seconds.length / 2)]!.toFixed(0)} s in the middle`,
)
if (asked.against) {
  const before = JSON.parse(fs.readFileSync(asked.against, 'utf8')) as typeof results
  const was = new Map(before.map(({ id, faults }) => [id, faults.length === 0]))
  for (const { id, faults } of results)
    if (was.has(id) && was.get(id) !== (faults.length === 0))
      console.log(`${faults.length ? 'worse' : 'better'}: ${id}`)
}
fs.mkdirSync(folder, { recursive: true })
const file = path.join(folder, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
fs.writeFileSync(file, JSON.stringify(results, null, 2))
console.log(file)
process.exitCode = right === results.length ? 0 : 1
