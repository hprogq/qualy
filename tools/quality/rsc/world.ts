import { spawn } from 'node:child_process'
import path from 'node:path'
import { repoRoot } from '../../lib/manifest.ts'
import { sessionOf } from './reader.ts'
import { accounts, institution, type Scratch, site } from './run.ts'

// What the run's scratch database holds: the accounts, and the batches made
// through the business api.

export const seedInto = (url: string) =>
  new Promise<void>((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [path.join(repoRoot, 'tools/fixtures/seed-cli.ts'), institution],
      {
        cwd: repoRoot,
        env: {
          PATH: process.env['PATH'],
          DATABASE_URL: url,
          QUALY_ADMIN_EMAIL: accounts.admin.email,
          QUALY_ADMIN_PASSWORD: accounts.admin.password,
          QUALY_SEED_DEMO: '1',
          QUALY_DEMO_PASSWORD: accounts.student.password,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    )
    let output = ''
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()))
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()))
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`seed exited ${code}:\n${output}`)),
    )
  })

/**
 * A batch the student takes part in, made as an administrator makes one:
 * through the business api, importing the student's class and type.
 */
export const batchFor = async (scratch: Scratch, name = 'RSC acceptance'): Promise<string> => {
  const admin = await sessionOf('admin')
  const { org, type } = await scratch.row<{ org: string; type: string }>(
    `select primary_org_node_id as org, user_type_id as type from users where email = $1`,
    [accounts.student.email],
  )
  const response = await fetch(`${site}/api/assessment/batches`, {
    method: 'POST',
    headers: { cookie: admin, 'content-type': 'application/json' },
    body: JSON.stringify({
      name,
      descriptionMd: 'Bring **the certificates** you are claiming for.',
      materialRange: { start: '2026-09-01', end: '2027-07-31' },
      timezone: 'Asia/Shanghai',
      import: { orgNodeIds: [org], userTypeIds: [type] },
    }),
  })
  if (response.status !== 200) {
    throw new Error(`the batch was not made: ${response.status} ${await response.text()}`)
  }
  return ((await response.json()) as { batch: { id: string } }).batch.id
}

/**
 * A batch whose stage is open, for the pages a participant reads: made as
 * `batchFor` makes one, given a stage, and moved into it - a participant
 * sees a round once a stage of it is current, not while it waits to begin.
 */
export const startedBatchFor = async (
  scratch: Scratch,
  name = 'RSC acceptance running',
): Promise<string> => {
  const batch = await batchFor(scratch, name)
  const admin = await sessionOf('admin')
  const write = async (method: string, path: string, body: unknown) => {
    const response = await fetch(`${site}/api/assessment/batches/${batch}${path}`, {
      method,
      headers: { cookie: admin, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (response.status !== 200) {
      throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`)
    }
    return response.json() as Promise<{ phases: { id: string }[] }>
  }
  const { phases } = await write('PUT', '/phases', {
    phases: [{ phaseKey: 'acceptance-filing', displayName: 'Acceptance filing' }],
  })
  await write('PUT', '/phase', { to: phases[0]!.id })
  const seen = await fetch(`${site}/api/assessment/batches/${batch}`, {
    headers: { cookie: await sessionOf('student') },
  })
  const standing = seen.ok
    ? ((await seen.json()) as { batch: { capabilities: { personal: boolean } } }).batch.capabilities
        .personal
    : false
  if (!standing) throw new Error(`the open batch is not the participant’s: ${seen.status}`)
  return batch
}

/** What a round comes to as of now, on show with everybody's place and results. */
export const publishedIn = async (batch: string): Promise<string> => {
  const cookie = await sessionOf('admin')
  const write = async (method: string, path: string, input: object) => {
    const response = await fetch(`${site}/api/assessment${path}`, {
      method,
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify(input),
    })
    if (!response.ok) {
      throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`)
    }
    return (
      (await response.json()) as {
        publication: {
          id: string
          revision: number
          contentHash: string
          audience: object
          levels: { id: string }[]
        }
      }
    ).publication
  }
  const made = await write('POST', `/batches/${batch}/publications`, {
    name: 'RSC publication',
    asOf: null,
    like: null,
  })
  const decided = await write('PATCH', `/publications/${made.id}`, {
    revision: made.revision,
    audience: {
      ...made.audience,
      others: 'groups',
      order: 'rank',
      ranks: made.levels.map(({ id }) => id),
    },
  })
  await write('POST', `/publications/${made.id}/confirmation`, {
    contentHash: decided.contentHash,
    revision: decided.revision,
  })
  return made.id
}

/**
 * Somebody made a reviewer in a batch, the student unless said otherwise, through the business api: a role
 * that processes reviews, granted to them over their own unit there.
 */
export const reviewerIn = async (
  scratch: Scratch,
  batch: string,
  who: keyof typeof accounts = 'student',
) => {
  const { id: userId, primary_org_node_id: orgNodeId } = await scratch.row<{
    id: string
    primary_org_node_id: string
  }>('select id, primary_org_node_id from users where email = $1', [accounts[who].email])
  const cookie = await sessionOf('admin')
  const write = async <A>(method: string, path: string, input: object): Promise<A> => {
    const response = await fetch(`${site}/api${path}`, {
      method,
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify(input),
    })
    if (!response.ok) {
      throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`)
    }
    return (await response.json()) as A
  }
  const { id: roleId } = await write<{ id: string }>('POST', '/iam/roles', {
    name: `RSC review queue, ${who}`,
    kind: 'org',
  })
  const none = { allow: [], forbid: [] }
  await write('PATCH', '/iam/role-rules', {
    permissions: { allow: [{ roleId, code: 'assessment.review.process' }], forbid: [] },
    userTypes: { ...none, everybody: [{ roleId, on: true }] },
    orgTypes: { ...none, everywhere: [{ roleId, on: true }] },
    appointments: none,
  })
  const rules = await fetch(`${site}/api/iam/role-rules`, { headers: { cookie } })
  const { roles } = (await rules.json()) as { roles: { id: string; version: number }[] }
  const { version } = roles.find(({ id }) => id === roleId)!
  await write('PUT', `/iam/roles/${roleId}/status`, { version, status: 'active' })
  await write('POST', `/assessment/batches/${batch}/access/temporary`, {
    who: { people: [userId] },
    roleId,
    at: { kind: 'named', unitIds: [orgNodeId] },
    until: null,
    note: null,
    from: null,
  })
}
