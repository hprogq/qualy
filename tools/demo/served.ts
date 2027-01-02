// What only the running product makes, made by using it: the institution opens
// its AI, people agree to it or do not, they ask the assistant, and what was
// left for later - material read, claims checked, clauses placed - is done.
//
//   node tools/demo/served.ts --site http://dlufl.localhost:3480
//
// Run by make.ts over the finished story, with the product served beside it
// and real models behind it. Everything goes through the endpoints a browser
// uses, signed in as the demonstration's own accounts; the sessions are taken
// out again before the baseline is packed (snapshot.ts). Without the keys of a
// provider it is left out, and the baseline has no conversations in it.

import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import { demoAccountsFrom } from './accounts.ts'
import { demoUrl, openPool } from './target.ts'

const { values: asked } = parseArgs({ options: { site: { type: 'string' } } })
const site = asked.site
if (site === undefined) throw new Error('say where the product is served with --site')
const accounts = demoAccountsFrom(process.env)
const passwords = {
  admin: process.env.QUALY_DEMO_ADMIN_PASSWORD!,
  others: process.env.QUALY_DEMO_PERSONA_PASSWORD!,
}
const ZONE = 'Asia/Shanghai'
const wait = (ms: number) => new Promise((go) => setTimeout(go, ms))

/** answers of many endpoints, read where they are used */
type Json = any
type Call = (method: string, address: string, body?: unknown) => Promise<Json>

const signIn = async (email: string, password: string): Promise<Call> => {
  const headers = {
    'content-type': 'application/json',
    origin: site,
    'x-qualy-locale': 'zh-CN',
    'accept-language': 'zh-CN',
  }
  const login = await fetch(`${site}/api/auth/local/local/login`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ email, password }),
  })
  if (!login.ok) throw new Error(`${email.split('@')[0]} cannot sign in: ${login.status}`)
  const cookie = login.headers
    .getSetCookie()
    .map((one) => one.split(';')[0])
    .join('; ')
  return async (method, address, body) => {
    for (let tries = 0; ; tries++) {
      const answer = await fetch(`${site}/api${address}`, {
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
        throw new Error(`${method} ${address} ${answer.status} ${words.slice(0, 300)}`)
      return words === '' ? null : JSON.parse(words)
    }
  }
}

/** a change of what the institution has open, looked at and confirmed the way the page does */
const change = async (admin: Call, operation: Json) => {
  const { digest } = await admin('POST', '/llm/settings/preview', operation)
  return admin('POST', '/llm/settings/change', { ...operation, digest, accepted: true })
}

/** everything this person is asked to agree to, answered as its page does */
const answerAgreements = async (call: Call) => {
  const { agreements } = await call('GET', '/iam/self/agreements')
  for (const { code, told, answer } of agreements) {
    if (told === null || answer === 'agreed') continue
    await call('PUT', `/iam/self/agreements/answers/${code}`, {
      answer: 'agreed',
      digest: told.digest,
    })
  }
  return agreements.length as number
}

const TALKS = '/assistant/conversations'
const unanswered: string[] = []
interface Page {
  readonly id: string
  readonly params?: Record<string, string>
}
/** a conversation from its first question to the answer of its last, kept where it is */
const talk = async (
  call: Call,
  page: Page,
  questions: readonly string[],
  /** whether what it asks to look at is allowed, or the question left standing */
  allow = true,
) => {
  const { id } = await call('POST', TALKS, {})
  const at = `${TALKS}/${id}`
  for (const text of questions) {
    const { conversation } = await call('GET', at)
    await call('POST', `${at}/messages`, {
      key: randomUUID(),
      revision: conversation.revision,
      text,
      zone: ZONE,
      page: { id: page.id, params: page.params ?? {} },
    })
    const until = Date.now() + 180_000
    for (;;) {
      await wait(700)
      const view = await call('GET', at)
      if (allow && view.turn?.status === 'permission' && view.waiting?.kind === 'permission') {
        await call('POST', `${at}/permissions`, {
          messageId: view.waiting.messageId,
          decision: 'allow',
        })
        continue
      }
      // what it wants to change waits for the person; the demonstration shows that it does
      if (view.turn?.status !== 'running' || Date.now() > until) {
        const ended: string = view.turn?.status ?? 'none'
        console.log(`  ${ended}  ${text.slice(0, 40)}`)
        // what ended otherwise is a fault of the product or of a provider, and
        // nothing to hand to anybody
        if (ended !== 'completed' && ended !== (allow ? 'waiting' : 'permission')) {
          unanswered.push(text)
        }
        break
      }
    }
  }
  return id as string
}

const admin = await signIn(accounts.presenters.admin.email, passwords.admin)
const [student, classLead, , lead] = await Promise.all(
  accounts.personas.map(({ email }) => signIn(email, passwords.others)),
)
const pool = openPool(demoUrl())
const { rows: rounds } = await pool.query<{ id: string; name: string }>(
  `select b.id, b.name from assessment_batches b join tenants t on t.id = b.tenant_id
    where t.slug = 'dlufl' and b.status = 'active' order by b.created_at`,
)
const running = rounds.find(({ name }) => name.includes('软件学院') && name.includes('考核'))!
const selection = rounds.find(({ name }) => name.includes('推荐免试'))!

const settings = await admin('GET', '/llm/settings')
const capabilities = settings.capabilities
  .filter(({ available }: Json) => available !== false)
  .map(({ code }: Json) => code)
if (settings.service?.state !== 'on') {
  await change(admin, {
    kind: 'enable',
    capabilities,
    details: {
      legalName: '大连外国语大学（演示）',
      department: '软件学院学生工作办公室',
      contact: `admin@${accounts.domain}`,
    },
  })
}
console.log(`AI opened: ${capabilities.join(', ')}`)

// the class lead agrees and so does the student; the counsellor has not been asked yet
for (const [name, call] of [
  ['student', student],
  ['class lead', classLead],
  ['lead', lead],
  ['administrator', admin],
] as const) {
  console.log(`${name}: ${await answerAgreements(call!)} agreements`)
}
for (const round of [running, selection]) {
  await lead!('PUT', `/assessment/batches/${round.id}/checks/policy`, {
    enabled: true,
    repeats: { batchIds: [] },
  })
}

// and reads what the assistant does with what it is told, which comes before the first question
const ASSISTANT = 'assistant.conversation'
for (const call of [student!, classLead!, lead!, admin]) {
  const seen = await call('GET', `/llm/features/${ASSISTANT}/notice`)
  if (seen.seen !== true) {
    await call('POST', '/llm/features/start', { code: ASSISTANT, digest: seen.digest })
  }
}

const inRound = (id: string, round = running): Page => ({ id, params: { batchId: round.id } })
await Promise.all([
  (async () => {
    await talk(student!, inRound('assessment/batch-my-entries'), [
      '我还有哪些材料要处理？',
      '校园文化活动按细则最多能加多少分？',
    ])
    await talk(student!, inRound('assessment/batch-my-result'), ['我现在各部分的得分情况怎样？'])
  })(),
  (async () => {
    await talk(classLead!, inRound('assessment/batch-reviews'), [
      '今天有哪些申报等我审核？',
      '竞赛的赛区奖项应该按什么级别认定？',
    ])
  })(),
  (async () => {
    await talk(lead!, inRound('assessment/batch-statistics'), [
      '这个批次目前审核进度怎样，有没有无人审核的环节？',
    ])
    await talk(lead!, inRound('assessment/batch-items'), [
      '帮我检查「市级以上学术竞赛」的设置和细则是否一致',
    ])
  })(),
  (async () => {
    await talk(admin, { id: 'org/page' }, ['软件学院下面有哪些单位，各有多少人？'])
    await talk(admin, { id: 'auth/users' }, ['怎样停用一个已经离职的教师账号？'])
    // and one that stands where it asks whether it may look
    await talk(admin, { id: 'rbac/roles' }, ['哪些角色可以管理测评批次？'], false)
  })(),
])

// The classmates whose claims wait for the accounts of the demonstration agree
// as well, and some of them do not; nobody can sign in as them to say so.
const said = spawnSync(process.execPath, ['tools/demo/agree.ts', running.id, selection.id], {
  stdio: 'inherit',
})
if (said.status !== 0) throw new Error('the others could not be asked')

// what was left for later: read, drawn, placed and checked, until nothing is due
const began = Date.now()
const LONGEST = Number(process.env.QUALY_DEMO_SETTLE_MINUTES ?? 20) * 60_000
for (;;) {
  const { rows } = await pool.query<{ kind: string; n: number }>(
    `select kind, count(*)::int as n from background_tasks
      where state in ('waiting', 'running') and due_at < now() + interval '2 minutes'
      group by kind order by kind`,
  )
  if (rows.length === 0) break
  console.log(`left to do: ${rows.map(({ kind, n }) => `${kind} ${n}`).join(', ')}`)
  if (Date.now() - began > LONGEST) {
    console.log('the rest is done by the server that opens the baseline')
    break
  }
  await wait(15_000)
}
await pool.end()
if (unanswered.length > 0) {
  throw new Error(`the assistant did not answer: ${unanswered.join(' | ')}`)
}
