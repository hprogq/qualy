import {
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { RuntimeContext, type Runtime } from '../runtime-context.tsx'
import { sharedContext } from '../shared-context.ts'

// Who the reader is inside the thing currently open, as an opaque set of
// namespaced tokens ('assessment/review'). The shell that renders workspace
// navigation mounts the scope; whatever plugin owns the open workspace
// publishes the set it computed server-side; entries carrying a capability
// token render only while the set holds theirs.
//
// The unloaded state is explicit on purpose: treating "not published yet" as
// "no filtering" would flash every gated entry on arrival and then take the
// wrong ones away. Until the workspace has spoken, gated entries stay off
// the screen; ungated entries never wait.

export type WorkspaceCapabilities =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly values: ReadonlySet<string> }

interface CapabilityScope {
  readonly state: WorkspaceCapabilities
  readonly publish: (values: ReadonlySet<string> | null) => () => void
}

/**
 * What is open, whichever of its pages that is: going from one page of it to
 * another is no other workspace, and who the reader is in it stands. An address
 * nobody has placed speaks for itself.
 */
const workspaceAt = (runtime: Runtime | null, pathname: string | undefined): string | undefined => {
  const frames = pathname === undefined ? undefined : runtime?.framesOf?.(pathname)
  return frames === undefined ? pathname : `${frames.layout} ${frames.around}`
}

/**
 * What each workspace last said of each reader, for when they come back to it:
 * the rail stands as it was until it says so again. In a browser only - it is
 * written down once something is on screen.
 */
const heard = new Map<string, Extract<WorkspaceCapabilities, { status: 'ready' }>>()
const REMEMBERED = 20
const heardUnder = (workspace: string | undefined, identity: string | undefined) =>
  workspace === undefined || identity === undefined ? undefined : `${identity} ${workspace}`

const Scope = sharedContext<CapabilityScope | null>('workspace-capabilities', null)

/** mounted by the workspace shell, around both its rail and its content */
export function WorkspaceCapabilityScope({
  children,
  pathname,
  navigating = false,
}: {
  children: ReactNode
  pathname?: string
  navigating?: boolean
}) {
  const runtime = useContext(RuntimeContext)
  const initial = runtime?.initialWorkspaceCapabilities
  const identity = runtime?.manifest.identity
  const projected = useMemo<WorkspaceCapabilities>(
    () =>
      initial === undefined ? { status: 'loading' } : { status: 'ready', values: new Set(initial) },
    [initial],
  )
  const workspace = workspaceAt(runtime, pathname)
  const memory = heardUnder(workspace, identity)
  const [published, setPublished] = useState<
    | {
        workspace: string | undefined
        initial: readonly string[] | undefined
        state: WorkspaceCapabilities
      }
    | undefined
  >(() => {
    const before = initial === undefined && memory !== undefined ? heard.get(memory) : undefined
    return before && { workspace, initial, state: before }
  })
  const current =
    published?.workspace === workspace && published?.initial === initial ? published : undefined
  const received = current?.state ?? projected
  const last = useRef<{
    workspace: typeof workspace
    identity: typeof identity
    state: Extract<WorkspaceCapabilities, { status: 'ready' }>
  } | null>(null)
  useLayoutEffect(() => {
    if (received.status === 'ready') {
      last.current = { workspace, identity, state: received }
      if (memory !== undefined) {
        heard.delete(memory)
        heard.set(memory, received)
        if (heard.size > REMEMBERED) heard.delete(heard.keys().next().value!)
      }
    } else if (
      !navigating ||
      last.current?.workspace !== workspace ||
      last.current?.identity !== identity
    )
      last.current = null
  }, [received, workspace, memory, identity, navigating])
  // The next RSC document can replace the slot registry before the outgoing
  // rail unmounts. An absent projection during that hand-off is not an empty
  // grant. Keep the committed rail, never a different address or identity.
  const held = last.current
  const state =
    received.status === 'loading' &&
    initial === undefined &&
    navigating &&
    held !== null &&
    held.workspace === workspace &&
    held.identity === identity
      ? held.state
      : received
  // A live publication belongs to the workspace and server projection it was
  // read under. A new server projection replaces it immediately, even while
  // the replacement context component is still loading.
  const publish = useCallback(
    (values: ReadonlySet<string> | null) => {
      const publication = {
        workspace,
        initial,
        state:
          values === null ? { status: 'loading' as const } : { status: 'ready' as const, values },
      }
      // An equivalent live read must not invalidate the context of children
      // still hydrating. Only a different authorization result changes it.
      const repeatsProjection =
        projected.status === 'loading'
          ? values === null
          : values !== null &&
            values.size === projected.values.size &&
            [...values].every((value) => projected.values.has(value))
      // Publishing background reads must not discard visible server content
      // whose client module is still loading in a nested Suspense boundary.
      startTransition(() => setPublished(repeatsProjection ? undefined : publication))
      // Unmounting a context slot is not an authorization result. Let the
      // server projection stand until a live publisher takes over again;
      // an old publisher must not withdraw its replacement's publication.
      return () => {
        startTransition(() =>
          setPublished((before) => (before === publication ? undefined : before)),
        )
      }
    },
    [workspace, initial, projected],
  )
  const value = useMemo<CapabilityScope>(() => ({ state, publish }), [state, publish])
  return <Scope.Provider value={value}>{children}</Scope.Provider>
}

/**
 * What the open workspace has said so far. Outside any scope the answer is
 * permanently loading, which keeps gated entries off screens that have no
 * workspace to speak for them.
 */
export function useWorkspaceCapabilities(): WorkspaceCapabilities {
  const scope = useContext(Scope)
  return scope?.state ?? { status: 'loading' }
}

/**
 * Publishes the capability set of the open workspace. Null takes back what was
 * published, for a workspace that is loading again; before anything was, it has
 * nothing to take back and what the server said stands. Unmounting releases only this live publication,
 * leaving the server projection (if any) in place.
 * Called by the plugin that owns the workspace context, with values it read
 * from its own server - never computed in the browser.
 */
export function usePublishWorkspaceCapabilities(values: ReadonlySet<string> | null): void {
  const scope = useContext(Scope)
  const publish = scope?.publish
  // membership is the identity that matters; the set object may be rebuilt
  // per render by the caller
  const key = values === null ? null : [...values].sort().join(' ')
  const spoke = useRef(false)
  useEffect(() => {
    if (publish === undefined || (key === null && !spoke.current)) return
    spoke.current = key !== null
    return publish(key === null ? null : new Set(key === '' ? [] : key.split(' ')))
  }, [publish, key])
}
