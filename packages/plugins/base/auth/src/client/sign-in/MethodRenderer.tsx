import * as stylex from '@stylexjs/stylex'
import { CircleAlertIcon, WifiOffIcon } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { useRevalidator } from 'react-router'
import type { LoginMethod } from '@qualy/auth-contract/login'
import { Skeleton } from '@qualy/ui/skeleton'
import * as commonMessages from '@qualy/web-i18n/messages'
import { PluginSurface } from '@qualy/web-runtime'
import * as m from '#messages'
import { pageStyles } from './page-styles.ts'
import { Block } from './parts.tsx'

// One way in, drawn by the driver that answers it.

const styles = stylex.create({
  // The password form's own shape while its code is on its way, line for
  // line and gap for gap, so neither the page nor the form moves when it
  // arrives: the same sizes the form sets on itself (auth-local LoginMethod).
  boneLabel: { height: 14, width: 36, borderRadius: 4 },
  boneAside: { height: 13, width: 60, borderRadius: 4 },
  // a row of text: the forgotten-password link, the remember-me line
  boneRow: {
    display: 'flex',
    height: 20,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  boneRowStart: { justifyContent: 'flex-start' },
  boneBox: { width: 16, height: 16, borderRadius: 4 },
  boneWords: { height: 13, width: 128, borderRadius: 4 },
  boneField: { height: 44, borderRadius: 11 },
  boneButton: { height: 40, borderRadius: 8, marginTop: 6 },
  boneForm: { display: 'flex', flexDirection: 'column', gap: 18 },
  boneStack: { display: 'flex', flexDirection: 'column', gap: 8 },
  renderer: { display: 'flex', flexDirection: 'column', gap: 16, marginTop: 24 },
})

export function MethodRenderer({
  method,
  onAuthenticated,
  onRenewal,
  prefill,
}: {
  method: LoginMethod & { mode: 'component' }
  onAuthenticated: () => void
  onRenewal: (ticket: string) => void
  prefill: { readonly email: string; readonly publicPassword: string } | undefined
}) {
  // Two ways a driver can fail to draw its form, one thing to say about
  // them: not in this build, or throwing. From the doorstep both mean this
  // way in is not working - use another, which is the way back above.
  const unavailable = (
    <div
      data-testid="login-renderer"
      data-renderer="missing"
      {...stylex.props(pageStyles.notice, pageStyles.noticeDanger)}
    >
      <CircleAlertIcon
        size={18}
        aria-hidden
        {...stylex.props(pageStyles.noticeIcon, pageStyles.noticeDangerIcon)}
      />
      <span {...stylex.props(pageStyles.noticeWords)}>
        <span {...stylex.props(pageStyles.noticeTitle)}>{m.login_rendererMissing()}</span>
      </span>
    </div>
  )
  return (
    <div {...stylex.props(styles.renderer)}>
      {/* by the driver's type, through the platform's surface component, so
          a renderer that throws is caught and reported as `login:<type>` */}
      <PluginSurface
        surface={{ kind: 'login', id: method.type }}
        props={{
          method,
          onAuthenticated,
          onRenewal,
          ...(prefill === undefined
            ? {}
            : { prefill: { email: prefill.email, password: prefill.publicPassword } }),
        }}
        loading={
          <div data-testid="login-renderer-waiting" aria-busy {...stylex.props(styles.boneForm)}>
            <div {...stylex.props(styles.boneStack)}>
              <Skeleton className={stylex.props(styles.boneLabel).className} />
              <Skeleton className={stylex.props(styles.boneField).className} />
            </div>
            <div {...stylex.props(styles.boneStack)}>
              <div {...stylex.props(styles.boneRow)}>
                <Skeleton className={stylex.props(styles.boneLabel).className} />
                <Skeleton className={stylex.props(styles.boneAside).className} />
              </div>
              <Skeleton className={stylex.props(styles.boneField).className} />
              {/* the line a refusal is said on, empty until there is one */}
              <div />
            </div>
            <div {...stylex.props(styles.boneRow, styles.boneRowStart)}>
              <Skeleton className={stylex.props(styles.boneBox).className} />
              <Skeleton className={stylex.props(styles.boneWords).className} />
            </div>
            {/* where a challenge would stand, empty until one is asked for */}
            <div />
            <Skeleton className={stylex.props(styles.boneButton).className} />
          </div>
        }
        fallback={() => unavailable}
        missing={unavailable}
      />
    </div>
  )
}

/** when a page of this window last asked by itself; drawn anew it is another page, and would ask again */
let askedAt = Number.NEGATIVE_INFINITY
const ONCE_IN = 10_000

/**
 * A sign-in page a server drew without its ways in: it could not read them,
 * so it handed over none of their renderers. Only such a page mounts this,
 * and only a server-drawn page has the router it asks: it asks the server to
 * draw the page again, once on its own and then on the reader's retry, and
 * the server hands over exactly the renderers the list it reads names.
 */
export function UnreadWaysIn({ header, waiting }: { header: ReactNode; waiting: ReactNode }) {
  const revalidator = useRevalidator()
  const [asked, setAsked] = useState(false)
  useEffect(() => {
    if (asked) return
    setAsked(true)
    if (Date.now() - askedAt < ONCE_IN) return
    askedAt = Date.now()
    void revalidator.revalidate()
  }, [asked, revalidator])
  if (!asked || revalidator.state !== 'idle') return <>{waiting}</>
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
            onClick={() => void revalidator.revalidate()}
          >
            {commonMessages.action_retry()}
          </button>
        }
      />
    </div>
  )
}
