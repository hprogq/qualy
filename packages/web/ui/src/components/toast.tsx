'use client'

import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react'
import type { ExternalToast } from 'sonner'
import { Portal } from './portal.tsx'

// What just happened, said where the eye already is.
//
// A write that changes a list somewhere else on the page - a person added, a
// unit imported, a permission withheld - leaves nothing behind that says it
// worked; the reader is left comparing the list to their memory of it. This
// says it once, briefly, and gets out of the way.
//
// The words never come from here: every caller formats its own, because this
// package holds no copy.
//
// No page opens with a toast, so what draws them is not among what a page
// waits for: it is fetched once the page is there and has nothing else to do,
// or by the first toast if that comes sooner.

type Stack = typeof import('./toast-stack.tsx')

let stack: Stack | undefined
let coming: Promise<void> | undefined
const told = new Set<() => void>()

type Kind = 'success' | 'error' | 'info' | 'message'
type Id = string | number

/** what was said before there was anything to say it with, in its order */
const waiting = new Map<Id, (here: Stack) => void>()

const fetchStack = (): Promise<void> =>
  (coming ??= import('./toast-stack.tsx').then(
    (here) => {
      stack = here
      for (const say of waiting.values()) say(here)
      waiting.clear()
      for (const tell of told) tell()
    },
    (failed: unknown) => {
      // asked for again by the next one
      coming = undefined
      throw failed
    },
  ))

const subscribe = (tell: () => void) => {
  told.add(tell)
  return () => told.delete(tell)
}

let given = 0

const raise =
  (kind: Kind) =>
  (words: ReactNode, options?: ExternalToast): Id => {
    // known to whoever raised it before there is anything to draw it with
    const id = options?.id ?? `toast-${String((given += 1))}`
    const say = (here: Stack) => void here.toast[kind](words, { ...options, id })
    if (stack !== undefined) say(stack)
    else {
      waiting.set(id, say)
      void fetchStack()
    }
    return id
  }

export const toast = Object.assign(raise('message'), {
  success: raise('success'),
  error: raise('error'),
  info: raise('info'),
  message: raise('message'),
  /** takes one away, or all of them; one that was not said yet is not said */
  dismiss: (id?: Id): void => {
    if (id === undefined) waiting.clear()
    else waiting.delete(id)
    stack?.toast.dismiss(id)
  },
})

export function Toaster() {
  // Into a portal container of its own, not into the page.
  //
  // While a modal is up every body child WITHOUT `data-portal` is made inert
  // and aria-hidden, and the toaster rendered wherever it was mounted - inside
  // the application root, which is page. So a toast raised while a dialog
  // stayed open painted on screen inside a hidden subtree and was announced to
  // nobody. That is not a corner: several dialogs deliberately stay open on
  // failure and use `toast.error(formatError(...))` as their ONLY way of
  // saying the write did not happen.
  const [into, setInto] = useState<HTMLElement | null>(null)
  useEffect(() => {
    const host = document.createElement('div')
    host.setAttribute('data-portal', '')
    host.setAttribute('data-slot', 'toaster')
    document.body.append(host)
    setInto(host)
    return () => host.remove()
  }, [])
  const here = useSyncExternalStore(
    subscribe,
    () => stack,
    () => undefined,
  )
  useEffect(() => {
    if (here !== undefined) return
    const given = new AbortController()
    // nobody waits for it yet: with the network gone, it is fetched when that is back
    const go = () =>
      void fetchStack().catch(() =>
        window.addEventListener('online', go, { once: true, signal: given.signal }),
      )
    // no idle callback in some browsers: a moment after everything else, then
    if (typeof window.requestIdleCallback !== 'function') {
      const later = window.setTimeout(go, 1500)
      given.signal.addEventListener('abort', () => window.clearTimeout(later))
    } else {
      const idle = window.requestIdleCallback(go, { timeout: 4000 })
      given.signal.addEventListener('abort', () => window.cancelIdleCallback(idle))
    }
    return () => given.abort()
  }, [here])
  if (here === undefined) return null
  const Drawn = here.ToastStack
  return (
    <Portal into={into}>
      <Drawn />
    </Portal>
  )
}
