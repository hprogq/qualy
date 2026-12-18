import { useCallback, useMemo, type ReactNode } from 'react'
import { Link } from 'react-router'
import { RotateCwIcon } from 'lucide-react'
import type { NamespacedId } from '@qualy/ui-contract'
import { Button } from '@qualy/ui/button'
import { Spinner } from '@qualy/ui/spinner'
import {
  ResourceState,
  type ResourceFailure,
  type ResourceStateKind,
} from '@qualy/ui/resource-state'

import { usePageHref } from '../runtime-context.tsx'
import type { PageHrefOptions } from '../routing/pages.ts'
import { loadFailureKind, retryHelps, subjectFailureKind } from './failure-kind.ts'
import { problemReferenceOf } from './problem-reference.ts'
import { ProblemReference } from './ProblemReference.tsx'
import { RenderResponseError } from '../routing/render-network-error.ts'
import { useClaimDocumentTitle } from '../document/document-title.tsx'
import * as commonMessages from '@qualy/web-i18n/messages'

// A reading that failed, worded for the reader and drawn as a state (see
// failure-kind.ts for how it is told apart). The generic words say what
// happened to "this"; an owner that knows the noun - a batch, a person -
// says its own heading instead, and keeps the generic sentence under it
// unless it has a better one.

export interface LoadFailureOptions {
  /** the codes that mean the thing being read is not there, as its owner declares them */
  readonly missing?: readonly string[]
  /** the owner's own words, by kind; whatever it leaves out stays generic */
  readonly copy?: Partial<
    Record<ResourceStateKind, { readonly title?: string; readonly description?: string }>
  >
}

const words = {
  missing: [commonMessages.load_missingTitle, commonMessages.load_missingHint],
  denied: [commonMessages.load_deniedTitle, commonMessages.load_deniedHint],
  offline: [commonMessages.load_offlineTitle, commonMessages.load_offlineHint],
  unavailable: [commonMessages.load_unavailableTitle, commonMessages.load_unavailableHint],
  failed: [commonMessages.load_failedTitle, commonMessages.load_failedHint],
} as const

export interface LoadFailureWords {
  /** a reading that failed, classified and worded */
  readonly of: (error: unknown, options?: LoadFailureOptions) => ResourceFailure
  /** the thing is not there, known without asking: an address that names nothing */
  readonly missing: (options?: LoadFailureOptions) => ResourceFailure
  /**
   * The failure of the reading a screen is about, or null while the screen
   * still has something to show (see `subjectFailureKind`).
   */
  readonly subject: (
    query: { readonly data: unknown; readonly error: unknown; readonly isError: boolean },
    options?: LoadFailureOptions,
  ) => ResourceFailure | null
}

/**
 * Words for a reading that failed, in the reader's language: pass the
 * result to `AsyncSection`'s `error` for one pane, or to `LoadFailure` for
 * a whole page.
 */
export function useLoadFailure(): LoadFailureWords {
  const worded = useCallback(
    (kind: ResourceStateKind, options?: LoadFailureOptions, error?: unknown): ResourceFailure => {
      const [title, description] = words[kind]
      const own = options?.copy?.[kind]
      const reference = SERVER_SIDE.has(kind) ? referenceOf(error) : undefined
      return {
        kind,
        title: own?.title ?? title(),
        description: own?.description ?? description(),
        retryable: retryHelps(kind),
        ...(reference === undefined ? {} : { detail: <ProblemReference id={reference} /> }),
      }
    },
    [],
  )
  return useMemo(
    () => ({
      of: (error, options) => worded(loadFailureKind(error, options?.missing), options, error),
      missing: (options) => worded('missing', options),
      subject: (query, options) => {
        const kind = subjectFailureKind(query, options?.missing)
        return kind === null ? null : worded(kind, options, query.error)
      },
    }),
    [worded],
  )
}

/**
 * The failures that happened on the server's side, which the server's log
 * files under a request id worth quoting. Not there, not the reader's, or no
 * connection at all are answers the reader can act on themselves.
 */
const SERVER_SIDE: ReadonlySet<ResourceStateKind> = new Set(['failed', 'unavailable'])

/** the server's request id for a failure, wherever the failure kept it */
const referenceOf = (error: unknown): string | undefined =>
  error instanceof RenderResponseError ? error.requestId : problemReferenceOf(error)

/** what no manifest names, for the hook that must be asked whether or not there is a way back */
const NO_PAGE = 'none/none' as NamespacedId

/** a way out of a failed page, named by the page it leads to */
export interface LoadFailureWayBack extends PageHrefOptions {
  readonly page: NamespacedId
  readonly label: string
}

/**
 * A failed reading drawn as a state: the heading, the sentence, and the
 * ways out - asking again when that can help, and back to where the reader
 * came from when the owner names it. A way back to a page the reader cannot
 * open is left out rather than drawn as a dead link. At page size the
 * heading also names the browser tab while it stands.
 */
export function LoadFailure({
  failure,
  onRetry,
  retrying = false,
  back,
  size = 'page',
  headingLevel,
  extra,
}: {
  failure: ResourceFailure
  onRetry?: () => void
  /** a retry is on its way: the button says so rather than taking a second press */
  retrying?: boolean
  back?: LoadFailureWayBack
  size?: 'page' | 'section'
  /**
   * A section's heading rank, when what it stands on cannot say: one under
   * that surface's title is the default - 2 on the page's own ground, 3 in a
   * dialog or a sheet - and a card with a title of its own is told 3 here. A
   * page is always 1.
   */
  headingLevel?: 2 | 3 | 4
  /** anything else worth offering, after the ways out */
  extra?: ReactNode
}) {
  useClaimDocumentTitle(size === 'page' ? failure.title : null)
  const backHref = usePageHref(back?.page ?? NO_PAGE, back)
  const retry = failure.retryable && onRetry !== undefined
  const buttonSize = size === 'page' ? 'default' : 'sm'
  const actions: ReactNode[] = []
  if (retry) {
    actions.push(
      <Button
        key="retry"
        size={buttonSize}
        // refused rather than disabled: a disabled button lets go of the
        // focus it holds, and a keyboard lands at the top of the page
        aria-disabled={retrying || undefined}
        aria-busy={retrying || undefined}
        onClick={() => {
          if (!retrying) onRetry?.()
        }}
      >
        {retrying ? <Spinner aria-hidden /> : <RotateCwIcon aria-hidden />}
        {commonMessages.action_retry()}
      </Button>,
    )
  }
  if (back !== undefined && backHref !== undefined) {
    actions.push(
      <Button key="back" asChild size={buttonSize} variant={retry ? 'outline' : 'default'}>
        <Link to={backHref} data-way-back="">
          {back.label}
        </Link>
      </Button>,
    )
  }
  if (extra !== undefined) actions.push(extra)
  return (
    <ResourceState
      kind={failure.kind}
      title={failure.title}
      description={failure.description}
      size={size}
      {...(size === 'section' && headingLevel !== undefined ? { headingLevel } : {})}
      actions={actions}
      detail={failure.detail}
    />
  )
}
