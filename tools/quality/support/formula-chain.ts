import http from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'

// One formula, from its text to somebody's result, through a deployment's own
// api: written and published - compiled in the sandbox, its example run there -
// bound to an item, and asked for the worth of a determination.
//
// The suites prove each of these against a server put together by a test. This
// proves it against the image, its sandbox and the way the two are joined,
// which is the part no suite sees.

export const LANGUAGE = 'moonbit'
const SOURCE = `fn score(given : Input) -> Decimal {
  given.value * dec("1.5")
}
`
const PARAMETERS = {
  type: 'object',
  properties: {
    value: { type: 'string', format: 'qualy-decimal', 'x-qualy-maxScale': 2, title: 'Value' },
  },
  required: ['value'],
  additionalProperties: false,
}
const GIVEN = '2.5'
const EXAMPLES = [{ name: 'half as much again', input: { value: GIVEN }, expected: '3.75' }]
const TOTAL = '3.75'

export class ChainBroke extends Error {}

interface Answer<T> {
  readonly status: number
  readonly body: T
  readonly text: string
}

const must = <T>(answer: Answer<T>, what: string): T => {
  if (answer.status !== 200) throw new ChainBroke(`${what}: ${answer.status} ${answer.text}`)
  return answer.body
}

function expectThat(holds: boolean, what: string, detail: string): asserts holds {
  if (!holds) throw new ChainBroke(`${what}: ${detail}`)
}

/** where a deployment answers, and the name its institution is asked for by */
export interface Reached {
  readonly base: string
  readonly host: string
}

/** node:http, because fetch sends the Host of the address it connects to and no other */
const ask = ({ base, host }: Reached, method: string, route: string, body?: unknown, cookie = '') =>
  new Promise<{ status: number; text: string; cookies: readonly string[] }>((resolve, reject) => {
    const sent = body === undefined ? undefined : JSON.stringify(body)
    const request = http.request(
      `${base}/api${route}`,
      {
        method,
        agent: false,
        headers: {
          host,
          ...(cookie === '' ? {} : { cookie }),
          ...(sent === undefined
            ? {}
            : {
                'content-type': 'application/json',
                'content-length': String(Buffer.byteLength(sent)),
              }),
        },
      },
      (response) => {
        let text = ''
        response.setEncoding('utf8')
        response.on('data', (chunk: string) => (text += chunk))
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            text,
            cookies: response.headers['set-cookie'] ?? [],
          }),
        )
        response.on('error', reject)
      },
    )
    request.on('error', reject)
    request.end(sent)
  })

/** the api as somebody signed in uses it */
const signedIn = async (at: Reached, email: string, password: string) => {
  const answer = await ask(at, 'POST', '/auth/local/local/login', { email, password })
  if (answer.status !== 200) throw new ChainBroke(`sign in: ${answer.status} ${answer.text}`)
  // whichever name this entry gives it; a browser would send it back as it is
  const cookie = answer.cookies.map((one) => one.split(';')[0]!).join('; ')
  return {
    call: async <T>(method: string, route: string, body?: unknown): Promise<Answer<T>> => {
      const { status, text } = await ask(at, method, route, body, cookie)
      return { status, body: text === '' ? null : JSON.parse(text), text }
    },
  }
}

export const scoreByFormula = async (
  at: Reached,
  account: { readonly email: string; readonly password: string },
  say: (line: string) => void,
): Promise<void> => {
  const admin = await signedIn(at, account.email, account.password)
  const tree = must(await admin.call<{ roots: string[] }>('GET', '/org/tree'), 'org tree')
  const rootNodeId = tree.roots[0]
  expectThat(rootNodeId !== undefined, 'org tree', 'the organisation has no root')

  // --- one participant, through the product ---------------------------------
  const studentType = must(
    await admin.call<{ id: string }>('POST', '/iam/user-types', {
      name: 'Smoke student',
      code: 'smoke-student',
      placementPolicy: { mode: 'unrestricted' },
    }),
    'student type',
  )
  const student = must(
    await admin.call<{ id: string }>('POST', '/iam/users', {
      displayName: 'Smoke Student',
      userTypeId: studentType.id,
      primaryOrgNodeId: rootNodeId,
    }),
    'student user',
  )

  // --- the formula: compiled, tried and published by the server --------------
  const created = must(
    await admin.call<{ function: { id: string; draftRevision: number } }>(
      'POST',
      '/assessment/formula-functions',
      { name: 'release smoke', language: LANGUAGE },
    ),
    'create formula',
  )
  const formula = `/assessment/formula-functions/${created.function.id}`
  const drafted = must(
    await admin.call<{ function: { draftRevision: number } }>('PATCH', formula, {
      expectedDraftRevision: created.function.draftRevision,
      draft: { source: SOURCE, parameters: PARAMETERS, examples: EXAMPLES },
    }),
    'draft formula',
  )
  must(
    await admin.call('POST', `${formula}/versions`, {
      expectedDraftRevision: drafted.function.draftRevision,
      releaseName: 'first',
    }),
    'publish formula',
  )
  say('a formula compiled, its example run and published')

  // --- the round, with its roster -------------------------------------------
  const batch = must(
    await admin.call<{ batch: { id: string } }>('POST', '/assessment/batches', {
      name: 'release smoke',
      materialRange: { start: '2026-03-01', end: '2026-09-01' },
      import: { orgNodeIds: [rootNodeId], userTypeIds: [studentType.id] },
    }),
    'create batch',
  )
  const batchId = batch.batch.id
  const roster = must(
    await admin.call<{ items: { id: string; userId: string }[] }>(
      'GET',
      `/assessment/batches/${batchId}/participants`,
    ),
    'participants',
  )
  const enrolled = roster.items.find((one) => one.userId === student.id)
  expectThat(
    roster.items.length === 1 && enrolled !== undefined,
    'participants',
    `the import enrolled ${roster.items.length} participant(s); expected the one student`,
  )
  const phases = must(
    await admin.call<{ phases: { id: string; phaseKey: string }[] }>(
      'PUT',
      `/assessment/batches/${batchId}/phases`,
      {
        phases: [
          {
            phaseKey: 'entry',
            displayName: 'entry',
            permissionProfile: ['assessment.entry.record'],
          },
          { phaseKey: 'archive', displayName: 'archive' },
        ],
      },
    ),
    'phases',
  )
  const entryPhase = phases.phases.find((phase) => phase.phaseKey === 'entry')
  expectThat(entryPhase !== undefined, 'phases', 'no entry phase')
  const groups = must(
    await admin.call<{ groups: { id: string }[] }>(
      'PUT',
      `/assessment/batches/${batchId}/score-groups`,
      {
        groups: [{ name: 'smoke', parentGroupId: null, cap: null, floor: null }],
        expectedVersion: 1,
      },
    ),
    'score groups',
  )

  // --- the version, as the binding catalog offers it ------------------------
  const offered = must(
    await admin.call<{ items: { versionId: string; functionId: string }[] }>(
      'GET',
      `/assessment/batches/${batchId}/formula-binding-options`,
    ),
    'binding options',
  )
  const version = offered.items.find((one) => one.functionId === created.function.id)
  expectThat(
    version !== undefined,
    'binding options',
    `the catalog offers ${offered.items.length} version(s), none of the published function`,
  )

  // --- the question, bound to exactly that version --------------------------
  const item = must(
    await admin.call<{ item: { id: string } }>('POST', `/assessment/batches/${batchId}/items`, {
      itemType: 'declaration',
      title: 'smoke question',
      scoreGroupId: groups.groups[0]!.id,
      maxEntries: 1,
      config: {
        entryChannels: ['administrative'],
        formConfig: {},
        scoringConfig: {
          version: 1,
          calculator: { ref: 'formula@1', config: { versionId: version.versionId } },
          aggregator: { ref: 'sum@1', config: {} },
          recognitions: [
            { handle: 'value', label: 'Value', refinement: null, defaultFromFieldId: null },
          ],
          bindings: { value: { kind: 'recognition', handle: 'value' } },
        },
        reviewPolicy: { mode: 'none' },
      },
    }),
    'create item',
  )
  const itemId = item.item.id
  const activated = must(
    await admin.call<{ item: { currentRevision: { id: string } | null } }>(
      'PUT',
      `/assessment/items/${itemId}/status`,
      { status: 'active' },
    ),
    'activate item',
  )
  const revisionId = activated.item.currentRevision?.id
  expectThat(revisionId !== undefined, 'activate item', 'the active item has no revision')
  const contract = must(
    await admin.call<{ contract: { itemRevisionId: string; fields: { id: string }[] } | null }>(
      'GET',
      `/assessment/items/${itemId}/recognition-contract`,
    ),
    'recognition contract',
  )
  const recognitionId = contract.contract?.fields[0]?.id
  expectThat(
    recognitionId !== undefined && contract.contract?.itemRevisionId === revisionId,
    'recognition contract',
    'the contract names no recognition for the active revision',
  )
  const { arrangement } = must(
    await admin.call<{ arrangement: string }>('GET', `/assessment/batches/${batchId}/phases`),
    'read the plan',
  )
  const opensAt = Date.now() + 3_000
  must(
    await admin.call('PUT', `/assessment/batches/${batchId}/phases/arrangement`, {
      expected: arrangement,
      phases: [{ id: entryPhase.id, plannedEntryAt: new Date(opensAt).toISOString() }],
    }),
    'schedule entry phase',
  )
  await delay(Math.max(0, opensAt - Date.now()) + 500)

  // --- one determination, through the record the staff use -----------------
  const recorded = must(
    await admin.call<{ entry: { status: string; currentRevision: unknown } }>(
      'POST',
      '/assessment/entries',
      {
        itemId,
        participantId: enrolled.id,
        expectedItemRevisionId: revisionId,
        payload: {},
        note: 'release smoke',
        recognition: { values: { [recognitionId]: GIVEN } },
      },
    ),
    'administrative record',
  )
  expectThat(
    recorded.entry.status === 'approved' && recorded.entry.currentRevision !== null,
    'administrative record',
    `the record stands as ${recorded.entry.status}, not approved`,
  )

  // --- the result, as staff read it ------------------------------------------
  const result = must(
    await admin.call<{
      total: string
      lines: { kind: string; provenance?: { calculatorRef?: string } }[]
    }>('GET', `/assessment/batches/${batchId}/participants/${enrolled.id}/result`),
    'result page',
  )
  expectThat(
    result.total === TOTAL,
    'result page',
    `total ${JSON.stringify(result.total)}; expected ${TOTAL}`,
  )
  expectThat(
    result.lines.length === 1 &&
      result.lines[0]!.kind === 'entry' &&
      result.lines[0]!.provenance?.calculatorRef === 'formula@1',
    'result page',
    `lines ${JSON.stringify(result.lines)}; expected one entry line scored by formula@1`,
  )
  say(`a determination scored by it: ${result.total}`)
}
