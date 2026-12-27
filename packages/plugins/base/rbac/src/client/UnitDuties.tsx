'use client'
import * as stylex from '@stylexjs/stylex'
import { AsidePart } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { Skeleton } from '@qualy/ui/skeleton'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { UnitAsideContext } from '@qualy/ui-contract'
import { ObjectLink, useApiQuery } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useQuery } from '@qualy/web-runtime/query'
import { accessApi } from './api.ts'
import * as m from '#messages'

// Who holds which duty over a unit, beside the unit: given right there, or
// above it over everything below. Every name leads to the person.

const styles = stylex.create({
  duties: {
    display: 'grid',
    gridTemplateColumns: 'auto minmax(0, 1fr)',
    columnGap: 18,
    rowGap: 10,
    margin: 0,
  },
  duty: { display: 'contents' },
  role: { minWidth: 0, maxWidth: 116, color: tokens.mutedForeground },
  names: { minWidth: 0, margin: 0 },
  unit: { display: 'block', fontSize: 12.5, lineHeight: '18px' },
  quiet: { color: tokens.mutedForeground },
  bones: { display: 'flex', flexDirection: 'column', gap: 10 },
  bone: { width: '78%', height: 16 },
})

type Duty = ApiResult<typeof accessApi, 'access', 'getUnitDuties'>['duties'][number]

function Duties({ of, placed }: { of: readonly Duty[]; placed: boolean }) {
  return (
    <dl {...stylex.props(styles.duties)}>
      {of.map((duty) => (
        <div key={`${duty.unit.id} ${duty.role.id}`} {...stylex.props(styles.duty)}>
          <dt {...stylex.props(styles.role)}>
            {duty.role.name}
            {placed && <span {...stylex.props(styles.unit)}>{duty.unit.name}</span>}
          </dt>
          <dd {...stylex.props(styles.names)}>
            {duty.holders.map((holder, at) => (
              <span key={holder.userId}>
                {at > 0 && m.duties_and()}
                <ObjectLink
                  object={{ type: 'auth.user', id: holder.userId }}
                  className={stylex.props(linkStyles.link).className}
                >
                  {holder.displayName}
                </ObjectLink>
              </span>
            ))}
            {duty.total > duty.holders.length && (
              <span {...stylex.props(styles.quiet)}> {m.duties_all({ total: duty.total })}</span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export default function UnitDuties({ context: { unitId } }: { context: UnitAsideContext }) {
  const query = useApiQuery(accessApi)
  const read = useQuery(query.access.getUnitDuties.queryOptions({ params: { orgNodeId: unitId } }))
  // told or left out: the page is about the unit, and goes on without it
  if (read.isError && read.data === undefined) return null
  if (read.data === undefined) {
    return (
      <AsidePart name={m.duties_here()}>
        <div {...stylex.props(styles.bones)}>
          <Skeleton className={stylex.props(styles.bone).className} />
          <Skeleton className={stylex.props(styles.bone).className} />
        </div>
      </AsidePart>
    )
  }
  const here = read.data.duties.filter((duty) => duty.unit.id === unitId)
  const above = read.data.duties.filter((duty) => duty.unit.id !== unitId)
  return (
    <>
      <AsidePart name={m.duties_here()}>
        {here.length === 0 ? (
          <span {...stylex.props(styles.quiet)}>{m.duties_none()}</span>
        ) : (
          <Duties of={here} placed={false} />
        )}
      </AsidePart>
      {above.length > 0 && (
        <AsidePart name={m.duties_above()}>
          <Duties of={above} placed />
        </AsidePart>
      )}
    </>
  )
}
