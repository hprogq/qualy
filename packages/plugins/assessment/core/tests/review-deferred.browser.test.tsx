import { Effect } from 'effect'
import { afterEach, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { adoptDocumentIdentity, ExpectedIdentity } from '@qualy/web-runtime/document-identity'
import { CURRENT_CLIENT_PROTOCOL } from '@qualy/release-contract'
import { emptyManifest, fakeClient, renderScreen } from '@qualy/testkit/browser'
import { assessmentUrls } from '../src/client/api.ts'
import {
  useDeferredDecision,
  type StagedDecision,
} from '../src/client/review/useDeferredDecision.ts'

const decision: StagedDecision = {
  kind: 'decision',
  instanceId: '11111111-1111-4111-8111-111111111111',
  decision: 'approve',
  payload: { decision: 'approve', expectedStage: { route: 'normal', stageId: 'class' } },
  participantName: 'Example',
}
const client = fakeClient({
  app: { getManifest: () => Effect.succeed(emptyManifest()) },
  assessment: { decideReview: () => Effect.void, requestSupplement: () => Effect.void },
})
afterEach(() => {
  vi.restoreAllMocks()
})

// Only the leave requests are these tests' to answer and count. The same
// window's fetch is how the StyleX dev runtime takes a fresh stylesheet
// whenever another file's modules add rules, and in a full run one of those
// arrived between a stage and its leave and was counted as a second leave.
const leaving = new Set([
  assessmentUrls.assessment.decideReview({ params: { instanceId: decision.instanceId } }),
  assessmentUrls.assessment.requestSupplement({ params: { instanceId: decision.instanceId } }),
])
const answerLeaving = (answer: (init: RequestInit | undefined) => Response | Promise<Response>) => {
  const sent: { url: string; init: RequestInit | undefined }[] = []
  const fetch = window.fetch
  vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
    if (typeof input !== 'string' || !leaving.has(input)) return fetch(input, init)
    sent.push({ url: input, init })
    return answer(init)
  })
  return sent
}
it('leaving declares the identity that staged the decision even after the cookie changes', async () => {
  const rejected = vi.fn()
  const committed = vi.fn()
  const requests = answerLeaving((init) => {
    const header = new Headers(init?.headers).get('x-qualy-identity')
    return new Response(null, { status: header === 'actor-b' ? 204 : 409 })
  })
  function Screen() {
    const deferred = useDeferredDecision({
      onCommitted: committed,
      onFailed: vi.fn(),
      onRejected: rejected,
    })
    return <button onClick={() => deferred.stage(decision)}>Stage</button>
  }
  await renderScreen({ client, children: <Screen /> })
  await expect.element(page.getByRole('button', { name: 'Stage' })).toBeVisible()
  adoptDocumentIdentity('actor-a')
  await page.getByRole('button', { name: 'Stage' }).click()
  const before = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(before)
  expect(before.defaultPrevented).toBe(true)
  adoptDocumentIdentity('actor-b')
  window.dispatchEvent(new Event('pagehide'))
  await expect.poll(() => rejected.mock.calls.length).toBe(1)
  expect(committed).not.toHaveBeenCalled()
  expect(requests).toHaveLength(1)
  expect(requests[0]?.init?.keepalive).toBe(true)
  expect(new Headers(requests[0]?.init?.headers).get('x-qualy-identity')).toBe('actor-a')
  expect(new Headers(requests[0]?.init?.headers).get('x-qualy-client-protocol')).toBe(
    String(CURRENT_CLIENT_PROTOCOL),
  )
  expect(JSON.parse(String(requests[0]?.init?.body))).toEqual(decision.payload)
})

it('acknowledges a leave request that succeeds while the page remains alive', async () => {
  const committed = vi.fn()
  const rejected = vi.fn()
  answerLeaving(() => new Response(null, { status: 204 }))
  function Screen() {
    const deferred = useDeferredDecision({
      onCommitted: committed,
      onFailed: vi.fn(),
      onRejected: rejected,
    })
    return <button onClick={() => deferred.stage(decision)}>Stage</button>
  }
  await renderScreen({ client, children: <Screen /> })
  adoptDocumentIdentity('actor-a')
  await page.getByRole('button', { name: 'Stage' }).click()
  window.dispatchEvent(new Event('pagehide'))
  await expect.poll(() => committed.mock.calls.length).toBe(1)
  expect(rejected).not.toHaveBeenCalled()
})

it('returns an unconfirmed leave decision when the server refuses its old stage', async () => {
  const committed = vi.fn()
  const rejected = vi.fn()
  const sent = answerLeaving(
    () =>
      new Response(
        JSON.stringify({ _tag: 'ASSESSMENT_ENTRY_ACTION_REFUSED', reason: 'review-stage-changed' }),
        {
          status: 403,
          headers: { 'content-type': 'application/json' },
        },
      ),
  )
  function Screen() {
    const deferred = useDeferredDecision({
      onCommitted: committed,
      onFailed: vi.fn(),
      onRejected: rejected,
    })
    return <button onClick={() => deferred.stage(decision)}>Stage</button>
  }
  await renderScreen({ client, children: <Screen /> })
  adoptDocumentIdentity('actor-a')
  await page.getByRole('button', { name: 'Stage' }).click()
  window.dispatchEvent(new Event('pagehide'))
  await expect.poll(() => rejected.mock.calls.length).toBe(1)
  expect(rejected).toHaveBeenCalledWith(decision)
  expect(committed).not.toHaveBeenCalled()
  const request = sent[0]!.init!
  expect(new Headers(request.headers).get('x-qualy-identity')).toBe('actor-a')
  expect(JSON.parse(String(request.body))).toEqual(decision.payload)
})

it('carries the original identity and supplement payload on leaving', async () => {
  const requests = answerLeaving(() => new Response(null, { status: 204 }))
  const supplement: StagedDecision = {
    kind: 'supplement',
    instanceId: decision.instanceId,
    participantName: 'Example',
    payload: {
      instructions: 'Add a document',
      requirements: [],
      expectedStage: { route: 'escalation', stageId: 'panel' },
    },
  }
  const committed = vi.fn()
  function Screen() {
    const deferred = useDeferredDecision({
      onCommitted: committed,
      onFailed: vi.fn(),
      onRejected: vi.fn(),
    })
    return <button onClick={() => deferred.stage(supplement)}>Stage</button>
  }
  await renderScreen({ client, children: <Screen /> })
  adoptDocumentIdentity('actor-a')
  await page.getByRole('button', { name: 'Stage' }).click()
  adoptDocumentIdentity('actor-b')
  window.dispatchEvent(new Event('pagehide'))
  await expect.poll(() => committed.mock.calls.length).toBe(1)
  expect(requests).toHaveLength(1)
  expect(new Headers(requests[0]?.init?.headers).get('x-qualy-identity')).toBe('actor-a')
  expect(new Headers(requests[0]?.init?.headers).get('x-qualy-client-protocol')).toBe(
    String(CURRENT_CLIENT_PROTOCOL),
  )
  expect(JSON.parse(String(requests[0]?.init?.body))).toEqual(supplement.payload)
})

it('uses the staged identity when the timer is flushed by the next decision', async () => {
  const seen: (string | undefined)[] = []
  const payloads: unknown[] = []
  const fake = fakeClient({
    app: { getManifest: () => Effect.succeed(emptyManifest()) },
    assessment: {
      decideReview: (request: { payload: unknown }) =>
        Effect.gen(function* () {
          seen.push(yield* ExpectedIdentity)
          payloads.push(request.payload)
        }),
      requestSupplement: () => Effect.void,
    },
  })
  function Screen() {
    const deferred = useDeferredDecision({
      onCommitted: vi.fn(),
      onFailed: vi.fn(),
      onRejected: vi.fn(),
    })
    return (
      <>
        <button onClick={() => deferred.stage(decision)}>Stage</button>
        <button onClick={() => deferred.undo()}>Undo</button>
      </>
    )
  }
  await renderScreen({ client: fake, children: <Screen /> })
  adoptDocumentIdentity('actor-a')
  await page.getByRole('button', { name: 'Stage' }).click()
  adoptDocumentIdentity('actor-b')
  await page.getByRole('button', { name: 'Stage' }).click()
  await expect.poll(() => seen.length).toBe(1)
  expect(seen).toEqual(['actor-a'])
  expect(payloads).toEqual([decision.payload])
  await page.getByRole('button', { name: 'Undo' }).click()
})
