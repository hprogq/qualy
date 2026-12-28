import { UNITS_LOG } from '../reads.ts'
import { StructureHand } from './StructureHand.tsx'
import {
  AsidePart,
  ContentsGap,
  ContentsLine,
  ContentsWaits,
  FactWaits,
  FolioAside,
  FolioBody,
  FolioHead,
  FolioLine,
  FolioPage,
  FolioSheet,
  FolioSplit,
  FolioTabs,
  HandWaits,
  KeyWaits,
} from '@qualy/ui/folio'
import { AtWidth } from '@qualy/ui/at-width'
import { Outline, Words } from '@qualy/ui/outline'
import { Tabs } from '@qualy/ui/tabs'
import { actLog } from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import { UiSlot, usePageQueryState, useSlotOffered, useWayBack } from '@qualy/web-runtime'
import { Seek } from '@qualy/web-table/seek'
import { UnitSeek } from '@qualy/web-table/unit-seek'
import { WaitingClaims, WaitingPlain } from '@qualy/web-table/waiting'
import { ExportStructure } from './ExportStructure.tsx'
import { ChartWaits } from './StructureChart.tsx'
import { unitColumns } from './unit-columns.ts'
import * as m from '#messages'

// The organization before its units are here: what is known of the page by
// name, and the units as they are going to stand in it.

/** as deep as units usually stand, the nearest ones first */
const DEPTHS = [0, 1, 2, 3, 4, 4, 4, 4, 3, 2, 3, 4, 4, 1, 1]

const nothing = () => {}
const waits = () => Promise.resolve()

export function StructureWaiting() {
  const readable = useSlotOffered(actLog)
  const [nodeId] = usePageQueryState('node')
  const [view] = usePageQueryState('view')
  const [tab] = usePageQueryState('tab')
  const log = view === 'log' && readable
  const bin = view === 'bin'
  const one = !log && !bin && nodeId !== ''
  const list = tab === 'list'
  const back = useWayBack({
    page: 'org/page',
    label: commonMessages.action_backTo({ name: m.navigation_organization() }),
  })
  const whole = !one && !log && !bin
  const sheet = (
    <FolioSheet>
      <Outline label={commonMessages.state_loading()}>
        <FolioHead
          ruled={one || log || bin}
          page={m.navigation_organization()}
          title={
            one ? <Words w={108} h={16} /> : log ? m.log() : bin ? m.bin_title() : m.units_all()
          }
          contentsLabel={m.units_choose()}
          {...(log || bin
            ? {}
            : {
                tools: (
                  <>
                    {!one && (
                      // a field of the same height on a phone alone
                      <AtWidth below={768}>
                        <Seek label={m.unitName()} sought="" onSeek={nothing} />
                      </AtWidth>
                    )}
                    {!one && <ExportStructure />}
                    <KeyWaits w={one ? 104 : 132} />
                  </>
                ),
              })}
        />
        {one ? (
          <FolioSplit>
            <FolioBody>
              <WaitingPlain
                width={560}
                columns={[
                  { key: 'name', name: m.unitsUnder() },
                  { key: 'type', name: m.typeColumn(), width: 88 },
                  { key: 'people', name: m.people(), width: 148 },
                ]}
              />
            </FolioBody>
            <FolioAside label={m.unit_about()}>
              <AsidePart first>
                <FactWaits names={[m.people(), m.unitsBelow(), m.createdAt()]} />
              </AsidePart>
            </FolioAside>
          </FolioSplit>
        ) : log ? (
          <FolioBody>
            <UiSlot token={actLog} context={UNITS_LOG} />
          </FolioBody>
        ) : bin ? (
          <FolioBody>
            <WaitingPlain
              width={760}
              columns={[
                { key: 'name', name: m.unit(), waits: 'two' },
                { key: 'where', name: m.bin_where(), width: 300 },
                { key: 'when', name: m.bin_when(), width: 164 },
              ]}
            />
          </FolioBody>
        ) : (
          <>
            <AtWidth from={768}>
              <Tabs variant="line" value={list ? 'list' : 'chart'}>
                <FolioLine>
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
            <FolioBody>
              <AtWidth from={768}>
                {list ? <WaitingClaims columns={unitColumns()} /> : <ChartWaits />}
              </AtWidth>
              <AtWidth below={768}>
                <HandWaits rows={9} />
              </AtWidth>
            </FolioBody>
          </>
        )}
      </Outline>
    </FolioSheet>
  )
  return (
    <FolioPage
      title={m.navigation_organization()}
      opened={whole ? '' : log || bin ? view : nodeId}
      back={back}
      tools={
        // it looks through lines that are not here yet
        <div inert>
          <UnitSeek tree={{ sought: '', setSought: nothing }} />
        </div>
      }
      lines={
        <>
          <ContentsLine
            id="all"
            tall
            strong
            name={m.units_all()}
            chosen={!log && !bin && !one}
            onPick={nothing}
          />
          {readable && <ContentsLine id="log" name={m.log()} chosen={log} onPick={nothing} />}
          {bin && <ContentsLine id="bin" name={m.bin_title()} chosen onPick={nothing} />}
          <ContentsGap />
          <ContentsWaits depths={DEPTHS} />
        </>
      }
    >
      {whole && view !== 'all' ? (
        <>
          <AtWidth from={768}>{sheet}</AtWidth>
          <AtWidth below={768}>
            <StructureHand
              shape={null}
              readable={readable}
              deleted={null}
              ways={{ all: 'all', log: 'log', bin: 'bin' }}
              refresh={waits}
              onShow={nothing}
              onOpen={nothing}
              onAct={nothing}
            />
          </AtWidth>
        </>
      ) : (
        sheet
      )}
    </FolioPage>
  )
}
