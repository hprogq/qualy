'use client'
import * as stylex from '@stylexjs/stylex'
import { AsidePart } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PageLink, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { authApi } from '../api.ts'
import { safetyOf } from './safety.ts'
import { safetySays } from './safety-words.ts'
import { SafetyRing } from './SafetyRing.tsx'
import * as m from '#messages'

// How well the account is kept, in short, beside who the reader is.

const styles = stylex.create({
  line: { display: 'flex', alignItems: 'center', gap: 14 },
  says: { fontSize: 13, lineHeight: '19px', color: tokens.surfaceMutedForeground },
})

export default function SafetyAside() {
  const query = useApiQuery(authApi)
  const own = useQuery(query.self.getSelf.queryOptions()).data
  const ways = useQuery(query.self.listSelfEntrances.queryOptions()).data
  if (own === undefined || ways === undefined) return null
  const safety = safetyOf(own, ways.entrances)
  return (
    <AsidePart
      name={m.safety_title()}
      tools={
        <PageLink
          page="auth/account-security"
          unavailable={null}
          className={stylex.props(linkStyles.link).className}
        >
          {m.safety_look()}
        </PageLink>
      }
    >
      <div {...stylex.props(styles.line)}>
        <SafetyRing safety={safety} size={60} />
        <span {...stylex.props(styles.says)}>{safetySays(safety)}</span>
      </div>
    </AsidePart>
  )
}
