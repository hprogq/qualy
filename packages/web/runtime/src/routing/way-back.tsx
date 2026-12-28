'use client'

import { type MouseEvent, type ReactNode, useCallback, useMemo, useRef } from 'react'
import { Link, useNavigate } from 'react-router'
import type { NamespacedId } from '@qualy/ui-contract'
import { usePageHref } from '../runtime-context.tsx'
import { stepBefore } from './trail.ts'

// The way back from what a page in the hand was opened from.
//
// What is opened from a list there is a page over that list. Opened by a press it is
// a step in the history of the browser, and back is the step before it, by the key of
// the page as by the browser's own. Opened by a link from somewhere else it has some
// other page behind it: back is then a link to the list, and takes its place.

const isElsewhere = (event: MouseEvent<HTMLElement>) =>
  event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button > 0

/** draws a link back, handed what is written on it: the first line of a page in the hand (`FolioBack`) */
export type BackLink = (key: {
  readonly className: string
  readonly children: ReactNode
}) => ReactNode

/**
 * A link back to `href`. Where the step before this one is on the same page, and is
 * what the reader would go back to (`isIt`), it is gone back to instead, as they left
 * it, and the link is not followed.
 */
export const useBackTo = (
  href: string,
  label: string,
  isIt: (before: URL) => boolean = () => true,
): BackLink => {
  const navigate = useNavigate()
  const asked = useRef(isIt)
  asked.current = isIt
  const back = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      const step = stepBefore()
      if (step === undefined || isElsewhere(event)) return
      const before = new URL(step, window.location.origin)
      if (before.pathname !== new URL(href, window.location.origin).pathname) return
      if (!asked.current(before)) return
      event.preventDefault()
      void navigate(-1)
    },
    [href, navigate],
  )
  return useMemo(
    () => (key) => (
      <Link
        to={href}
        replace
        aria-label={label}
        data-testid="to-contents"
        onClick={back}
        {...key}
      />
    ),
    [back, href, label],
  )
}

/** the same to a page by its id, as it stands with `search` in its address */
export const useWayBack = ({
  page,
  search,
  by = [],
  isIt,
  label,
}: {
  page: NamespacedId
  search?: Readonly<Record<string, string>>
  /** the words of the address that say what is open on the page: where it leads, none of them does */
  by?: readonly string[]
  /** or whether an address of the page is one the reader would go back to */
  isIt?: (before: URL) => boolean
  /** where it leads, for a reader who sees an arrow and nothing else */
  label: string
}): BackLink =>
  useBackTo(
    usePageHref(page, search === undefined ? {} : { search }) ?? '/',
    label,
    isIt ?? ((before) => by.every((word) => (before.searchParams.get(word) ?? '') === '')),
  )
