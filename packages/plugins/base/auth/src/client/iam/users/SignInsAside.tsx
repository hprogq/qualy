'use client'
import * as stylex from '@stylexjs/stylex'
import { deviceWords } from '@qualy/auth-contract/user-agent'
import { AsidePart } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { PersonContext } from '@qualy/ui-contract'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useWhen } from '@qualy/web-runtime/when'
import { SIGN_INS_SIDE } from '../../../sides.ts'
import { authApi } from '../../api.ts'
import { personRead } from './reads.ts'
import { attemptWords, signInsRead } from './SignInsSide.tsx'
import * as m from '#messages'

/** as many of the latest as are told beside who they are */
const LATEST = 4

const styles = stylex.create({
  line: {
    paddingBlock: 8,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '20px',
  },
  top: { display: 'flex', justifyContent: 'space-between', gap: 10 },
  quiet: { color: tokens.mutedForeground },
  bad: { color: tokens.warningForeground },
  under: { display: 'block', fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
})

/** how somebody last came in, for whoever administers their account */
export default function SignInsAside({
  context: { userId, onSection },
}: {
  context: PersonContext
}) {
  const query = useApiQuery(authApi)
  const when = useWhen()
  const person = useQuery(query.identity.getUser.queryOptions(personRead(userId)))
  const allowed = person.data?.accountManageable === true
  const latest = useQuery({
    ...query.identity.listUserSignIns.queryOptions(signInsRead(userId, 1, LATEST)),
    enabled: allowed,
  })
  const items = latest.data?.items ?? []
  if (!allowed || latest.data === undefined) return null
  return (
    <AsidePart
      name={m.activity_signIns()}
      {...(items.length === 0
        ? {}
        : {
            tools: (
              <button
                type="button"
                onClick={() => onSection(SIGN_INS_SIDE)}
                {...stylex.props(linkStyles.link)}
              >
                {m.panel_all()}
              </button>
            ),
          })}
    >
      {items.length === 0 ? (
        <span {...stylex.props(styles.quiet)}>{m.signIns_empty()}</span>
      ) : (
        items.map((attempt) => (
          <div key={attempt.id} {...stylex.props(styles.line)}>
            <span {...stylex.props(styles.top)}>
              {when.lately(Date.parse(attempt.occurredAt))}
              <span {...stylex.props(attempt.outcome === 'success' ? styles.quiet : styles.bad)}>
                {attemptWords(attempt.outcome)}
              </span>
            </span>
            <span {...stylex.props(styles.under)}>
              {deviceWords(attempt.userAgent) ?? m.sessions_unknownDevice()}
            </span>
          </div>
        ))
      )}
    </AsidePart>
  )
}
