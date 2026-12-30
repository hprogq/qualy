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
import { Failure, ProblemOf, useLoadFailure } from '@qualy/web-runtime'
import { LoaderCircleIcon, RotateCwIcon, TriangleAlertIcon, WifiOffIcon } from 'lucide-react'
import { RenderResponseError } from '@qualy/web-runtime/render-network-error'
import { asRedraw } from '@qualy/web-runtime/redraw'
import * as messages from '@qualy/web-i18n/messages'
import { HomeLink, useWayHome } from '../way-home.tsx'
import { emergencyCss } from './emergency-document.ts'

const styles = stylex.create({
  container: { display: 'flex', flexDirection: 'column', flexGrow: 1, minHeight: 0, width: '100%' },
})

/** what the host tells the page of a failure: where home is, for whoever is recognised */
export interface RouteErrorProps {
  readonly homePath?: string | undefined
}

/** Router failures include loader, transport and server-render errors. */
function RouteError({ fullscreen = false, homePath }: RouteErrorProps & { fullscreen?: boolean }) {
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
  const home = useWayHome(homePath)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    if (fullscreen) heading.current?.focus({ preventScroll: true })
  }, [fullscreen])
  // a lost connection is the reader's own to mend, and has no number to quote
  const numbered = shown.retryable && shown.kind !== 'offline'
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
            {home !== undefined && (
              <Link to={home} data-emergency-primary={shown.retryable ? undefined : ''}>
                {messages.action_goHome()}
              </Link>
            )}
          </div>
        </div>
        {/* at the foot of the screen, where the product's own state puts it */}
        {numbered && <ProblemOf error={error} />}
      </main>
    )
  }
  return (
    <div data-testid="route-error" {...stylex.props(styles.container)}>
      <title>{`${shown.title} - Qualy`}</title>
      <Failure
        {...shown}
        retrying={retrying}
        detail={numbered ? <ProblemOf error={error} /> : undefined}
        {...(shown.retryable ? { onRetry: retry } : {})}
        actions={
          home === undefined ? [] : [<HomeLink key="home" to={home} primary={!shown.retryable} />]
        }
      />
    </div>
  )
}

/** No runtime or plugin surface needs to have loaded for this boundary. */
export function DocumentError(props: RouteErrorProps) {
  return <RouteError {...props} fullscreen />
}

export function PageError(props: RouteErrorProps) {
  return <RouteError {...props} />
}

export function LayoutError(props: RouteErrorProps) {
  return <RouteError {...props} fullscreen />
}
