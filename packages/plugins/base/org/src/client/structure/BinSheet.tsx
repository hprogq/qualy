import * as stylex from '@stylexjs/stylex'
import { Trash2Icon } from 'lucide-react'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { FolioBody, FolioHead, FolioSheet } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { OutlineTable } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { useList } from '@qualy/web-i18n'
import {
  useApi,
  useApiMutation,
  useApiQuery,
  useLoadFailure,
  usePageQueryState,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useWhen } from '@qualy/web-runtime/when'
import { ListFoot } from '@qualy/web-table/list-foot'
import { PlainTable } from '@qualy/web-table/plain-table'
import { orgApi } from '../api.ts'
import { binPage } from '../reads.ts'
import { refusalWords } from '../refusal-words.ts'
import type { OrgShape } from '../shape.ts'
import * as m from '#messages'

const styles = stylex.create({
  strong: { fontWeight: 600 },
  under: { fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  cut: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  quiet: { color: tokens.surfaceMutedForeground },
  none: { fontSize: 13, color: tokens.mutedForeground },
  line: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    paddingBlock: 12,
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 15,
    lineHeight: '22px',
  },
  words: { minWidth: 0, flexGrow: 1 },
})

/** the units taken out of the structure, each to be put back where it stood */
export function BinSheet({
  shape,
  refresh,
  onOpen,
}: {
  shape: OrgShape
  refresh: () => Promise<unknown>
  onOpen: (id: string) => void
}) {
  const api = useApi(orgApi)
  const query = useApiQuery(orgApi)
  const failures = useLoadFailure()
  const listed = useList()
  const when = useWhen()
  const [page, setPage] = usePageQueryState('page')
  const read = useQuery({
    ...query.org.listDeletedNodes.queryOptions(binPage(Number(page) || 1)),
    placeholderData: (before) => before,
  })
  const restore = useApiMutation({
    mutationFn: (unit: { readonly id: string; readonly name: string }) =>
      api.org.restoreNode({ params: { nodeId: unit.id }, payload: { status: 'active' } }),
    onSuccess: (_answer, unit) => {
      toast.success(m.bin_restored({ name: unit.name }), {
        action: { label: m.see(), onClick: () => onOpen(unit.id) },
      })
    },
    onError: (error) => {
      toast.error(refusalWords(error, listed))
    },
    onSettled: refresh,
  })
  type Unit = NonNullable<typeof read.data>['items'][number]
  const typeOf = (unit: Unit) => shape.typeById.get(unit.orgTypeId)?.name ?? ''
  const back = (unit: Unit) =>
    unit.parentDeleted ? (
      <span {...stylex.props(styles.none)}>{m.bin_parentFirst()}</span>
    ) : (
      <Button
        variant="outline"
        size="sm"
        aria-label={m.bin_restoreOne({ name: unit.name })}
        disabled={restore.isPending}
        onClick={() => restore.mutate(unit)}
      >
        {m.bin_restore()}
      </Button>
    )
  const bin = read.data
  return (
    <FolioSheet>
      <FolioHead
        ruled
        page={m.navigation_organization()}
        title={m.bin_title()}
        contentsLabel={m.units_choose()}
      />
      <FolioBody data-testid="units-bin">
        <AsyncSection
          pending={bin === undefined && !read.isError}
          error={read.isError && bin === undefined ? failures.of(read.error) : null}
          retrying={read.isFetching}
          headingLevel={2}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void read.refetch()}
          skeleton={
            <OutlineTable
              columns={[
                { name: m.unit() },
                { name: m.bin_where(), width: 300 },
                { name: m.bin_when(), width: 164 },
                { width: 172 },
              ]}
            />
          }
        >
          {bin === undefined ? null : bin.total === 0 ? (
            <Nothing fills icon={Trash2Icon} title={m.bin_empty()} says={m.bin_emptySays()} />
          ) : (
            <>
              <AtWidth from={768}>
                <PlainTable
                  label={m.bin_title()}
                  width={760}
                  rows={bin.items}
                  rowKey={(unit) => unit.id}
                  stale={read.isPlaceholderData}
                  columns={[
                    { key: 'name', name: m.unit() },
                    { key: 'where', name: m.bin_where(), width: 300 },
                    { key: 'when', name: m.bin_when(), width: 164 },
                    { key: 'act', name: m.bin_restore(), width: 172, spoken: true },
                  ]}
                  cell={(unit, column) =>
                    column === 'name' ? (
                      <>
                        <span {...stylex.props(styles.cut, styles.strong)}>{unit.name}</span>
                        <span {...stylex.props(styles.under)}>{typeOf(unit)}</span>
                      </>
                    ) : column === 'where' ? (
                      <span
                        title={unit.above.join(' / ')}
                        {...stylex.props(styles.cut, styles.quiet)}
                      >
                        {unit.above.slice(-2).join(' / ')}
                      </span>
                    ) : column === 'when' ? (
                      <span {...stylex.props(styles.quiet)}>
                        {when.moment(Date.parse(unit.deletedAt))}
                      </span>
                    ) : (
                      back(unit)
                    )
                  }
                />
              </AtWidth>
              <AtWidth below={768}>
                {bin.items.map((unit) => (
                  <div key={unit.id} {...stylex.props(styles.line)}>
                    <div {...stylex.props(styles.words)}>
                      <div {...stylex.props(styles.cut, styles.strong)}>{unit.name}</div>
                      <div {...stylex.props(styles.cut, styles.under)}>
                        {unit.above.slice(-2).join(' / ')}
                      </div>
                      <div {...stylex.props(styles.under)}>
                        {when.moment(Date.parse(unit.deletedAt))}
                      </div>
                    </div>
                    {back(unit)}
                  </div>
                ))}
              </AtWidth>
            </>
          )}
        </AsyncSection>
      </FolioBody>
      {bin !== undefined && bin.total > 0 && (
        <ListFoot
          page={bin.page}
          size={bin.pageSize}
          total={bin.total}
          moves={{ go: ({ page: next }) => setPage(next === undefined ? '' : String(next)) }}
          label={m.bin_title()}
          shown={(range) => m.unitsShown(range)}
          picked={null}
          onDrop={() => undefined}
        />
      )}
    </FolioSheet>
  )
}
