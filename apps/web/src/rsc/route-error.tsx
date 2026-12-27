'use client'
import { useEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  isRouteErrorResponse,
  Link,
  useLocation,
  useNavigate,
  useNavigation,
  useRouteError,
} from 'react-router'
import { captureException } from '@qualy/browser-observability'
import { Failure, ProblemReference, useLoadFailure } from '@qualy/web-runtime'
import { cameToGrief } from '@qualy/web-runtime/missing-code'
import { Button } from '@qualy/ui/button'
import { LoaderCircleIcon, RotateCwIcon, TriangleAlertIcon, WifiOffIcon } from 'lucide-react'
import { RenderResponseError } from '@qualy/web-runtime/render-network-error'
import { asRedraw } from '@qualy/web-runtime/redraw'
import * as messages from '@qualy/web-i18n/messages'
import { emergencyCss } from './emergency-document.ts'

const styles = stylex.create({
  container: { display: 'flex', flexDirection: 'column', flexGrow: 1, minHeight: 0, width: '100%' },
})

const browserProblemId = () =>
  'W-' +
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')

/** Router failures include loader, transport and server-render errors. */
function RouteError({ fullscreen = false }: { fullscreen?: boolean }) {
  const error = useRouteError()
  const describe = useLoadFailure()
  const location = useLocation()
  const navigate = useNavigate()
  const navigation = useNavigation()
  const failure =
    error instanceof RenderResponseError
      ? describe.of({ _tag: error.status === 500 ? 'ROUTE_FAILED' : 'SERVICE_UNAVAILABLE' })
      : isRouteErrorResponse(error)
        ? describe.of({
            _tag:
              error.status === 403
                ? 'ACCESS_DENIED'
                : error.status >= 500
                  ? 'SERVICE_UNAVAILABLE'
                  : 'ROUTE_FAILED',
          })
        : describe.of(error)
  const shown = isRouteErrorResponse(error) && error.status === 404 ? describe.missing() : failure
  const heading = useRef<HTMLHeadingElement>(null)
  const active = useRef(false)
  const mounted = useRef(false)
  const [working, setWorking] = useState(false)
  const [attempts, setAttempts] = useState(0)
  const [browserId, setBrowserId] = useState<string>()
  const recorded = useRef<{ readonly error: unknown; readonly id: string } | undefined>(undefined)
  // the server's own request id, where the server knows of the failure: the
  // response's header for a navigation, the render's digest for a document,
  // which the html carries, so the number stands before hydration as after
  const digest = (error as { digest?: unknown } | null)?.digest
  const requestId =
    error instanceof RenderResponseError
      ? error.requestId
      : typeof digest === 'string' && /^[0-9a-f-]{8,64}$/i.test(digest)
        ? digest
        : undefined
  useEffect(() => {
    // for want of its code: the whole page cannot go on, and says so itself
    if (cameToGrief(error)) return
    if (!shown.retryable) return
    const id =
      requestId ??
      (recorded.current?.error === error ? recorded.current?.id : undefined) ??
      browserProblemId()
    recorded.current = { error, id }
    if (requestId === undefined) setBrowserId(id)
    captureException(error, { problemId: id })
  }, [error, requestId, shown.retryable])
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    if (fullscreen) heading.current?.focus({ preventScroll: true })
  }, [fullscreen])
  const reference = shown.retryable ? (requestId ?? browserId) : undefined
  const retrying = working || navigation.state !== 'idle'
  const retry = () => {
    if (active.current || retrying) return
    active.current = true
    setWorking(true)
    const dwell = new Promise<void>((resolve) => setTimeout(resolve, 350))
    void Promise.allSettled([
      dwell,
      asRedraw(() =>
        navigate(location, {
          replace: true,
          state: location.state,
          preventScrollReset: true,
        }),
      ),
    ]).then(() => {
      active.current = false
      if (mounted.current) {
        setWorking(false)
        // If this boundary still stands, the retry did not recover it.
        setAttempts((count) => count + 1)
      }
    })
  }
  if (fullscreen) {
    const Mark = shown.kind === 'offline' ? WifiOffIcon : TriangleAlertIcon
    return (
      <main data-testid="route-error" data-qualy-emergency="">
        <title>{`${shown.title} - Qualy`}</title>
        <style>{emergencyCss}</style>
        <div data-slot="resource-state" data-state={shown.kind}>
          <Mark aria-hidden data-emergency-mark="" width={36} height={36} strokeWidth={1.5} />
          <h1 ref={heading} tabIndex={-1}>
            {shown.title}
          </h1>
          <p>{shown.description}</p>
          <div data-emergency-actions="">
            {shown.retryable && (
              <button
                type="button"
                aria-busy={retrying || undefined}
                aria-disabled={retrying || undefined}
                data-emergency-primary=""
                data-retry-shake={attempts > 0 && !retrying ? attempts % 2 : undefined}
                onClick={retry}
              >
                {retrying ? (
                  <LoaderCircleIcon aria-hidden width={16} height={16} />
                ) : (
                  <RotateCwIcon aria-hidden width={16} height={16} />
                )}
                {messages.action_retry()}
              </button>
            )}
            <Link to="/" data-emergency-primary={shown.retryable ? undefined : ''}>
              {messages.action_goHome()}
            </Link>
          </div>
        </div>
        {/* at the foot of the screen, where the product's own state puts it */}
        {reference !== undefined && <ProblemReference id={reference} />}
      </main>
    )
  }
  return (
    <div data-testid="route-error" {...stylex.props(styles.container)}>
      <title>{`${shown.title} - Qualy`}</title>
      <Failure
        {...shown}
        retrying={retrying}
        detail={reference === undefined ? undefined : <ProblemReference id={reference} />}
        {...(shown.retryable ? { onRetry: retry } : {})}
        actions={[
          <Button key="home" asChild variant={shown.retryable ? 'outline' : 'default'}>
            <Link to="/">{messages.action_goHome()}</Link>
          </Button>,
        ]}
      />
    </div>
  )
}

/** No runtime or plugin surface needs to have loaded for this boundary. */
export function DocumentError() {
  return <RouteError fullscreen />
}

export function PageError() {
  return <RouteError />
}

export function LayoutError() {
  return <RouteError fullscreen />
}
