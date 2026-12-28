import * as stylex from '@stylexjs/stylex'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { FolioBody, FolioHead, FolioLine, FolioSheet, FolioTabs } from '@qualy/ui/folio'
import { Tabs } from '@qualy/ui/tabs'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { usePageQueryState, usePageQueryUpdate } from '@qualy/web-runtime'
import { Seek } from '@qualy/web-table/seek'
import { useTablePlace } from '@qualy/web-table/use-place'
import { aboveOf, type OrgShape } from '../shape.ts'
import type { OnAct } from './acts.ts'
import { ExportStructure } from './ExportStructure.tsx'
import { NewUnits } from './NewUnits.tsx'
import { StructureChart } from './StructureChart.tsx'
import { UnitsTable } from './UnitsTable.tsx'
import * as m from '#messages'

// Every unit at once: drawn by how many people are in each, or listed. In the
// hand there is the list alone.

const styles = stylex.create({
  tail: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 8, fontSize: 14 },
  path: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
})

export function WholeSheet({
  shape,
  refresh,
  onOpen,
  onAct,
}: {
  shape: OrgShape
  refresh: () => Promise<unknown>
  onOpen: (id: string) => void
  onAct: OnAct
}) {
  const [tab] = usePageQueryState('tab')
  const [from] = usePageQueryState('top')
  const write = usePageQueryUpdate()
  const { place, go } = useTablePlace()
  const root = shape.roots[0]
  const list = tab === 'list'
  const top = shape.byId.get(from) ?? root
  const zoom = (id: string | null) =>
    write({ top: id === null || id === root?.id ? '' : id }, { history: 'push' })
  const seek = (
    <Seek label={m.unitName()} sought={place.search} onSeek={(search) => go({ search })} />
  )
  const table = (
    <UnitsTable
      shape={shape}
      mayAct={shape.nodes.some((node) => node.manageable)}
      onOpen={onOpen}
      onAct={onAct}
    />
  )
  return (
    <FolioSheet>
      <FolioHead
        page={m.navigation_organization()}
        title={m.units_all()}
        contentsLabel={m.units_choose()}
        tools={list ? seek : <AtWidth below={768}>{seek}</AtWidth>}
        keys={
          <>
            <ExportStructure />
            {root?.manageable === true && (
              <NewUnits shape={shape} parent={root} refresh={refresh} onAct={onAct} />
            )}
          </>
        }
      />
      <AtWidth from={768}>
        <Tabs
          variant="line"
          value={list ? 'list' : 'chart'}
          onValueChange={(next) => write({ tab: next === 'list' ? 'list' : '' })}
        >
          <FolioLine
            {...(list || top === undefined || top === root
              ? {}
              : {
                  tail: (
                    <span {...stylex.props(styles.tail)}>
                      <span {...stylex.props(styles.path)}>
                        {[...aboveOf(shape, top.id), top].map(({ name }) => name).join(' / ')}
                      </span>
                      <Button variant="outline" size="sm" onClick={() => zoom(top.parentId)}>
                        {m.chart_up()}
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => onOpen(top.id)}>
                        {m.chart_open()}
                      </Button>
                    </span>
                  ),
                })}
          >
            <FolioTabs
              label={m.units_views()}
              chosen={list ? 'list' : 'chart'}
              tabs={[
                { value: 'chart', name: m.units_chart() },
                { value: 'list', name: m.units_list() },
              ]}
            />
          </FolioLine>
        </Tabs>
      </AtWidth>
      {list || top === undefined ? (
        table
      ) : (
        <>
          <AtWidth from={768}>
            <FolioBody>
              <StructureChart
                key={top.id}
                shape={shape}
                top={top}
                onOpen={onOpen}
                onZoom={(id) => zoom(id)}
              />
            </FolioBody>
          </AtWidth>
          <AtWidth below={768}>{table}</AtWidth>
        </>
      )}
    </FolioSheet>
  )
}
