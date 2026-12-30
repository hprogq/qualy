import { useId, useState } from 'react'
import { Checkbox } from '@qualy/ui/checkbox'
import { useHydrating } from '@qualy/web-runtime'
import * as stylex from '@stylexjs/stylex'
import { sheaf } from '@qualy/ui/sheaf/widths.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import {
  deviceOfCookieHeader,
  SECURE_SIGN_IN_DEVICE_COOKIE,
  SIGN_IN_DEVICE_COOKIE,
  SIGN_IN_DEVICE_MAX_AGE_SECONDS,
} from '@qualy/auth-contract/device'
import * as m from '#messages'

// Whether this is a computer others use, asked once for every way in.
//
// The answer lives in a cookie of the page's own, so it goes with whichever
// way the person takes - a form's post or a redirect's first step - and the
// server reads it where the sign-in starts. It is remembered at this browser:
// a lab machine keeps the box ticked for the next person too.

const remembered = (): boolean => {
  try {
    return deviceOfCookieHeader(document.cookie) === 'shared'
  } catch {
    return false
  }
}

const remember = (shared: boolean) => {
  const https = location.protocol === 'https:'
  const name = https ? SECURE_SIGN_IN_DEVICE_COOKIE : SIGN_IN_DEVICE_COOKIE
  const secure = https ? '; Secure' : ''
  // Write both answers. Removing the host cookie for "personal" would let a
  // sibling's older Domain cookie become authoritative again.
  document.cookie = `${name}=${shared ? 'shared' : 'personal'}; Path=/; SameSite=Lax; Max-Age=${SIGN_IN_DEVICE_MAX_AGE_SECONDS}${secure}`
  // Remove the old host-scoped spelling during the HTTPS migration. A
  // sibling's Domain cookie cannot be removed here, but the __Host value wins.
  if (https) document.cookie = `${SIGN_IN_DEVICE_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0; Secure`
}

const styles = stylex.create({
  // the box and its words at one edge of the page's column, what it does at the
  // other, and under them where both do not fit
  seat: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 12,
    transitionProperty: 'opacity',
    transitionDuration: '150ms',
  },
  held: { opacity: 0.42, pointerEvents: 'none' },
  choice: { display: 'flex', alignItems: 'center', gap: 10 },
  label: {
    fontSize: { default: 14, [sheaf.hand]: 15 },
    lineHeight: '22px',
    cursor: 'pointer',
  },
  hint: { margin: 0, fontSize: 13, lineHeight: '22px', color: tokens.mutedForeground },
  roomy: { display: { default: 'inline', [sheaf.hand]: 'none' } },
  brief: { display: { default: 'none', [sheaf.hand]: 'inline' } },
})

/**
 * The choice as this browser last made it. `rendered` is what the server
 * read from the same cookie in the request that drew the page, which is
 * what the page shows until it has taken over: a server cannot read
 * document.cookie, and a box that ticked itself as the page woke was the
 * first frame disagreeing with the html. Mounted again later - the page
 * coming back from a way in - it is the browser's own cookie again, which
 * the reader may have changed since.
 */
export function SharedDeviceChoice({
  rendered,
  held = false,
}: {
  rendered?: boolean | undefined
  /** a way in was taken, and it went with that */
  held?: boolean
} = {}) {
  const id = useId()
  const hydrating = useHydrating()
  const [shared, setShared] = useState(() =>
    hydrating && rendered !== undefined ? rendered : remembered(),
  )
  return (
    <div
      data-testid="sign-in-shared-device-seat"
      inert={held}
      {...stylex.props(styles.seat, held && styles.held)}
    >
      <div {...stylex.props(styles.choice)}>
        <Checkbox
          id={id}
          data-testid="sign-in-shared-device"
          checked={shared}
          onCheckedChange={(next) => {
            remember(next === true)
            setShared(next === true)
          }}
        />
        <label htmlFor={id} {...stylex.props(styles.label)}>
          {m.login_sharedDevice()}
        </label>
      </div>
      <p {...stylex.props(styles.hint)}>
        <span {...stylex.props(styles.roomy)}>{m.login_sharedDeviceHint()}</span>
        <span {...stylex.props(styles.brief)}>{m.login_sharedDeviceHintBrief()}</span>
      </p>
    </div>
  )
}
