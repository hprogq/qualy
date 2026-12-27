import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { MonitorIcon, SmartphoneIcon } from 'lucide-react'
import { deviceOf, deviceWords } from '@qualy/auth-contract/user-agent'
import { Bone, waveAt, Words } from '@qualy/ui/outline'
import { Status } from '@qualy/ui/screen'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useWhen } from '@qualy/web-runtime/when'
import type { authApi } from '../api.ts'
import * as m from '#messages'

// One browser somebody is signed in with now: what it runs in, the way it came
// in through, from where, and when it was last used.

export type OpenSession = ApiResult<typeof authApi, 'self', 'listSelfSessions'>['items'][number]

const HAND = new Set(['iOS', 'Android', 'HarmonyOS'])

const styles = stylex.create({
  line: {
    display: 'grid',
    gridTemplateColumns: '20px minmax(0, 1fr) auto',
    minHeight: 56,
    alignItems: 'center',
    columnGap: 14,
    paddingBlock: 9,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  glyph: { width: 18, height: 18, strokeWidth: 1.8 },
  words: { minWidth: 0 },
  device: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 9, rowGap: 2 },
  name: { fontWeight: 600 },
  under: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: { default: 14, [breakpoints.phone]: 10 },
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
  },
})

export function SessionLine({
  session,
  here,
  act,
}: {
  session: OpenSession
  /** what the one in hand is called */
  here: string
  /** what may be done with another one */
  act?: ReactNode
}) {
  const when = useWhen()
  const { system } = deviceOf(session.userAgent)
  const Glyph = system !== null && HAND.has(system) ? SmartphoneIcon : MonitorIcon
  return (
    <div
      data-session={session.id}
      data-current={session.current || undefined}
      {...stylex.props(styles.line)}
    >
      <Glyph aria-hidden {...stylex.props(styles.glyph)} />
      <span {...stylex.props(styles.words)}>
        <span {...stylex.props(styles.device)}>
          <span {...stylex.props(styles.name)}>
            {deviceWords(session.userAgent) ?? m.sessions_unknownDevice()}
          </span>
          {session.current && <Status tone="ok">{here}</Status>}
        </span>
        <span {...stylex.props(styles.under)}>
          <span>{session.entrance?.name ?? m.sessions_entranceGone()}</span>
          {session.clientIp !== null && <span>{session.clientIp}</span>}
          <span>
            {m.sessions_active({
              when: when.lately(Date.parse(session.lastUsedAt ?? session.createdAt)),
            })}
          </span>
        </span>
      </span>
      {!session.current && act}
    </div>
  )
}

/** the same before they are here; somebody is signed in with one or two */
export function SessionsWaiting() {
  return (
    <div aria-hidden>
      {[112, 88].map((width, at) => (
        <div key={width} {...stylex.props(styles.line, waveAt(at))}>
          <Bone w={18} h={18} />
          <span {...stylex.props(styles.words)}>
            <span {...stylex.props(styles.device)}>
              <Words w={width} />
            </span>
            <span {...stylex.props(styles.under)}>
              <Words w={width * 1.9} h={9} />
            </span>
          </span>
        </div>
      ))}
    </div>
  )
}
