import {
  SLOT_REFERENCES_MAX,
  type SlotAnswer,
  slotReferenceHref,
  type SlotSurface,
} from '@qualy/ui-contract'
import type { LoadSlotReference, SlotReference } from '@qualy/web-runtime/slot-reference'
import type { RegisteredComponent } from '@qualy/web-runtime'
import { renderedFetch } from '@qualy/web-runtime/rendered-fetch'
import { releases, webRelease } from '../release.ts'

interface Asked {
  readonly surface: SlotSurface
  readonly signal: AbortSignal
  readonly settle: (answer: SlotReference) => void
  readonly fail: (cause: unknown) => void
}

/** The items a screen asks for together go in one request, however many draw them. */
export const browserSlotLoader = (locale: string): LoadSlotReference => {
  const send = renderedFetch({
    identity: webRelease,
    locale,
    holdRefusals: false,
    onClientUnsupported: (reason) => releases.notifyClientUnsupported(reason),
  })

  const fetchAll = async (surfaces: readonly SlotSurface[], signal: AbortSignal) => {
    const href = new URL(slotReferenceHref(...surfaces), window.location.origin)
    const response = await send(new Request(href, { signal }))
    if (response.status === 404) return surfaces.map(() => ({ kind: 'denied' }) as const)
    if (response.status === 409) return surfaces.map(() => ({ kind: 'missing' }) as const)
    if (!response.ok || response.body === null) throw new Error('Could not load a slot reference')
    const { createFromReadableStream } = await import('@vitejs/plugin-rsc/browser')
    return createFromReadableStream<readonly SlotAnswer<RegisteredComponent>[]>(response.body)
  }

  const answer = async (asked: readonly Asked[]) => {
    // given up only when nobody is waiting for any of them any more
    const everybody = new AbortController()
    let waited = asked.length
    for (const { signal } of asked) {
      const left = () => {
        waited -= 1
        if (waited === 0) everybody.abort(signal.reason)
      }
      if (signal.aborted) left()
      else signal.addEventListener('abort', left, { once: true })
    }
    try {
      const answers = await fetchAll(
        asked.map(({ surface }) => surface),
        everybody.signal,
      )
      asked.forEach(({ settle }, at) => settle(answers[at] ?? { kind: 'missing' }))
    } catch (cause) {
      for (const { fail } of asked) fail(cause)
    }
  }

  let asking: Asked[] = []
  const askAll = () => {
    const all = asking
    asking = []
    for (let at = 0; at < all.length; at += SLOT_REFERENCES_MAX)
      void answer(all.slice(at, at + SLOT_REFERENCES_MAX))
  }
  return (surface, signal) =>
    new Promise((settle, fail) => {
      asking.push({ surface, signal, settle, fail })
      if (asking.length === 1) setTimeout(askAll)
    })
}
