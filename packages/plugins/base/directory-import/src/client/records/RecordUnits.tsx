import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Building2Icon } from 'lucide-react'
import { AtWidth } from '@qualy/ui/at-width'
import { FolioBody, FolioNote, HandLine } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useObjectVisit } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { ListFoot } from '@qualy/web-table/list-foot'
import { PlainTable } from '@qualy/web-table/plain-table'
import type { directoryApi } from '../api.ts'
import * as m from '#messages'

const ROWS = 50

type Node = ApiResult<typeof directoryApi, 'directory', 'getUserImport'>['nodes'][number]

const styles = stylex.create({
  path: { overflowWrap: 'anywhere' },
  soft: { color: tokens.surfaceMutedForeground },
  quiet: { color: tokens.mutedForeground },
})

/** the units its rows stand at, made for them or there already */
export function RecordUnits({ nodes, hidden }: { nodes: readonly Node[]; hidden: number }) {
  const visit = useObjectVisit()
  const [page, setPage] = useState(1)
  const rows = nodes.slice((page - 1) * ROWS, page * ROWS)
  const open = ({ orgNodeId, present }: Node) =>
    orgNodeId === null || !present ? undefined : visit({ type: 'org.node', id: orgNodeId })
  const made = ({ disposition }: Node) =>
    disposition === 'created' ? m.record_created() : m.rec_reused()
  const now = ({ present }: Node) => (present ? m.record_nodePresent() : m.record_nodeGone())
  return (
    <>
      <FolioBody data-testid="import-units">
        {hidden > 0 && <FolioNote>{m.record_hiddenNodes({ count: hidden })}</FolioNote>}
        {nodes.length === 0 ? (
          <Nothing icon={Building2Icon} title={m.rec_noUnits()} />
        ) : (
          <>
            <AtWidth from={768}>
              <PlainTable
                label={m.rec_unitsSide()}
                width={600}
                rows={rows}
                rowKey={({ id }) => id}
                onOpen={(row) => open(row)?.()}
                columns={[
                  { key: 'path', name: m.rec_unit() },
                  { key: 'made', name: m.record_columnOutcome(), width: 104 },
                  { key: 'now', name: m.record_columnStanding(), width: 104 },
                ]}
                cell={(row, column) =>
                  column === 'path' ? (
                    <span {...stylex.props(styles.path)}>{row.path}</span>
                  ) : column === 'made' ? (
                    <span {...stylex.props(styles.soft)}>{made(row)}</span>
                  ) : (
                    <span {...stylex.props(row.present ? styles.soft : styles.quiet)}>
                      {now(row)}
                    </span>
                  )
                }
              />
            </AtWidth>
            <AtWidth below={768}>
              {rows.map((row) => (
                <HandLine
                  key={row.id}
                  name={row.path.split(' / ').at(-1)}
                  under={row.path}
                  end={
                    <>
                      {made(row)}
                      <br />
                      {now(row)}
                    </>
                  }
                  onOpen={open(row)}
                />
              ))}
            </AtWidth>
          </>
        )}
      </FolioBody>
      <ListFoot
        page={page}
        size={ROWS}
        total={nodes.length}
        moves={{ go: ({ page: next }) => setPage(next ?? 1) }}
        label={m.rec_unitsSide()}
        shown={m.rec_shown}
        picked={null}
        onDrop={() => {}}
      />
    </>
  )
}
