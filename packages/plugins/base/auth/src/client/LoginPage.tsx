'use client'

import * as stylex from '@stylexjs/stylex'
import { CircleCheckIcon, LockIcon, WifiOffIcon } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import type { LoginMethod } from '@qualy/auth-contract/login'
import { Skeleton } from '@qualy/ui/skeleton'
import { Spinner } from '@qualy/ui/spinner'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  announceSignedIn,
  listenForWaitingPage,
  prepareDocumentEntrance,
  SESSION_RESUME_PARAM,
  type SessionDestination,
  sessionDestinationHref,
  useApi,
  useApiQuery,
  useHydrating,
  useManifest,
  useRunApi,
  useSessionTransition,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { authApi } from './api.ts'
import { AllMethods } from './sign-in/AllMethods.tsx'
import { AuthShell, Ring } from './sign-in/AuthShell.tsx'
import { Home } from './sign-in/Home.tsx'
import { MethodRenderer, UnreadWaysIn } from './sign-in/MethodRenderer.tsx'
import { SharedDeviceChoice } from './sign-in/SharedDevice.tsx'
import { gapped } from './sign-in/gapped.ts'
import { lastUsed, markUsed } from './sign-in/last-used.ts'
import { DEPTH, EASE, type RenderedSignIn, type View } from './sign-in/model.ts'
import { pageStyles } from './sign-in/page-styles.ts'
import { BackButton, Block } from './sign-in/parts.tsx'
import { returnPathFrom, startHref } from './sign-in/return-path.ts'

// asked for by the one sign-in in many that ends in it
const Renewal = lazy(() => import('./sign-in/Renewal.tsx'))

// The sign-in page: which workspace this is, and the ways into it.
//
// The ways a tenant lists in full come first, as one column of equals - the
// page does not pick one for the visitor unless the tenant recommended it -
// and the rest are tiles under them, a row of six at most, the sixth opening
// all of them. Choosing a way that draws its own form (a password) opens it
// in the same column; one that goes elsewhere says so while the browser
// leaves. Every one of those is a state of /login, so the browser's back
// button walks them.

const styles = stylex.create({
  tenant: { fontSize: 13.5, fontWeight: 500, color: tokens.mutedForeground },
  title: {
    margin: 0,
    marginTop: 6,
    fontSize: 28,
    fontWeight: 600,
    letterSpacing: '-0.025em',
    lineHeight: 1.2,
  },
  titleAlone: { marginTop: 0 },
  eyebrow: { fontSize: 13.5, fontWeight: 500, color: tokens.mutedForeground },
  eyebrowTitle: { marginTop: 6 },
  // the page's own shape while its ways in are on their way
  boneLine: { height: 14, width: 88, borderRadius: 4 },
  boneSub: { height: 14, width: 150, marginTop: 14, borderRadius: 4 },
  boneKey: { height: 50, borderRadius: 12 },
  boneTiles: { display: 'flex', justifyContent: 'center', gap: 10, marginTop: 50 },
  boneTile: { width: 44, height: 44, borderRadius: 12 },
  going: {
    position: 'absolute',
    inset: 0,
    pointerEvents: 'auto',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    backgroundColor: `color-mix(in oklab, ${tokens.background} 88%, transparent)`,
    backdropFilter: 'blur(4px)',
  },
  goingWords: { fontSize: 14.5, fontWeight: 500 },
  stay: {
    paddingBlock: 4,
    paddingInline: 8,
    borderWidth: 0,
    borderRadius: 8,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    fontFamily: 'inherit',
    fontSize: 13,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    cursor: 'pointer',
  },
})

/** what the address says went wrong, read only when it is shaped like a code */
const failureFrom = (params: URLSearchParams) => {
  const code = params.get('error')
  if (code === null || !/^[A-Z][A-Z0-9_]{2,63}$/.test(code)) return undefined
  const retryAfter = Number(params.get('retryAfter'))
  return {
    _tag: code,
    retryAfterSeconds: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 60,
  }
}

/**
 * How long a sign-in opened for a waiting page waits for that page to say it
 * carried on; it asks the server once, so this is far more than it needs.
 */
const RESUME_ANSWER_MS = 3_000

export default function LoginPage({ rendered }: { rendered?: RenderedSignIn } = {}) {
  const hydrating = useHydrating()
  const api = useApi(authApi)
  const query = useApiQuery(authApi)
  // whether anybody is signed in is this page's question, and a refusal is
  // its answer - never a lost session for the recovery to hold
  const probe = useRunApi({ recoverSession: false })
  const navigate = useNavigate()
  const manifest = useManifest()
  const locale = useLocale()
  const startSession = useSessionTransition()
  const [params, setParams] = useSearchParams()
  const still = useReducedMotion() === true
  // Drawn by a server that could not read the ways in: none of their
  // renderers came with the page, so the page does not read the list for
  // itself and draw ways in it cannot open (UnreadWaysIn).
  const unrendered = rendered !== undefined && rendered.context === undefined
  const context = useQuery({
    ...query.auth.listLoginMethods.queryOptions(),
    ...(rendered?.context === undefined ? {} : { initialData: rendered.context }),
    enabled: !unrendered,
  })
  // somebody already signed in has nothing to do here: one browser holds one
  // session, and signing in again would replace it without a word. Asked
  // afresh rather than from the cached identity, which can outlive a session
  // by its stale time and would bounce an expired reader between here and home.
  const present = useQuery({
    queryKey: query.auth.getSession.key(),
    queryFn: () => probe(api.auth.getSession()),
    retry: false,
    refetchOnMount: 'always',
  })
  // decided by the read this visit made, never by a cached answer alone:
  // the page's own once it has asked, until then the one the server asked
  // in the same request that drew it
  const decided = present.isFetchedAfterMount || rendered?.signedIn !== undefined
  const signedIn = present.isFetchedAfterMount ? present.isSuccess : rendered?.signedIn === true
  // where the visitor was when they were sent here to sign in: an address
  // inside this application and not this page itself, or nowhere
  const { pathname: here, key: visit } = useLocation()
  const next = returnPathFrom(params, here)
  const destination: SessionDestination =
    next === undefined ? { kind: 'home' } : { kind: 'return-path', path: next }
  // Opened by a page whose session was lost while its reader was on it
  // (@qualy/web-runtime session recovery): this tab is only for signing in.
  // Once somebody is, it tells the page waiting in the other tab and closes
  // when that page says it carried on, or says it can be closed where the
  // browser keeps it open - the reader's work is over there, not here. When
  // no page carried on - the one that waited is gone, or belonged to
  // somebody else - the visit ends as any sign-in does.
  const resume = params.get(SESSION_RESUME_PARAM) === '1'
  // the page that waited said it carried on
  const [resumed, setResumed] = useState(false)
  // Whether a page is waiting at all, asked as this tab opens. A sign-in
  // address can be opened, shared or bookmarked with nobody waiting; asked
  // only on signing in, the answer was three seconds of silence before the
  // sign-in went on as any other.
  const waitingPage = useRef<ReturnType<typeof listenForWaitingPage>>(undefined)
  useEffect(() => {
    if (!resume) return
    const listening = listenForWaitingPage()
    waitingPage.current = listening
    return () => {
      listening.close()
      if (waitingPage.current === listening) waitingPage.current = undefined
    }
  }, [resume])
  // the ending is decided once; the manifest changing under it is not a second sign-in
  const ended = useRef(false)
  // Signed in here, and on the way in. The form that did it stays as it is
  // until the next page takes its place: the session read it asks again on
  // the way answers as signed in, which is not a visitor already signed in,
  // and is neither a reason to show the waiting skeleton nor to set off a
  // second change of identity.
  const [entering, setEntering] = useState(false)
  useEffect(() => {
    if (!signedIn || ended.current) return
    const to: SessionDestination =
      next === undefined ? { kind: 'home' } : { kind: 'return-path', path: next }
    if (resume) {
      ended.current = true
      const listening = waitingPage.current
      void (async () => {
        // nobody waiting: the visit ends as any sign-in does, at once
        if (listening !== undefined && (await listening.known()) === 'absent') {
          void startSession({ destination: to })
          return
        }
        const answer = await announceSignedIn(RESUME_ANSWER_MS)
        if (answer === 'unanswered' || answer === 'switched') {
          void startSession({ destination: to })
          return
        }
        setResumed(true)
        window.close()
      })()
      return
    }
    // Signed in, under a manifest that may still be a visitor's: signed in
    // for a waiting page, or in another tab. Routed under it, home is this
    // very page, which found somebody signed in and sent them home again -
    // a loop that ran until the tab gave up. So the move is made as the
    // identity the session now is.
    ended.current = true
    if (manifest.viewer !== 'authenticated') {
      void startSession({ destination: to })
      return
    }
    void navigate(sessionDestinationHref(to, manifest.pages), { replace: true })
  }, [signedIn, resume, next, navigate, manifest.pages, manifest.viewer, startSession])
  const failed = failureFrom(params)
  const [leaving, setLeaving] = useState<LoginMethod | null>(null)
  // read once: the mark says where this visit came in last time, not a moment ago
  const [lastWay] = useState(() => (hydrating ? (rendered?.recentMethod ?? null) : lastUsed()))

  // a page restored from the back-forward cache is not still leaving
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) setLeaving(null)
    }
    window.addEventListener('pageshow', restored)
    return () => window.removeEventListener('pageshow', restored)
  }, [])

  const methods = context.data?.methods ?? []
  const demoAccounts = context.data?.demoAccounts ?? []
  const passwordMethod = methods.find(
    (method) => method.mode === 'component' && method.type === 'local',
  )
  const chosen = methods.find(
    (method) => method.mode === 'component' && method.code === params.get('method'),
  )
  // What the form came to when its password was one set for a single sign-in.
  // It belongs to the state of the page it was typed in: going back, or
  // anywhere else, leaves it behind.
  const [renewal, setRenewal] = useState<{ ticket: string; visit: string } | null>(null)
  const renewing = chosen !== undefined && renewal?.visit === visit ? renewal.ticket : undefined
  const view: View =
    renewing !== undefined
      ? 'renewal'
      : chosen !== undefined
        ? 'method'
        : params.get('view') === 'more'
          ? 'more'
          : 'home'

  // which way the column slides: deeper forwards, shallower back
  const last = useRef<View>(view)
  const direction = DEPTH[view] >= DEPTH[last.current] ? 1 : -1
  useEffect(() => {
    last.current = view
  }, [view])

  /** a new state of the page, as an entry in the browser's history; the way back comes along */
  // what the visit is for travels with every view of it: where to go after,
  // or the page waiting in another tab
  const go = (state: Record<string, string>) =>
    setParams({
      ...state,
      ...(next === undefined ? {} : { next }),
      ...(resume ? { [SESSION_RESUME_PARAM]: '1' } : {}),
    })

  const choose = (method: LoginMethod, from: View) => {
    if (method.mode === 'redirect') {
      // taken, as far as this page can know: how it ends is decided elsewhere
      markUsed(method.code)
      // a document navigation by design: the start route answers with a
      // redirect to the other side. The page says where it is going while
      // the browser gets there.
      setLeaving(method)
      // the way back travels with the flow, which returns there once the
      // other side has vouched for them - to this page again when it is
      // signing in for a waiting one, so it ends here the same way
      const returnTo = resume ? `${here}?${SESSION_RESUME_PARAM}=1` : next
      window.requestAnimationFrame(() => {
        prepareDocumentEntrance()
        window.location.assign(startHref(method.href, returnTo))
      })
      return
    }
    go({ method: method.code, ...(from === 'more' ? { from: 'more' } : {}) })
  }

  const onAuthenticated = () => {
    if (chosen !== undefined) markUsed(chosen.code)
    // Signing in for a waiting page: asked again, and the ending above
    // follows. The form stays as it is meanwhile, as it does for any sign-in:
    // a page that waits answers within a request, and the answer is what
    // takes its place.
    if (resume) {
      setEntering(true)
      void present.refetch()
      return
    }
    ended.current = true
    setEntering(true)
    // a new identity must not inherit the previous one's cache
    void startSession({ destination })
  }

  const header = (
    <>
      {context.data?.tenant != null && (
        <span data-testid="sign-in-tenant" {...stylex.props(styles.tenant)}>
          {context.data.tenant.name}
        </span>
      )}
      <h1 {...stylex.props(styles.title, context.data?.tenant == null && styles.titleAlone)}>
        {m.login_title()}
      </h1>
    </>
  )

  // the page while it waits to know who is here and which ways in there are
  const waiting = (
    <div data-testid="sign-in-waiting" aria-busy {...stylex.props(pageStyles.panel)}>
      <Skeleton className={stylex.props(styles.boneLine).className} />
      <h1 {...stylex.props(styles.title)}>{m.login_title()}</h1>
      <Skeleton className={stylex.props(styles.boneSub).className} />
      <div {...stylex.props(pageStyles.primaries)}>
        {[0, 1, 2].map((key) => (
          <Skeleton key={key} className={stylex.props(styles.boneKey).className} />
        ))}
      </div>
      <div {...stylex.props(styles.boneTiles)}>
        {[0, 1, 2, 3, 4].map((key) => (
          <Skeleton key={key} className={stylex.props(styles.boneTile).className} />
        ))}
      </div>
    </div>
  )
  const panel = (() => {
    // signed in for the page waiting in the other tab, which carries on now;
    // this tab closes itself where the browser lets it
    if (resume && signedIn && resumed) {
      return (
        <div {...stylex.props(pageStyles.panel)}>
          {header}
          <Block
            testId="sign-in-resumed"
            icon={<CircleCheckIcon size={18} color="currentColor" />}
            title={m.login_resumedTitle()}
            body={m.login_resumedHint()}
          />
        </div>
      )
    }
    // the server could not say which ways in this workspace has
    if (unrendered) return <UnreadWaysIn header={header} waiting={waiting} />
    // the form waits until it is known nobody is signed in
    if (!entering && (context.isPending || !decided || signedIn)) {
      return waiting
    }
    if (context.isError) {
      return (
        <div {...stylex.props(pageStyles.panel)}>
          {header}
          <Block
            testId="sign-in-unavailable"
            icon={<WifiOffIcon size={18} color="currentColor" />}
            tone="danger"
            title={m.login_methodsFailed()}
            body={m.login_methodsFailedHint()}
            action={
              <button
                type="button"
                {...stylex.props(pageStyles.retry)}
                disabled={context.isFetching}
                onClick={() => void context.refetch()}
              >
                {commonMessages.action_retry()}
              </button>
            }
          />
        </div>
      )
    }
    if (methods.length === 0) {
      return (
        <div {...stylex.props(pageStyles.panel)}>
          {header}
          <Block
            testId="sign-in-empty"
            icon={<LockIcon size={18} />}
            title={m.login_noMethodsTitle()}
            body={m.login_noMethods()}
          />
        </div>
      )
    }
    if (renewing !== undefined) {
      return (
        <Suspense fallback={<Spinner aria-label={commonMessages.state_loading()} />}>
          <Renewal
            ticket={renewing}
            rule={context.data?.passwordRule ?? null}
            onBack={() => setRenewal(null)}
            onAuthenticated={onAuthenticated}
          />
        </Suspense>
      )
    }
    if (view === 'method' && chosen !== undefined && chosen.mode === 'component') {
      return (
        <div {...stylex.props(pageStyles.panel)}>
          <BackButton
            label={m.login_otherMethods()}
            onClick={() => go(params.get('from') === 'more' ? { view: 'more' } : {})}
          />
          {/* the workspace small and the way in large, as on the first view */}
          {context.data?.tenant != null && (
            <span {...stylex.props(styles.eyebrow)} style={{ marginTop: 20 }}>
              {context.data.tenant.name}
            </span>
          )}
          <h1
            {...stylex.props(
              pageStyles.subTitle,
              context.data?.tenant != null && styles.eyebrowTitle,
            )}
          >
            {m.login_signInWith({ name: gapped(chosen.name, locale) })}
          </h1>
          <MethodRenderer
            method={chosen}
            onAuthenticated={onAuthenticated}
            onRenewal={(ticket) => setRenewal({ ticket, visit })}
            prefill={demoAccounts[Number(params.get('demo') ?? -1)]}
          />
        </div>
      )
    }
    if (view === 'more') {
      return (
        <AllMethods
          last={lastWay}
          methods={methods.filter((method) => method.prominence === 'secondary')}
          onBack={() => go({})}
          onChoose={(method) => choose(method, 'more')}
        />
      )
    }
    return (
      <Home
        last={lastWay}
        header={header}
        methods={methods}
        failed={failed}
        failureMessages={context.data?.failureMessages}
        onDismiss={() => {
          const next = new URLSearchParams(params)
          next.delete('error')
          next.delete('retryAfter')
          setParams(next, { replace: true })
        }}
        onChoose={(method) => choose(method, 'home')}
        onMore={() => go({ view: 'more' })}
        demoAccounts={passwordMethod === undefined ? [] : demoAccounts}
        onDemo={(index) =>
          passwordMethod !== undefined && go({ method: passwordMethod.code, demo: String(index) })
        }
      />
    )
  })()

  // asked once for the whole visit, whichever way in is taken, and only while
  // there are ways in to take; it stays with the form on the way in
  const choosing =
    entering ||
    (!context.isPending && decided && !signedIn && context.isSuccess && methods.length > 0)

  return (
    <AuthShell
      footer={choosing ? <SharedDeviceChoice rendered={rendered?.sharedDevice} /> : undefined}
      overlay={
        <AnimatePresence>
          {leaving !== null && (
            <motion.div
              key="leaving"
              data-testid="sign-in-leaving"
              role="status"
              {...stylex.props(styles.going)}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            >
              <Ring />
              <span {...stylex.props(styles.goingWords)}>
                {m.login_goingTo({ name: gapped(leaving.name, locale) })}
              </span>
              <button
                type="button"
                {...stylex.props(styles.stay)}
                onClick={() => {
                  window.stop()
                  setLeaving(null)
                }}
              >
                {m.login_stay()}
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      }
    >
      {/* Animate a change of address, not a query becoming ready. The initial
          skeleton gives way to its answer in place, without holding the ready
          page behind an exit and entrance. A method named in the initial
          address keeps the same key while its context is being fetched. */}
      <AnimatePresence initial={false} mode="wait" custom={direction}>
        <motion.div
          key={
            renewing !== undefined
              ? 'renewal'
              : params.has('method')
                ? `method:${params.get('method')}`
                : params.get('view') === 'more'
                  ? 'more'
                  : 'home'
          }
          custom={direction}
          variants={{
            enter: (dir: number) => ({ opacity: 0, x: still ? 0 : dir * 8 }),
            center: { opacity: 1, x: 0, transition: { duration: 0.22, ease: EASE } },
            leave: (dir: number) => ({
              opacity: 0,
              x: still ? 0 : dir * -4,
              transition: { duration: 0.14, ease: 'easeIn' },
            }),
          }}
          initial="enter"
          animate="center"
          exit="leave"
        >
          {panel}
        </motion.div>
      </AnimatePresence>
    </AuthShell>
  )
}
