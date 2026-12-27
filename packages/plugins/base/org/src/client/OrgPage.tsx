'use client'
import { useMemo, useState } from 'react'
import {
  ContentsGap,
  ContentsLine,
  FolioBody,
  FolioHead,
  FolioPage,
  FolioSheet,
} from '@qualy/ui/folio'
import { OutlineLines } from '@qualy/ui/outline'
import { actLog, type ActLogContext } from '@qualy/ui-contract'
import {
  LoadFailure,
  ScreenFill,
  UiSlot,
  useApiQuery,
  usePageQueryState,
  usePageQueryUpdate,
  usePageTitle,
  useSlotOffered,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { UnitSeek } from '@qualy/web-table/unit-seek'
import { UnitTreeLines } from '@qualy/web-table/unit-tree-lines'
import { useUnitTree } from '@qualy/web-table/use-unit-tree'
import { orgApi } from './api.ts'
import { binPage } from './reads.ts'
import type { OrgShape } from './shape.ts'
import type { UnitAct } from './structure/acts.ts'
import { BinSheet } from './structure/BinSheet.tsx'
import { UnitDialogs } from './structure/UnitDialogs.tsx'
import { UnitSheet } from './structure/UnitSheet.tsx'
import { treeUnits } from './structure/units-of.ts'
import { WholeSheet } from './structure/WholeSheet.tsx'
import { useStructure } from './use-structure.ts'
import * as m from '#messages'

// The organization: every unit at once, or one of them with the units under
// it. The tree of them all is the contents of the page, whatever is open.

const LOG = 'log'
const BIN = 'bin'
/** so many lines of the tree stand open until somebody opens more */
const AT_FIRST = 40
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
  return (
    <>
      <FolioPage
        title={m.navigation_organization()}
        opened={log ? LOG : binned ? BIN : (node?.id ?? '')}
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
              <UiSlot token={actLog} context={{ kinds: ['org.node'] } satisfies ActLogContext} />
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
        ) : (
          <WholeSheet shape={shape} refresh={refresh} onOpen={open} onAct={setAct} />
        )}
      </FolioPage>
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
    </>
  )
}

export default function OrgPage() {
  usePageTitle(m.navigation_organization())
  const { shape, failure, reading, refresh } = useStructure()
  return (
    <>
      <ScreenFill from="tablet" />
      {shape !== undefined ? (
        <Structure shape={shape} refresh={refresh} />
      ) : (
        <FolioPage title={m.navigation_organization()} opened="">
          <FolioSheet>
            <FolioHead
              ruled
              page={m.navigation_organization()}
              title={m.navigation_organization()}
            />
            <FolioBody inset>
              {failure === null ? (
                <OutlineLines />
              ) : (
                <LoadFailure failure={failure} retrying={reading} onRetry={() => void refresh()} />
              )}
            </FolioBody>
          </FolioSheet>
        </FolioPage>
      )}
    </>
  )
}
