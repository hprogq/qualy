'use client'
import * as stylex from '@stylexjs/stylex'
import { AsidePart } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { PersonContext } from '@qualy/ui-contract'
import { PageLink, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { ROUNDS_SIDE } from '../../person-sides.ts'
import { assessmentApi } from '../api.ts'
import { membershipWords } from './membership-words.ts'
import { personRecordsRead } from './reads.ts'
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
  name: { overflowWrap: 'anywhere', textUnderlineOffset: 3 },
})

/** the rounds somebody last took part in; nothing where there are none */
export default function RoundsAside({
  context: { userId, onSection },
}: {
  context: PersonContext
}) {
  const query = useApiQuery(assessmentApi)
  const read = useQuery(
    query.assessment.listUserBatches.queryOptions(personRecordsRead(userId, 1, LATEST)),
  )
  const items = read.data?.items ?? []
  if (items.length === 0) return null
  return (
    <AsidePart
      name={m.person_batchesTab()}
      tools={
        <button
          type="button"
          onClick={() => onSection(ROUNDS_SIDE)}
          {...stylex.props(linkStyles.link)}
        >
          {m.person_all()}
        </button>
      }
    >
      {items.map(({ batch, membership }) => (
        <div key={batch.id} {...stylex.props(styles.line)}>
          <PageLink
            page="assessment/batch"
            params={{ batchId: batch.id }}
            className={stylex.props(linkStyles.link, styles.name).className}
          >
            {batch.name}
          </PageLink>
          <span {...stylex.props(styles.under)}>
            <span>{membership.anchorNodeName ?? m.person_anchorGone()}</span>
            <span>{membershipWords(membership.status)}</span>
          </span>
        </div>
      ))}
    </AsidePart>
  )
}
