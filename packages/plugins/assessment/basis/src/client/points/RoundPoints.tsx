'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ListChecksIcon, PlusIcon } from 'lucide-react'
import type { RoundSettingContext } from '@qualy/plugin-assessment/surfaces'
import { Button } from '@qualy/ui/button'
import { Nothing } from '@qualy/ui/nothing'
import { HandWaits } from '@qualy/ui/folio'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { PointRows } from './PointRows.tsx'
import { POINTS_MOST, usePointLists } from './use-points.ts'
import * as m from '#messages'

const styles = stylex.create({
  key: {
    width: { default: 'auto', [breakpoints.phone]: '100%' },
    height: { default: null, [breakpoints.phone]: 48 },
  },
})

/** the points every claim of a round is judged by, whatever question it answers */
export default function RoundPoints({ context }: { context: RoundSettingContext }) {
  const { batch, editable, draw } = context
  const lists = usePointLists(batch.id)
  const failure = useLoadFailure()
  const [adding, setAdding] = useState(false)
  const list = lists.data?.round
  const many = list?.points.length ?? 0
  const add = editable && list !== undefined && many < POINTS_MOST && (
    <Button
      onClick={() => setAdding(true)}
      data-testid="point-add"
      className={stylex.props(styles.key).className}
    >
      <PlusIcon aria-hidden />
      {m.point_add()}
    </Button>
  )
  return draw({
    note: m.points_roundNote(),
    ...(add ? { tools: add } : {}),
    list: true,
    children:
      list === undefined ? (
        lists.isError ? (
          <LoadFailure
            size="section"
            failure={failure.of(lists.error)}
            onRetry={() => void lists.refetch()}
            retrying={lists.isFetching}
          />
        ) : (
          <HandWaits end={false} rows={4} />
        )
      ) : many === 0 && !adding ? (
        <Nothing fills icon={ListChecksIcon} title={m.points_none()} says={m.points_noneHint()} />
      ) : (
        <PointRows
          batchId={batch.id}
          itemId={null}
          list={list}
          editable={editable}
          adding={adding}
          onAdded={() => setAdding(false)}
        />
      ),
  })
}
