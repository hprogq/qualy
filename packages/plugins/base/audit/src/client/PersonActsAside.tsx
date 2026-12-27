'use client'
import * as stylex from '@stylexjs/stylex'
import { AsidePart, AsideWaits } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { PersonContext } from '@qualy/ui-contract'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useReaderZone, useWhen } from '@qualy/web-runtime/when'
import { ACTS_SIDE } from '../sides.ts'
import { auditApi } from './api.ts'
import { PERSON } from './person.ts'
import { actorWord, actWord } from './words.ts'
import * as m from '#messages'

/** as many of the latest as are told beside who they are */
const LATEST = 3

const styles = stylex.create({
  line: {
    paddingBlock: 8,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '20px',
  },
  under: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 12,
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
  },
  none: { color: tokens.mutedForeground },
})

/** what was last done to somebody's account */
export default function PersonActsAside({
  context: { userId, onSection },
}: {
  context: PersonContext
}) {
  const query = useApiQuery(auditApi)
  const when = useWhen()
  const zone = useReaderZone()
  const read = useQuery(
    query.audit.listAuditActs.queryOptions({
      query: { zone, targetKind: PERSON, targetId: userId, page: '1', limit: String(LATEST) },
    }),
  )
  const acts = read.data?.items
  if (read.isError && acts === undefined) return null
  return (
    <AsidePart
      name={m.userEvents_title()}
      {...(acts === undefined || acts.length === 0
        ? {}
        : {
            tools: (
              <button
                type="button"
                onClick={() => onSection(ACTS_SIDE)}
                {...stylex.props(linkStyles.link)}
              >
                {m.userEvents_all()}
              </button>
            ),
          })}
    >
      {acts === undefined && <AsideWaits />}
      {acts?.length === 0 && (
        <span {...stylex.props(styles.none)}>{m.userEvents_emptyAbout()}</span>
      )}
      {acts?.map((act) => (
        <div key={act.id} {...stylex.props(styles.line)}>
          {actWord(act)}
          <span {...stylex.props(styles.under)}>
            <span>{actorWord(act.actor)}</span>
            <span>{when.lately(Date.parse(act.at))}</span>
          </span>
        </div>
      ))}
    </AsidePart>
  )
}
