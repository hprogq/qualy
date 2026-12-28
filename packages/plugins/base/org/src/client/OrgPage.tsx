'use client'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { AtWidth } from '@qualy/ui/at-width'
import {
  ContentsGap,
  ContentsLine,
  FolioBody,
  FolioHead,
  FolioPage,
  FolioSheet,
} from '@qualy/ui/folio'
import { actLog } from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  LoadFailure,
  ScreenFill,
  UiSlot,
  useApiQuery,
  usePageQueryState,
  usePageQueryUpdate,
  usePageTitle,
  useSlotOffered,
  useWayBack,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { cardedAt } from '@qualy/web-table/unit-cards'
import { UnitSeek } from '@qualy/web-table/unit-seek'
import { UnitTreeLines } from '@qualy/web-table/unit-tree-lines'
import { useUnitTree } from '@qualy/web-table/use-unit-tree'
import { orgApi } from './api.ts'
import { binPage, UNITS_LOG } from './reads.ts'
import type { OrgShape } from './shape.ts'
import type { UnitAct } from './structure/acts.ts'
import { BinSheet } from './structure/BinSheet.tsx'
import { StructureWaiting } from './structure/StructureWaiting.tsx'
import { StructureHand } from './structure/StructureHand.tsx'
import { UnitSheet } from './structure/UnitSheet.tsx'
import { treeUnits } from './structure/units-of.ts'
import { WholeSheet } from './structure/WholeSheet.tsx'
import { useStructure } from './use-structure.ts'
import * as m from '#messages'

// The organization: every unit at once, or one of them with the units under
// it. The tree of them all is the contents of the page, whatever is open.

const LOG = 'log'
const BIN = 'bin'
/** the list of all of them, which is opened in the hand: the page begins with its contents there */
const ALL = 'all'
/** so many lines of the tree stand open until somebody opens more */
const AT_FIRST = 40

/** the windows for whatever is asked for with some units: none of them opens by itself */
const loadDialogs = () => import('./structure/UnitDialogs.tsx')
const UnitDialogs = lazy(() => loadDialogs().then((one) => ({ default: one.UnitDialogs })))
/** how long the page stands before they are fetched */
const SETTLED_MS = 800
/** so few units are found by reading down them */
const FEW = 12

/** what an address of this page may say; choosing anything else begins it anew */
const NOWHERE = {
  node: '',
  view: '',
  tab: '',
  top: '',
  q: '',
  f: '',
  sort: '',
  page: '',
  cols: '',
  unit: '',
}

function Structure({ shape, refresh }: { shape: OrgShape; refresh: () => Promise<unknown> }) {
  const query = useApiQuery(orgApi)
  const readable = useSlotOffered(actLog)
  const [view] = usePageQueryState('view', '', { history: 'push' })
  const [nodeId] = usePageQueryState('node', '', { history: 'push' })
  const write = usePageQueryUpdate()
  const [act, setAct] = useState<UnitAct | null>(null)
  // a window that was open goes away by itself, and is there until it has
  const [asked, setAsked] = useState(false)
  if (act !== null && !asked) setAsked(true)
  useEffect(() => {
    const later = setTimeout(() => void loadDialogs().catch(() => {}), SETTLED_MS)
    return () => clearTimeout(later)
  }, [])
  // what was taken away is the whole organization's, and read at its top
  const mayBin = shape.nodes.some((node) => node.parentId === null && node.manageable)
  const bin = useQuery({
    ...query.org.listDeletedNodes.queryOptions(binPage(1)),
    enabled: mayBin,
  })
  const log = view === LOG && readable
  const binned = view === BIN && mayBin
  const node = log || binned ? undefined : shape.byId.get(nodeId)
  const tree = useUnitTree(
    useMemo(() => treeUnits(shape), [shape]),
    node?.id ?? null,
    { whole: true, atFirst: AT_FIRST },
  )
  const show = (next: Partial<typeof NOWHERE>) =>
    write({ ...NOWHERE, ...next }, { history: 'push' })
  const open = (id: string) => {
    tree.setSought('')
    show({ node: id })
  }
  const whole = !log && !binned && node === undefined
  // a unit is listed on the page of the one over it, or among the contents
  const up =
    node === undefined || cardedAt(shape.nodes, node.id) === null
      ? undefined
      : shape.byId.get(node.parentId ?? '')
  const back = useWayBack({
    page: 'org/page',
    ...(up === undefined ? {} : { search: { node: up.id } }),
    // whichever of them it was opened from
    isIt: () => true,
    label: commonMessages.action_backTo({ name: up?.name ?? m.navigation_organization() }),
  })
  return (
    <>
      <FolioPage
        title={m.navigation_organization()}
        opened={whole ? (view === ALL ? ALL : '') : log ? LOG : binned ? BIN : (node?.id ?? '')}
        back={back}
        {...(shape.people === null ? {} : { note: m.headcount() })}
        {...(shape.nodes.length > FEW ? { tools: <UnitSeek tree={tree} /> } : {})}
        lines={
          <>
            {tree.found === null && (
              <>
                <ContentsLine
                  id="all"
                  tall
                  strong
                  name={m.units_all()}
                  figure={m.figure({ count: shape.nodes.length })}
                  chosen={whole}
                  onPick={() => show({})}
                />
                {readable && (
                  <ContentsLine
                    id={LOG}
                    name={m.log()}
                    chosen={log}
                    onPick={() => show({ view: LOG })}
                  />
                )}
                {mayBin && (
                  <ContentsLine
                    id={BIN}
                    name={m.bin_title()}
                    {...(bin.data === undefined
                      ? {}
                      : { figure: m.figure({ count: bin.data.total }) })}
                    chosen={binned}
                    onPick={() => show({ view: BIN })}
                  />
                )}
                <ContentsGap />
              </>
            )}
            <UnitTreeLines
              tree={tree}
              chosen={node?.id ?? null}
              {...(shape.people === null
                ? {}
                : { figure: ({ within }) => m.figure({ count: within }) })}
              onPick={open}
            />
          </>
        }
      >
        {log ? (
          <FolioSheet>
            <FolioHead
              ruled
              page={m.navigation_organization()}
              title={m.log()}
              contentsLabel={m.units_choose()}
            />
            <FolioBody>
              <UiSlot token={actLog} context={UNITS_LOG} />
            </FolioBody>
          </FolioSheet>
        ) : binned ? (
          <BinSheet shape={shape} refresh={refresh} onOpen={open} />
        ) : node !== undefined ? (
          <UnitSheet
            key={node.id}
            shape={shape}
            node={node}
            refresh={refresh}
            onOpen={open}
            onAct={setAct}
          />
        ) : view === ALL ? (
          <WholeSheet shape={shape} refresh={refresh} onOpen={open} onAct={setAct} />
        ) : (
          <>
            <AtWidth from={768}>
              <WholeSheet shape={shape} refresh={refresh} onOpen={open} onAct={setAct} />
            </AtWidth>
            <AtWidth below={768}>
              <StructureHand
                shape={shape}
                readable={readable}
                deleted={mayBin ? bin.data?.total : null}
                ways={{ all: ALL, log: LOG, bin: BIN }}
                refresh={refresh}
                onShow={(next) => show({ view: next })}
                onOpen={open}
                onAct={setAct}
              />
            </AtWidth>
          </>
        )}
      </FolioPage>
      <Suspense fallback={null}>
        {asked && (
          <UnitDialogs
            shape={shape}
            act={act}
            refresh={refresh}
            onClose={() => setAct(null)}
            onOpen={open}
            onDone={(done) => {
              // the unit that was open is gone: back to the one it stood under
              if (done.kind === 'delete' && node !== undefined && done.ids.includes(node.id))
                show(node.parentId === null ? {} : { node: node.parentId })
            }}
          />
        )}
      </Suspense>
    </>
  )
}

export default function OrgPage() {
  usePageTitle(m.navigation_organization())
  const { shape, failure, reading, refresh } = useStructure()
  return (
    <>
      <ScreenFill />
      {shape !== undefined ? (
        <Structure shape={shape} refresh={refresh} />
      ) : failure === null ? (
        <StructureWaiting />
      ) : (
        <FolioPage title={m.navigation_organization()} opened="">
          <FolioSheet>
            <FolioHead
              ruled
              page={m.navigation_organization()}
              title={m.navigation_organization()}
            />
            <FolioBody inset>
              <LoadFailure failure={failure} retrying={reading} onRetry={() => void refresh()} />
            </FolioBody>
          </FolioSheet>
        </FolioPage>
      )}
    </>
  )
}
