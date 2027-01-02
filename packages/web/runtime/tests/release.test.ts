import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installSink } from '@qualy/browser-observability'
import { QUALY_RELEASE_ENDPOINT, type ReleaseProbe } from '@qualy/release-contract'
import { cameToGrief } from '../src/missing-code.ts'
import { createReleaseCoordinator, type ChannelLike } from '../src/release.ts'

// The coordinator's state machine with every browser thing injected: what
// a page concludes from what the host answers, and when it asks.

const current = {
  schema: 1 as const,
  releaseId: 'A',
  mode: 'production' as const,
  clientProtocol: 1,
}
const probeFor = (releaseId: string): ReleaseProbe => ({ schema: 2, releaseId })

/** a host answering the probe with a fixed release, or failing */
const host = (answer: () => ReleaseProbe | Error) => {
  const calls: string[] = []
  const fetch = vi.fn(async (input: string, init: RequestInit) => {
    calls.push(input)
    expect(init.cache).toBe('no-store')
    const result = answer()
    if (result instanceof Error) throw result
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  })
  return { fetch, calls }
}

class FakeDocument extends EventTarget {
  visibilityState = 'visible'
}

class FakeChannel implements ChannelLike {
  readonly posted: unknown[] = []
  onmessage: ChannelLike['onmessage'] = null
  closed = false
  postMessage(message: unknown) {
    this.posted.push(message)
  }
  close() {
    this.closed = true
  }
  /** what another tab said */
  hear(data: unknown) {
    this.onmessage?.({ data })
  }
}

const setUp = (
  answer: () => ReleaseProbe | Error,
  options: { readonly channel?: ChannelLike | null } = {},
) => {
  let clock = 1_000_000
  const window = new EventTarget()
  const document = new FakeDocument()
  const reload = vi.fn()
  const { fetch, calls } = host(answer)
  const coordinator = createReleaseCoordinator({
    current,
    fetch,
    now: () => clock,
    window,
    document,
    reload,
    channel: options.channel ?? null,
  })
  const states: string[] = []
  coordinator.subscribe(() => states.push(coordinator.getSnapshot().kind))
  return {
    coordinator,
    calls,
    window,
    document,
    reload,
    states,
    advance: (ms: number) => {
      clock += ms
    },
  }
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('what a probe means', () => {
  it('stays current when the host serves the same release', async () => {
    const { coordinator, states } = setUp(() => probeFor('A'))
    expect(await coordinator.check({ force: true })).toEqual(probeFor('A'))
    expect(coordinator.getSnapshot()).toEqual({ kind: 'current' })
    expect(states).toEqual([])
  })

  it('finds an update when the host serves another, and says so once', async () => {
    const { coordinator, states } = setUp(() => probeFor('B'))
    await coordinator.check({ force: true })
    expect(coordinator.getSnapshot()).toEqual({ kind: 'update-available', latest: probeFor('B') })
    await coordinator.check({ force: true })
    expect(states).toEqual(['update-available'])
  })

  it('reads nothing into a failed background probe', async () => {
    const { coordinator, states } = setUp(() => new Error('offline'))
    expect(await coordinator.check({ force: true })).toBeUndefined()
    expect(coordinator.getSnapshot()).toEqual({ kind: 'current' })
    expect(states).toEqual([])
  })

  it('reads nothing into an answer that is not a probe', async () => {
    const fetch = vi.fn(async () => new Response('<!doctype html>', { status: 200 }))
    const coordinator = createReleaseCoordinator({
      current,
      fetch,
      window: new EventTarget(),
      document: new FakeDocument(),
      channel: null,
    })
    expect(await coordinator.check({ force: true })).toBeUndefined()
    expect(coordinator.getSnapshot()).toEqual({ kind: 'current' })
  })

  it('shares one probe between concurrent checks', async () => {
    const { coordinator, calls } = setUp(() => probeFor('A'))
    const [one, two] = await Promise.all([
      coordinator.check({ force: true }),
      coordinator.check({ force: true }),
    ])
    expect(one).toEqual(two)
    expect(calls).toEqual([QUALY_RELEASE_ENDPOINT])
  })
})

describe('when a page asks', () => {
  it('does not ask again within the throttle on coming into view, and asks after it', async () => {
    const { coordinator, calls, document, advance } = setUp(() => probeFor('A'))
    coordinator.start()
    advance(4 * 60_000)
    document.dispatchEvent(new Event('visibilitychange'))
    await settled()
    expect(calls).toHaveLength(0)
    advance(2 * 60_000)
    document.dispatchEvent(new Event('visibilitychange'))
    await settled()
    expect(calls).toHaveLength(1)
    // hidden: nothing to ask for
    document.visibilityState = 'hidden'
    advance(10 * 60_000)
    document.dispatchEvent(new Event('visibilitychange'))
    await settled()
    expect(calls).toHaveLength(1)
  })

  it('asks at once when restored from the back-forward cache', async () => {
    const { coordinator, calls, window } = setUp(() => probeFor('B'))
    coordinator.start()
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }))
    await settled()
    expect(calls).toHaveLength(0)
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    await settled()
    expect(calls).toHaveLength(1)
    expect(coordinator.getSnapshot().kind).toBe('update-available')
  })

  it('stops listening when stopped', async () => {
    const { coordinator, calls, window } = setUp(() => probeFor('B'))
    coordinator.start()
    coordinator.stop()
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    await settled()
    expect(calls).toHaveLength(0)
  })
})

describe('when code does not come', () => {
  const quietly = () => [
    vi.spyOn(console, 'error').mockImplementation(() => {}),
    vi.spyOn(console, 'warn').mockImplementation(() => {}),
  ]
  let silenced: ReturnType<typeof quietly>
  beforeEach(() => {
    silenced = quietly()
  })
  afterEach(() => {
    for (const one of silenced) one.mockRestore()
  })
  /** a module that did not come, and the error its asker is given */
  const missed = (window: EventTarget) => {
    const payload = new TypeError('Failed to fetch dynamically imported module')
    const event = Object.assign(new Event('vite:preloadError', { cancelable: true }), { payload })
    window.dispatchEvent(event)
    return { event, payload }
  }
  /** the same, and something that could not be drawn for want of it */
  const preloadError = (window: EventTarget) =>
    expect(cameToGrief(missed(window).payload)).toBe(true)

  it('stops nobody while there is no use for it, and is given to whoever asked', async () => {
    const { coordinator, calls, window } = setUp(() => probeFor('B'))
    coordinator.start()
    const { event } = missed(window)
    expect(event.defaultPrevented).toBe(false)
    await settled()
    expect(coordinator.getSnapshot()).toEqual({ kind: 'current' })
    expect(calls).toHaveLength(0)
    // nor does anything else that goes wrong
    expect(cameToGrief(new TypeError('something is undefined'))).toBe(false)
    expect(cameToGrief(undefined)).toBe(false)
    coordinator.stop()
  })

  it('is wanted where nobody was watching for it, as by a press that fetches what it does', async () => {
    const { coordinator, window } = setUp(() => probeFor('A'))
    coordinator.start()
    const { payload } = missed(window)
    window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: new Error('x') }))
    await settled()
    expect(coordinator.getSnapshot()).toEqual({ kind: 'current' })
    window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: payload }))
    await settled()
    expect(coordinator.getSnapshot()).toEqual({
      kind: 'reload-required',
      reason: 'asset-load-failed',
    })
    coordinator.stop()
  })

  it('is a release skew when the host serves another release', async () => {
    const { coordinator, window } = setUp(() => probeFor('B'))
    coordinator.start()
    preloadError(window)
    await settled()
    expect(coordinator.getSnapshot()).toEqual({
      kind: 'reload-required',
      reason: 'release-skew',
      latest: probeFor('B'),
    })
    coordinator.stop()
  })

  // a module that arrived and threw while it was evaluated comes this way too
  it('tells what failed, on the console and to the reporting port', async () => {
    const reported: unknown[] = []
    const dispose = installSink({
      captureException: (error) => reported.push(error),
      captureDiagnostic: () => {},
      setPage: () => {},
    })
    const { coordinator, window } = setUp(() => probeFor('A'))
    try {
      coordinator.start()
      const { payload } = missed(window)
      expect(reported).not.toContain(payload)
      cameToGrief(payload)
      await settled()
      expect(silenced[0]).toHaveBeenCalledWith(
        '[qualy] a module this page needs did not load',
        payload,
      )
      expect(reported.filter((one) => one === payload)).toHaveLength(1)
      expect(coordinator.getSnapshot()).toEqual({
        kind: 'reload-required',
        reason: 'asset-load-failed',
      })
    } finally {
      coordinator.stop()
      dispose()
    }
  })

  it('makes nothing of it while the page is being left, unless it stays after all', async () => {
    vi.useFakeTimers()
    try {
      const { coordinator, window } = setUp(() => probeFor('A'))
      coordinator.start()
      window.dispatchEvent(new Event('beforeunload'))
      const { payload } = missed(window)
      cameToGrief(payload)
      await vi.advanceTimersByTimeAsync(1_000)
      expect(coordinator.getSnapshot()).toEqual({ kind: 'current' })
      await vi.advanceTimersByTimeAsync(5_000)
      expect(coordinator.getSnapshot()).toMatchObject({ kind: 'reload-required' })
      coordinator.stop()
    } finally {
      vi.useRealTimers()
    }
  })

  it('is a loading failure when the host serves the same release', async () => {
    const { coordinator, window } = setUp(() => probeFor('A'))
    coordinator.start()
    preloadError(window)
    await settled()
    expect(coordinator.getSnapshot()).toEqual({
      kind: 'reload-required',
      reason: 'asset-load-failed',
    })
  })

  it('is a loading failure, not an update, when the host cannot be asked', async () => {
    const { coordinator, window } = setUp(() => new Error('offline'))
    coordinator.start()
    preloadError(window)
    await settled()
    expect(coordinator.getSnapshot()).toEqual({
      kind: 'reload-required',
      reason: 'asset-load-failed',
    })
  })

  it('learns it was a skew after all when the network comes back', async () => {
    let answer: ReleaseProbe | Error = new Error('offline')
    const { coordinator, window } = setUp(() => answer)
    coordinator.start()
    preloadError(window)
    await settled()
    expect(coordinator.getSnapshot().kind).toBe('reload-required')
    answer = probeFor('B')
    window.dispatchEvent(new Event('online'))
    await settled()
    expect(coordinator.getSnapshot()).toEqual({
      kind: 'reload-required',
      reason: 'release-skew',
      latest: probeFor('B'),
    })
  })
})

describe('the reader and the block', () => {
  it('does not say the same release twice once dismissed, and says a later one', async () => {
    let answer = probeFor('B')
    const { coordinator, states } = setUp(() => answer)
    await coordinator.check({ force: true })
    coordinator.dismissAvailable()
    expect(coordinator.getSnapshot()).toEqual({ kind: 'current' })
    await coordinator.check({ force: true })
    expect(coordinator.getSnapshot()).toEqual({ kind: 'current' })
    answer = probeFor('C')
    await coordinator.check({ force: true })
    expect(coordinator.getSnapshot()).toEqual({ kind: 'update-available', latest: probeFor('C') })
    expect(states).toEqual(['update-available', 'current', 'update-available'])
  })

  it('blocks on the api refusing this page, under the reason the api gave', () => {
    // three different findings, one consequence, and the reason is kept
    // because it is the difference between "somebody shipped a breaking api
    // change", "the plugin selection moved under an open tab" and "releases
    // are collected faster than tabs are closed"
    for (const [said, expected] of [
      ['protocol', 'client-protocol'],
      ['assembly', 'assembly-skew'],
      ['release', 'release-expired'],
    ] as const) {
      const { coordinator } = setUp(() => probeFor('A'))
      coordinator.notifyClientUnsupported(said)
      expect(coordinator.getSnapshot()).toEqual({ kind: 'reload-required', reason: expected })
    }
  })

  it('never softens a block on a later probe, and never reloads on its own', async () => {
    const { coordinator, reload } = setUp(() => probeFor('A'))
    coordinator.requireReload('client-protocol')
    await coordinator.check({ force: true })
    expect(coordinator.getSnapshot()).toEqual({
      kind: 'reload-required',
      reason: 'client-protocol',
    })
    coordinator.requireReload('asset-load-failed')
    expect(
      coordinator.getSnapshot().kind === 'reload-required' && coordinator.getSnapshot(),
    ).toMatchObject({
      reason: 'client-protocol',
    })
    coordinator.dismissAvailable()
    expect(coordinator.getSnapshot().kind).toBe('reload-required')
    expect(reload).not.toHaveBeenCalled()
    coordinator.reload()
    expect(reload).toHaveBeenCalledTimes(1)
  })
})

describe('between tabs', () => {
  it('tells the other tabs about a release it saw, and hears theirs', async () => {
    const channel = new FakeChannel()
    const { coordinator } = setUp(() => probeFor('B'), { channel })
    coordinator.start()
    await coordinator.check({ force: true })
    expect(channel.posted).toEqual([{ type: 'release-observed', probe: probeFor('B') }])
    const other = new FakeChannel()
    const listener = setUp(() => probeFor('A'), { channel: other })
    listener.coordinator.start()
    other.hear({ type: 'release-observed', probe: probeFor('C') })
    expect(listener.coordinator.getSnapshot()).toEqual({
      kind: 'update-available',
      latest: probeFor('C'),
    })
    // a word that is not a probe is not heard; a block stays this tab's own
    other.hear({ type: 'release-observed', probe: { releaseId: 'D' } })
    other.hear('reload now')
    expect(listener.coordinator.getSnapshot()).toEqual({
      kind: 'update-available',
      latest: probeFor('C'),
    })
    listener.coordinator.stop()
    expect(other.closed).toBe(true)
  })
})
