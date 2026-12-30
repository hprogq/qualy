'use client'
import { assertNever, formatPlatformFailure } from '@qualy/web-i18n'
import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from 'react'
import { useLocation } from 'react-router'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import * as stylex from '@stylexjs/stylex'
import { EyeIcon, EyeOffIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PageLink, useApi, useApiMutation } from '@qualy/web-runtime'
import { Button } from '@qualy/ui/button'
import { deviceOfCookieHeader } from '@qualy/auth-contract/device'
import { Checkbox } from '@qualy/ui/checkbox'
import { Input } from '@qualy/ui/input'
import { Label } from '@qualy/ui/label'
import { Turning } from '@qualy/ui/sheaf'
import { sheaf } from '@qualy/ui/sheaf/widths.stylex'
import { normalizeEmail } from '@qualy/auth-contract/email'
import { type LoginMethodRendererProps } from '@qualy/auth-contract/login'
import { type CaptchaPrompt, type CaptchaProof } from '@qualy/plugin-captcha/contract'
import { CaptchaChallenge, useCaptchaGate } from '@qualy/plugin-captcha/client'
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, passwordLength } from '../rules.ts'
import { clock, PAUSE_MS, useHold } from './hold.ts'

import { authLocalApi } from './api.ts'
import * as m from '#messages'

// embedded credential renderer: the auth core's login shell owns the page,
// this form only proves the user against one local provider instance.
//
// What can be told before asking is told before asking: an address that is
// not one and a password this door would never have set are said under their
// field once it has been left, and never sent. The browser's own address
// check is off, because it speaks in its own words and its own place.

/** where this browser keeps the address it signs in with, when asked to */
const REMEMBERED = 'qualy:sign-in-email'

const remembered = (): string => {
  try {
    return window.localStorage.getItem(REMEMBERED) ?? ''
  } catch {
    return ''
  }
}

const remember = (email: string | null) => {
  try {
    if (email === null) window.localStorage.removeItem(REMEMBERED)
    else window.localStorage.setItem(REMEMBERED, email)
  } catch {
    // a browser that keeps nothing simply asks again next time
  }
}

/** whether the sign-in page was told this is a computer others use */
const onSharedDevice = (): boolean => {
  try {
    return deviceOfCookieHeader(document.cookie) === 'shared'
  } catch {
    return false
  }
}

// a refused attempt nods no: the form shakes once, the way a door that stays
// shut does, and the field that was wrong says so
const shake = stylex.keyframes({
  '0%': { transform: 'translateX(0)' },
  '20%': { transform: 'translateX(8px)' },
  '40%': { transform: 'translateX(-6px)' },
  '60%': { transform: 'translateX(4px)' },
  '80%': { transform: 'translateX(-2px)' },
  '100%': { transform: 'translateX(0)' },
})

const styles = stylex.create({
  // The fields and the key are a size up from a form's: the one thing on the page.
  // The widgets take their measures from here.
  form: {
    '--door-field': { default: '50px', [sheaf.hand]: '52px' },
    '--door-round': { default: '12px', [sheaf.hand]: '14px' },
    '--q-input-fz': { default: '15px', [breakpoints.touch]: '16px' },
    display: 'flex',
    flexDirection: 'column',
    // less in a lower window, which the page it stands on has told it (@qualy/ui/sheaf)
    gap: 'clamp(12px, calc(var(--sheaf-tall, 100dvh) * 0.0205), 18px)',
  },
  shaking: {
    animationName: shake,
    animationDuration: '350ms',
    animationTimingFunction: 'linear',
    '@media (prefers-reduced-motion: reduce)': { animationName: 'none' },
  },
  refused: {
    boxShadow: `0 0 0 1px color-mix(in oklab, ${tokens.danger} 60%, transparent), 0 0 0 4px color-mix(in oklab, ${tokens.danger} 8%, transparent)`,
    borderRadius: 'var(--door-round)',
  },
  field: { display: 'flex', flexDirection: 'column', gap: 8 },
  said: { margin: 0, fontSize: 13, lineHeight: '1.25rem', color: tokens.danger },
  label: { height: 20, fontSize: { default: 14, [sheaf.hand]: 15 } },
  submit: {
    position: 'relative',
    width: '100%',
    height: { default: 57, [sheaf.hand]: 56 },
    borderRadius: { default: 14, [sheaf.hand]: 15 },
    fontSize: { default: 16, [sheaf.hand]: 16.5 },
    fontWeight: 600,
  },
  // It keeps its ink whatever keeps it from being pressed: in full while what was
  // sent is waited for, and fainter while it is held.
  sent: {
    opacity: 1,
    color: tokens.primaryForeground,
    backgroundColor: tokens.primary,
    cursor: 'default',
  },
  held: { opacity: 0.5 },
  turning: { position: 'absolute', insetInlineEnd: 20 },
  // The link sits beside the label but follows the input in the document,
  // so Tab goes from the address straight to the password.
  passwordField: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) auto',
    // the label's row is the link's height whether or not the link is there
    gridTemplateRows: '20px auto auto',
    gridTemplateAreas: '"label forgot" "input input" "said said"',
    alignItems: 'center',
    rowGap: 8,
    columnGap: 8,
  },
  passwordLabel: { gridArea: 'label' },
  passwordSeat: { gridArea: 'input', position: 'relative' },
  passwordSaid: { gridArea: 'said' },
  // room at the end of the field for the eye
  passwordInput: { paddingInlineEnd: 48 },
  eye: {
    position: 'absolute',
    top: 'calc(50% - 16px)',
    right: 9,
    zIndex: 1,
    display: 'inline-flex',
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0,
    borderRadius: 8,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    cursor: 'pointer',
  },
  // the text rows say their own height, which the sign-in page's skeleton
  // of this form repeats
  forgot: {
    gridArea: 'forgot',
    fontSize: { default: 13.5, [sheaf.hand]: 14 },
    lineHeight: '20px',
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    textDecoration: 'none',
  },
  remember: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    fontSize: 13.5,
    lineHeight: '20px',
    color: tokens.mutedForeground,
    cursor: 'pointer',
  },
})

const field = {
  '--input-height': 'var(--door-field)',
  '--input-radius': 'var(--door-round)',
  '--input-padding-inline-start': '16px',
} as CSSProperties

/** a line under a field that opens and closes rather than jumping in */
function Said({ id, children }: { id: string; children: ReactNode }) {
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
          transition={{ duration: still ? 0 : 0.2, ease: [0.2, 0.8, 0.2, 1] }}
        >
          <p id={id} role="alert" {...stylex.props(styles.said)}>
            {children}
          </p>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export default function LocalLoginMethod({
  method,
  onAuthenticated,
  onRenewal,
  prefill,
}: LoginMethodRendererProps) {
  const api = useApi(authLocalApi)
  const here = useLocation()

  const [email, setEmail] = useState(() => prefill?.email ?? remembered())
  const [keep, setKeep] = useState(() => prefill === undefined && remembered() !== '')
  const [password, setPassword] = useState(prefill?.password ?? '')
  // What was typed, or filled in by the browser, before the page had taken over is in
  // the boxes and nowhere else yet: taken from there once, or the first change of
  // anything on the page would put back what this knew without it.
  const emailBox = useRef<HTMLInputElement>(null)
  const passwordBox = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    if (emailBox.current?.value) setEmail(emailBox.current.value)
    if (passwordBox.current?.value) setPassword(passwordBox.current.value)
  }, [])
  // the form mounts when its way in is chosen, so the first box still empty
  // is where the reader goes next: the address, or the password when this
  // browser kept the address. A demo account's form is filled in whole.
  const [startAt] = useState<'email' | 'password' | null>(() =>
    email === '' ? 'email' : password === '' ? 'password' : null,
  )
  const [shown, setShown] = useState(false)
  // a field is judged once it has been left, or once the form was sent
  const [left, setLeft] = useState({ email: false, password: false })
  const [busy, setBusy] = useState(false)
  // a second press before the first has rendered is still a second press
  const sending = useRef(false)
  const { held, secondsLeft, hold } = useHold()
  // held for the wait the door named, rather than for a moment
  const [limited, setLimited] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  // set by a refusal and put down when the shake ends, so the next one shakes again
  const [shaking, setShaking] = useState(false)
  // the challenge the door answered with, while it is being met; bound to the
  // address it was issued for, so a changed address sets it aside
  const [prompt, setPrompt] = useState<CaptchaPrompt | null>(null)

  const address = normalizeEmail(email)
  const emailSaid = left.email && address === null ? m.check_email() : null
  // counted in characters, as the rule a password was set under counts them
  const typed = passwordLength(password)
  const passwordSaid = !left.password
    ? null
    : typed < PASSWORD_MIN_LENGTH
      ? m.check_passwordShort({ min: PASSWORD_MIN_LENGTH })
      : typed > PASSWORD_MAX_LENGTH
        ? m.check_passwordLong({ max: PASSWORD_MAX_LENGTH })
        : null
  const ready = address !== null && typed >= PASSWORD_MIN_LENGTH && typed <= PASSWORD_MAX_LENGTH

  // the address let somebody in: kept, or let go of, as the box says
  const proven = () => remember(keep && !onSharedDevice() ? address : null)

  const login = useApiMutation(
    {
      mutationFn: (input: { email: string; proof?: CaptchaProof }) =>
        api.authLocal.login({
          params: { providerCode: method.code },
          payload: {
            email: input.email,
            password,
            ...(input.proof === undefined ? {} : { captcha: input.proof }),
          },
        }),
      onSuccess: () => {
        proven()
        onAuthenticated()
      },
      // signed in, the button stays pressed until the next page takes the
      // form's place: there is nothing left to send
      onSettled: (_data, error) => {
        if (error === null) return
        setBusy(false)
        sending.current = false
      },
      onRateLimited: ({ retryAfterSeconds }) => {
        setLimited(true)
        hold(retryAfterSeconds * 1000)
        setRefusal(formatPlatformFailure({ _tag: 'TOO_MANY_ATTEMPTS', retryAfterSeconds }))
        setShaking(true)
      },
      onError: (failure) => {
        if (failure._tag === 'CAPTCHA_REQUIRED') {
          setPrompt({ provider: failure.provider, challenge: failure.challenge })
          return
        }
        // the right password, set for this one sign-in: what follows is the page's
        if (failure._tag === 'AUTH_CREDENTIAL_RENEWAL_REQUIRED') {
          proven()
          onRenewal(failure.ticket)
          return
        }
        setLimited(false)
        hold(PAUSE_MS)
        switch (failure._tag) {
          case 'INVALID_CREDENTIALS':
            setRefusal(m.error_invalidCredentials())
            break
          default:
            assertNever(failure)
        }
        setShaking(true)
      },
    },
    { recoverSession: false },
  )

  /** One guarded attempt, repeated with proof after a challenge is met. */
  const attempt = (proof?: CaptchaProof) => {
    if (sending.current || held || address === null) return
    sending.current = true
    setBusy(true)
    setRefusal(null)
    login.mutate({ email: address, ...(proof === undefined ? {} : { proof }) })
  }

  const gate = useCaptchaGate({
    prompt,
    placement: 'inline',
    // the proof is spent the moment it is sent, whatever the door answers:
    // the challenge goes first, so a wrong password next leaves nothing
    // behind to send twice, and the next attempt is asked afresh
    onSolved: (proof) => {
      setPrompt(null)
      attempt(proof)
    },
    // the challenge itself is spent: the same attempt, without a proof,
    // brings a new one
    onRefresh: () => {
      setPrompt(null)
      attempt()
    },
  })
  const challenging = prompt !== null && gate.state !== 'failed'

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (sending.current || held || challenging) return
    setLeft({ email: true, password: true })
    if (!ready) {
      setShaking(true)
      return
    }
    attempt()
  }

  return (
    <form
      noValidate
      onSubmit={submit}
      onAnimationEnd={() => setShaking(false)}
      {...stylex.props(styles.form, shaking && styles.shaking)}
    >
      <div {...stylex.props(styles.field)}>
        <Label htmlFor="email" xstyle={styles.label}>
          {m.field_email()}
        </Label>
        <Input
          ref={emailBox}
          id="email"
          type="email"
          autoFocus={startAt === 'email'}
          inputMode="email"
          // the address is the account name, and a password manager files it so
          autoComplete="username"
          style={field}
          value={email}
          aria-invalid={emailSaid !== null}
          aria-describedby={emailSaid === null ? undefined : 'email-said'}
          onChange={(event) => {
            setEmail(event.target.value)
            setRefusal(null)
            // a challenge is bound to the address it was issued for: spent at
            // once, so a proof finishing in this very moment reaches nobody
            gate.cancel()
            setPrompt(null)
          }}
          onBlur={() => email !== '' && setLeft((was) => ({ ...was, email: true }))}
        />
        <Said id="email-said">{emailSaid}</Said>
      </div>
      <div {...stylex.props(styles.passwordField)}>
        <Label htmlFor="password" xstyle={[styles.label, styles.passwordLabel]}>
          {m.field_password()}
        </Label>
        <div {...stylex.props(styles.passwordSeat)}>
          <Input
            ref={passwordBox}
            id="password"
            autoFocus={startAt === 'password'}
            type={shown ? 'text' : 'password'}
            autoComplete="current-password"
            style={field}
            className={stylex.props(styles.passwordInput).className}
            value={password}
            aria-invalid={passwordSaid !== null || refusal !== null}
            aria-describedby={passwordSaid === null ? undefined : 'password-said'}
            onChange={(event) => {
              setPassword(event.target.value)
              setRefusal(null)
            }}
            onBlur={() => password !== '' && setLeft((was) => ({ ...was, password: true }))}
            wrapperXstyle={refusal !== null && styles.refused}
          />
          <button
            type="button"
            aria-label={(shown ? m.action_hidePassword : m.action_showPassword)()}
            aria-pressed={shown}
            data-testid="password-eye"
            // out of the Tab order: the address, the password, then the rest
            tabIndex={-1}
            {...stylex.props(styles.eye)}
            onClick={() => setShown((was) => !was)}
          >
            {shown ? <EyeOffIcon size={16} aria-hidden /> : <EyeIcon size={16} aria-hidden />}
          </button>
        </div>
        {/* the page belongs to whoever owns people; a build without it has
            no link here rather than a dead one. It carries where it was
            opened from, so the way back there comes back here. */}
        <PageLink
          page="auth/reset-password"
          unavailable={null}
          state={{ from: `${here.pathname}${here.search}` }}
          className={stylex.props(styles.forgot).className}
        >
          {m.action_forgot()}
        </PageLink>
        <div {...stylex.props(styles.passwordSaid)}>
          <Said id="password-said">{passwordSaid ?? refusal}</Said>
        </div>
      </div>
      <label {...stylex.props(styles.remember)}>
        <Checkbox
          data-testid="remember-email"
          checked={keep}
          onCheckedChange={(next) => {
            setKeep(next === true)
            // unticked, the address this browser kept is let go at once
            if (next !== true) remember(null)
          }}
        />
        {m.field_remember()}
      </label>
      <CaptchaChallenge gate={gate} />
      <Button
        type="submit"
        size="lg"
        className={
          stylex.props(
            styles.submit,
            (busy || held || challenging) && styles.sent,
            !busy && (held || challenging) && styles.held,
          ).className
        }
        disabled={busy || held || challenging}
        data-testid="local-submit"
        // the seconds the door asked to wait, while it is waited out
        data-wait={held && limited ? secondsLeft : undefined}
        data-captcha={gate.state}
      >
        {gate.state === 'loading-provider'
          ? m.action_preparingCheck()
          : gate.state === 'working'
            ? m.action_checking()
            : // the check is waiting on the person now, not on the page
              gate.state === 'interaction'
              ? m.action_finishCheck()
              : busy
                ? m.action_submitting()
                : held && limited
                  ? m.action_wait({ time: clock(secondsLeft) })
                  : m.action_submit()}
        {busy && <Turning xstyle={styles.turning} />}
      </Button>
    </form>
  )
}
