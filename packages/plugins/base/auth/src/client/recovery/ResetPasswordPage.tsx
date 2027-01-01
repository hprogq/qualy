'use client'
import { assertNever, formatPlatformFailure } from '@qualy/web-i18n'
import {
  useApiMutation,
  PageLink,
  useApi,
  useApiQuery,
  usePageHref,
  useRunApi,
  useHydrating,
} from '@qualy/web-runtime'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { useQuery } from '@qualy/web-runtime/query'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEntryMotion } from '@qualy/ui/reveal'
import { Spinner } from '@qualy/ui/spinner'
import * as stylex from '@stylexjs/stylex'
import { ArrowLeftIcon, CheckIcon, CircleAlertIcon, MailCheckIcon } from 'lucide-react'

import { sheaf } from '@qualy/ui/sheaf/widths.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { normalizeEmail } from '@qualy/auth-contract/email'
import { retryAfterOf } from '@qualy/auth-contract/session'
import { type CaptchaPrompt, type CaptchaProof } from '@qualy/plugin-captcha/contract'
import { CaptchaChallenge, useCaptchaGate } from '@qualy/plugin-captcha/client'

import { authApi } from '../api.ts'
import { AuthShell } from '../sign-in/AuthShell.tsx'
import { doorstep } from '../password/form-styles.ts'
import { NewPasswordFields } from '../password/NewPassword.tsx'
import { useNewPassword } from '../password/use-new-password.ts'
import { clock, PAUSE_MS, useHold } from '../sign-in/hold.ts'
import { pageStyles } from '../sign-in/page-styles.ts'
import * as m from '#messages'

// A password set from a link: a forgotten one, and the first one of an account
// nobody has signed in to yet, whose link was handed over by whoever made it.
//
// A forgotten password takes two visits. Without a token the page asks for the
// email and says the same thing whatever comes of it; the mail's link brings
// the person back with the token in the fragment, where the new password is
// set - the fragment is not sent anywhere, so the token stays in the browser.

const EASE = [0.2, 0.8, 0.2, 1] as const

const tagOf = (error: unknown) => (error as { _tag?: unknown } | null | undefined)?._tag

const styles = stylex.create({
  strong: { fontWeight: 500, color: tokens.foreground },
  secondary: {
    display: 'flex',
    flex: 1,
    height: { default: 57, [sheaf.hand]: 56 },
    alignItems: 'center',
    justifyContent: 'center',
    paddingInline: 18,
    borderWidth: 0,
    borderRadius: { default: 14, [sheaf.hand]: 15 },
    backgroundColor: { default: tokens.surface, ':hover': tokens.surfaceInset },
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
    fontFamily: 'inherit',
    fontSize: 15,
    fontWeight: 500,
    color: tokens.foreground,
    cursor: 'pointer',
    textDecoration: 'none',
  },
  plain: { flex: 'none' },
  pair: { display: 'flex', gap: 10, marginTop: 28 },
  badge: {
    alignSelf: 'flex-start',
    display: 'inline-flex',
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
    borderRadius: 14,
    backgroundColor: tokens.surfaceMuted,
    color: tokens.foreground,
  },
  badgeDanger: {
    backgroundColor: tokens.surface,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
    color: tokens.danger,
  },
  footnote: {
    margin: 0,
    marginTop: 28,
    paddingTop: 18,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    fontSize: 13,
    lineHeight: 1.65,
    color: tokens.mutedForeground,
  },
})

/**
 * One state of the column: the last one fades out quickly and this one comes
 * in from ahead. Nothing is scaled on the way; a height that changes simply
 * changes.
 */
function Slide({ id, children }: { id: string; children: ReactNode }) {
  const still = useReducedMotion() === true
  return (
    <AnimatePresence initial={false} mode="wait">
      <motion.div
        key={id}
        initial={{ opacity: 0, x: still ? 0 : 8 }}
        animate={{ opacity: 1, x: 0, transition: { duration: 0.22, ease: EASE } }}
        exit={{ opacity: 0, x: still ? 0 : -4, transition: { duration: 0.14, ease: 'easeIn' } }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  )
}

/** a line under a field that opens and closes rather than jumping in */
function Said({ children }: { children: ReactNode }) {
  const still = useReducedMotion() === true
  return (
    <AnimatePresence initial={false}>
      {children !== null && (
        <motion.div
          key="said"
          style={{ overflow: 'hidden' }}
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: still ? 0 : 0.2, ease: EASE }}
        >
          <p role="alert" {...stylex.props(doorstep.refusal)}>
            {children}
          </p>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/** a state that has arrived somewhere: the badge settles in after the column */
function Badge({ tone, children }: { tone?: 'danger'; children: ReactNode }) {
  const enter = useEntryMotion()
  return (
    <motion.span
      aria-hidden
      {...stylex.props(styles.badge, tone === 'danger' && styles.badgeDanger)}
      initial={enter ? { scale: 0.88, opacity: 0 } : false}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1], delay: 0.08 }}
    >
      {children}
    </motion.span>
  )
}

interface PasswordLink {
  readonly token: string
  /** it sets an account's first password, and was not asked for on this page */
  readonly first: boolean
}

const linkIn = (hash: string): PasswordLink | null => {
  const said = new URLSearchParams(hash.slice(1))
  const token = said.get('token')
  return token === null ? null : { token, first: said.has('first') }
}

export default function ResetPasswordPage() {
  const hash = useLocation().hash
  const hydrating = useHydrating()
  // read once and kept: the address bar lets go of it below, so asking for
  // a new link is this page forgetting it rather than a navigation
  const [link, setLink] = useState<PasswordLink | null | undefined>(() =>
    hydrating ? undefined : linkIn(hash),
  )
  useEffect(() => {
    const inspected = link === undefined ? linkIn(hash) : link
    if (link === undefined) setLink(inspected)
    // out of the history and out of a screenshot; the router is not told,
    // since nothing it renders depends on the fragment any more
    if (inspected !== null && window.location.hash !== '') {
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname + window.location.search,
      )
    }
  }, [hash, link])
  return (
    <AuthShell>
      {link === undefined ? (
        <div {...stylex.props(doorstep.panel)}>
          <BackToSignIn />
          <h1 {...stylex.props(pageStyles.title, pageStyles.underBack)}>{m.reset_title()}</h1>
          <Spinner />
        </div>
      ) : link === null ? (
        <Ask />
      ) : (
        <SetNew {...link} onAskAgain={() => setLink(null)} />
      )}
    </AuthShell>
  )
}

/**
 * Where "back to sign in" goes: the view of the sign-in page this was opened
 * from - the password form, when that is where 忘记密码 was pressed - or the
 * page itself. Only a place on the sign-in page is taken from the history.
 */
function useSignInReturn(): string | undefined {
  const page = usePageHref('auth/login')
  const from = (useLocation().state as { from?: unknown } | null)?.from
  if (page === undefined) return undefined
  return typeof from === 'string' && (from === page || from.startsWith(`${page}?`)) ? from : page
}

/** a way to the sign-in page, back to the view this was opened from */
function ToSignIn({ className, children }: { className: string | undefined; children: ReactNode }) {
  const href = useSignInReturn()
  if (href === undefined) return null
  return (
    <Link to={href} className={className}>
      {children}
    </Link>
  )
}

function BackToSignIn() {
  return (
    <ToSignIn className={stylex.props(pageStyles.back).className}>
      <ArrowLeftIcon size={15} aria-hidden />
      {m.reset_back()}
    </ToSignIn>
  )
}

function Ask() {
  const api = useApi(authApi)

  const [email, setEmail] = useState('')
  // judged once it has been left or the form sent, never while it is typed
  const [checked, setChecked] = useState(false)
  const address = normalizeEmail(email)
  const emailSaid = checked && address === null ? m.reset_emailInvalid() : null
  const [sentTo, setSentTo] = useState<string | null>(null)
  // a second press before the first has rendered is still a second press
  const sending = useRef(false)
  const { held, secondsLeft, hold } = useHold()
  // the challenge the request was answered with, while it is being met
  const [prompt, setPrompt] = useState<CaptchaPrompt | null>(null)
  const ask = useApiMutation({
    mutationFn: (input: { address: string; proof?: CaptchaProof }) =>
      api.auth.createPasswordReset({
        payload: {
          email: input.address,
          ...(input.proof === undefined ? {} : { captcha: input.proof }),
        },
      }),
    onSuccess: (_answer, input) => setSentTo(input.address),
    onRateLimited: ({ retryAfterSeconds }) => hold(retryAfterSeconds * 1000),
    onError: (failure) => {
      // not a refusal: the same request goes again by itself once it is met
      if (failure._tag === 'CAPTCHA_REQUIRED') {
        setPrompt({ provider: failure.provider, challenge: failure.challenge })
        return
      }
      hold(PAUSE_MS)
    },
    onSettled: () => {
      sending.current = false
    },
  })
  const send = (proof?: CaptchaProof) => {
    if (address === null || sending.current || held) return
    sending.current = true
    ask.mutate({ address, ...(proof === undefined ? {} : { proof }) })
  }
  const gate = useCaptchaGate({
    prompt,
    placement: 'inline',
    // the proof is spent once sent: the challenge goes first
    onSolved: (proof) => {
      setPrompt(null)
      send(proof)
    },
    onRefresh: () => {
      setPrompt(null)
      send()
    },
  })
  const challenging = prompt !== null && gate.state !== 'failed'
  const refused =
    ask.isError && retryAfterOf(ask.error) !== undefined ? formatPlatformFailure(ask.error) : null
  const limited = held && ask.isError && retryAfterOf(ask.error) !== undefined
  if (sentTo !== null) {
    return (
      <Slide id="sent">
        <div data-testid="reset-asked" {...stylex.props(doorstep.panel)}>
          <Badge>
            <MailCheckIcon size={22} strokeWidth={1.8} />
          </Badge>
          <h1 {...stylex.props(pageStyles.title)}>{m.reset_sentTitle()}</h1>
          {/* the same sentence whatever is behind the address, and only
              the address the person typed themselves */}
          <p {...stylex.props(doorstep.hint)}>{m.reset_sentBody({ email: sentTo })}</p>
          <div {...stylex.props(styles.pair)}>
            <button
              type="button"
              {...stylex.props(styles.secondary)}
              onClick={() => {
                ask.reset()
                setSentTo(null)
              }}
            >
              {m.reset_otherEmail()}
            </button>
            <ToSignIn className={stylex.props(styles.secondary).className}>
              {m.reset_back()}
            </ToSignIn>
          </div>
        </div>
      </Slide>
    )
  }
  return (
    <Slide id="ask">
      <div {...stylex.props(doorstep.panel)}>
        <BackToSignIn />
        <h1 {...stylex.props(pageStyles.title, pageStyles.underBack)}>{m.reset_title()}</h1>
        <p {...stylex.props(doorstep.hint)}>{m.reset_askHint()}</p>
        <form
          {...stylex.props(doorstep.form)}
          noValidate
          onSubmit={(event: FormEvent) => {
            event.preventDefault()
            setChecked(true)
            if (challenging) return
            send()
          }}
        >
          <div {...stylex.props(doorstep.field)}>
            <label htmlFor="reset-email" {...stylex.props(doorstep.label)}>
              {m.users_email()}
            </label>
            <input
              id="reset-email"
              autoFocus
              type="email"
              autoComplete="username"
              value={email}
              aria-invalid={emailSaid !== null}
              onChange={(event) => {
                setEmail(event.target.value)
                // a challenge is bound to the address it was issued for: spent
                // at once, so a proof finishing in this very moment reaches nobody
                gate.cancel()
                setPrompt(null)
              }}
              onBlur={() => email !== '' && setChecked(true)}
              {...stylex.props(doorstep.input, emailSaid !== null && doorstep.inputRefused)}
            />
            <Said>{emailSaid ?? refused}</Said>
          </div>
          <CaptchaChallenge gate={gate} />
          <button
            type="submit"
            disabled={ask.isPending || held || challenging}
            data-testid="reset-ask-submit"
            data-captcha={gate.state}
            {...stylex.props(doorstep.primary)}
          >
            {gate.state === 'loading-provider'
              ? m.reset_preparingCheck()
              : gate.state === 'working'
                ? m.reset_checking()
                : // the check is waiting on the person now, not on the page
                  gate.state === 'interaction'
                  ? m.reset_finishCheck()
                  : ask.isPending
                    ? m.reset_sending()
                    : limited
                      ? m.reset_wait({ time: clock(secondsLeft) })
                      : m.reset_askSubmit()}
          </button>
        </form>
        <p {...stylex.props(styles.footnote)}>{m.login_elsewhere()}</p>
      </div>
    </Slide>
  )
}

function SetNew({ token, first, onAskAgain }: PasswordLink & { onAskAgain: () => void }) {
  const api = useApi(authApi)
  const query = useApiQuery(authApi)
  const run = useRunApi()

  // what a password here has to be, said while it is typed
  const rule = useQuery(query.auth.listLoginMethods.queryOptions()).data?.passwordRule ?? null
  // whether the link still works, asked as the page opens rather than after
  // a new password has been thought of and typed twice
  const inspection = useQuery({
    queryKey: ['auth', 'password-reset-inspection', token],
    queryFn: () => run(api.auth.createPasswordResetInspection({ payload: { token } })),
    retry: false,
    staleTime: Infinity,
  })
  const email = inspection.data?.first?.email
  const sending = useRef(false)
  const { held, hold } = useHold()
  const fresh = useNewPassword({
    rule,
    scope: ['reset', token],
    assess: (typed) =>
      run(api.auth.createPasswordResetAssessment({ payload: { token, password: typed } })).then(
        (answer) => answer.checks,
      ),
  })
  const [failure, setFailure] = useState<string | null>(null)
  const set = useApiMutation({
    mutationFn: () =>
      api.auth.createPasswordResetRedemption({ payload: { token, password: fresh.password } }),
    onMutate: () => setFailure(null),
    onError: (error) => {
      hold(PAUSE_MS)
      switch (error._tag) {
        case 'AUTH_BINDING_CREDENTIAL_INVALID':
          fresh.refuse()
          setFailure(m.error_bindingCredentialInvalid())
          return
        case 'AUTH_CHALLENGE_INVALID':
          setFailure(m.error_challengeInvalid())
          return
        default:
          assertNever(error)
      }
    },
    onSettled: () => {
      sending.current = false
    },
  })
  // the link stopped working: found as the page opened, while a password
  // was judged, or when it was finally used
  const lapsed = [inspection.error, fresh.checks.error, set.error].find(
    (error) => tagOf(error) === 'AUTH_CHALLENGE_INVALID',
  )
  const expired = lapsed !== undefined

  if (set.isSuccess) {
    return (
      <Slide id="done">
        <div data-testid="reset-done" {...stylex.props(doorstep.panel)}>
          <Badge>
            <CheckIcon size={22} strokeWidth={2.2} />
          </Badge>
          <h1 {...stylex.props(pageStyles.title)}>
            {(first ? m.reset_firstDoneTitle : m.reset_doneTitle)()}
          </h1>
          <p {...stylex.props(doorstep.hint)}>
            {email === undefined ? m.reset_doneBody() : m.reset_firstDoneBody({ email })}
          </p>
          <PageLink
            page="auth/login"
            className={stylex.props(doorstep.primary).className}
            style={{ marginTop: 28 }}
          >
            {m.reset_toSignIn()}
          </PageLink>
        </div>
      </Slide>
    )
  }
  if (expired) {
    return (
      <Slide id="expired">
        <div data-testid="reset-expired" {...stylex.props(doorstep.panel)}>
          <Badge tone="danger">
            <CircleAlertIcon size={22} strokeWidth={1.9} />
          </Badge>
          <h1 {...stylex.props(pageStyles.title)}>{m.reset_expiredTitle()}</h1>
          <p {...stylex.props(doorstep.hint)}>
            {(first ? m.reset_firstExpired : m.error_challengeInvalid)()}
          </p>
          <div {...stylex.props(styles.pair)}>
            {/* nobody can ask this page for the link of a first password */}
            {!first && (
              <button
                type="button"
                {...stylex.props(doorstep.primary)}
                style={{ flex: 1, marginTop: 0 }}
                onClick={onAskAgain}
              >
                {m.reset_again()}
              </button>
            )}
            <PageLink
              page="auth/login"
              className={stylex.props(styles.secondary, styles.plain).className}
            >
              {m.reset_back()}
            </PageLink>
          </div>
        </div>
      </Slide>
    )
  }

  return (
    <Slide id="set">
      <div {...stylex.props(doorstep.panel)}>
        <h1 {...stylex.props(pageStyles.title)}>
          {(first ? m.reset_firstTitle : m.reset_setTitle)()}
        </h1>
        <p {...stylex.props(doorstep.hint)}>
          {/* its room is there before its words are */}
          {!first ? m.reset_setHint() : email === undefined ? ' ' : m.reset_firstHint({ email })}
        </p>
        <form
          {...stylex.props(doorstep.form)}
          noValidate
          onSubmit={(event: FormEvent) => {
            event.preventDefault()
            if (!fresh.ready()) return
            if (sending.current || held) return
            sending.current = true
            set.mutate()
          }}
        >
          <NewPasswordFields of={fresh} />
          {/* a refused password is said by the list above */}
          {set.isError &&
            failure !== null &&
            tagOf(set.error) !== 'AUTH_BINDING_CREDENTIAL_INVALID' && (
              <p {...stylex.props(doorstep.refusal)}>{failure}</p>
            )}
          <button
            type="submit"
            disabled={set.isPending || held}
            {...stylex.props(doorstep.primary)}
          >
            {(set.isPending ? m.reset_setting : m.reset_submit)()}
          </button>
        </form>
      </div>
    </Slide>
  )
}
