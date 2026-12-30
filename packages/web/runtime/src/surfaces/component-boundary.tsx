import { Component, Suspense, type ComponentType, type ReactNode } from 'react'
import { surfaceLabel, type BrowserSurface } from '@qualy/ui-contract'
import { captureDiagnostic } from '@qualy/browser-observability'
import { DocumentRequest, problemNumber, reportProblem } from '../feedback/problem-number.ts'
import { cameToGrief } from '../missing-code.ts'
import { resolveSurface, type ComponentRegistry } from './registry.ts'

// One plugin component must never take down the shell. Every surface the
// manifest names — layout, page, slot item, sign-in renderer — renders inside
// this boundary, which reports the failing SURFACE and shows the caller's
// fallback instead of a blank screen or a raw stack.
//
// The surface is the address, so this resolves it too. A caller that looked
// the component up itself and passed both could pass a component belonging to
// one address under another, and the console line and the report would then
// name the wrong screen - which is the one thing they exist for.

interface BoundaryProps {
  surface: BrowserSurface
  // rendered when the component throws; a slot may choose to render nothing
  fallback: (retry: () => void, error: unknown) => ReactNode
  onError?: (error: unknown) => void
  children: ReactNode
}

interface BoundaryState {
  failed: boolean
  error?: unknown
  /** which surface failed, so a different one is not held to its answer */
  surface: string | null
}

export class PluginComponentBoundary extends Component<BoundaryProps, BoundaryState> {
  static override contextType = DocumentRequest
  declare context: string | undefined
  override state: BoundaryState = { failed: false, surface: null }

  static getDerivedStateFromError(error: unknown): Pick<BoundaryState, 'failed' | 'error'> {
    return { failed: true, error }
  }

  /**
   * A failure belongs to the surface that had it.
   *
   * The boundary outlives a route change - React keeps the instance where
   * the element type and position match - so a page that failed left this
   * latched, and the next healthy page rendered the previous one's error
   * screen with its own retry press. Compared by label rather than by
   * identity, because the surface prop is rebuilt on every render.
   */
  static getDerivedStateFromProps(
    props: BoundaryProps,
    state: BoundaryState,
  ): BoundaryState | null {
    const here = surfaceLabel(props.surface)
    if (state.failed && state.surface !== null && state.surface !== here) {
      return { failed: false, surface: null }
    }
    return state.surface === here ? null : { ...state, surface: here }
  }

  override componentDidCatch(error: unknown) {
    // which screen it was is what makes a plugin failure diagnosable at all -
    // and `page assessment/review` is a product fact, where the module path
    // it used to print was a piece of this repository's layout
    console.error(`[qualy] ${surfaceLabel(this.props.surface)} failed`, error)
    // the same fact is what a report is worth reading with: this is the one
    // seam where a component failure is already identified, so it is where it
    // gets reported rather than at each of them - under the number the reader
    // is given for it
    if (!cameToGrief(error))
      reportProblem(error, problemNumber(error, this.context), { surface: this.props.surface })
    this.props.onError?.(error)
  }

  override render() {
    if (this.state.failed) {
      return this.props.fallback(
        () => this.setState({ failed: false, surface: null }),
        this.state.error,
      )
    }
    return this.props.children
  }
}

// resolves a surface against the registry and renders it inside the boundary
// plus its own suspense; a surface the build does not carry is reported
// rather than silently skipped
export interface PluginComponentProps {
  surface: BrowserSurface
  registry: ComponentRegistry
  /**
   * What the contribution is rendered with.
   *
   * Separate from the component because React reconciles by TYPE identity: a
   * caller that closed over its arguments in a fresh arrow per render made
   * every re-render a remount, so a slot's contributions lost their state and
   * refetched. The type stays the registry's, and only these change.
   */
  props?: Record<string, unknown>
  loading: ReactNode
  /** let the enclosing server render wait for a first-frame contribution */
  waitForFirstPaint?: boolean
  fallback: (retry: () => void, error: unknown) => ReactNode
  missing: ReactNode
}

export function PluginComponent({
  surface,
  registry,
  props,
  loading,
  waitForFirstPaint = false,
  fallback,
  missing,
}: PluginComponentProps) {
  const Resolved = resolveSurface(registry, surface) as
    | ComponentType<Record<string, unknown>>
    | undefined
  if (!Resolved) {
    console.error(
      `[qualy] ${surfaceLabel(surface)} is missing from this build; ` +
        'the manifest and the browser bundle disagree',
    )
    // A deployment fact, not an exception: the manifest offered a surface
    // this build does not carry, which says the two were assembled apart.
    // Reported as a diagnostic so it keeps its own shape instead of arriving
    // as a crash with a stack that points at this line.
    captureDiagnostic('surface-missing', {
      surfaceKind: surface.kind,
      surface: surfaceLabel(surface),
    })
    return <>{missing}</>
  }
  const component = <Resolved {...(props ?? {})} />
  return (
    <PluginComponentBoundary surface={surface} fallback={fallback}>
      {waitForFirstPaint ? component : <Suspense fallback={loading}>{component}</Suspense>}
    </PluginComponentBoundary>
  )
}
