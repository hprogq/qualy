'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { FilesIcon, Trash2Icon } from 'lucide-react'
import { PersonalFiles } from '@qualy/plugin-storage/content'
import { AsyncSection, ConfirmDialog } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { FolioBody, FolioHead, FolioPage, FolioSheet, HandLine } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { Nothing } from '@qualy/ui/nothing'
import { Words } from '@qualy/ui/outline'
import { SearchField } from '@qualy/ui/search-field'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  ScreenFill,
  useApi,
  useApiMutation,
  useApiQuery,
  useLoadFailure,
  useManifest,
  usePageTitle,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useWhen } from '@qualy/web-runtime/when'
import { ListFoot } from '@qualy/web-table/list-foot'
import { PlainTable } from '@qualy/web-table/plain-table'
import { useFind } from '@qualy/web-table/use-find'
import { usePicks } from '@qualy/web-table/use-picks'
import { WaitingPlain } from '@qualy/web-table/waiting'
import { filesRead, ROWS, spaceApi, type Order, type OwnFile } from './api.ts'
import * as m from '#messages'

// The files somebody has of their own, and how much of their room they take.

const styles = stylex.create({
  band: {
    display: 'grid',
    rowGap: 10,
    paddingBlock: '16px 18px',
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  line: {
    display: 'flex',
    minHeight: 24,
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: 20,
    rowGap: 2,
    fontSize: 14,
    lineHeight: '22px',
  },
  used: { fontSize: 20, lineHeight: '28px', fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
  of: { marginInlineStart: 6, fontSize: 14, fontWeight: 400, color: tokens.mutedForeground },
  soft: { color: tokens.mutedForeground },
  rail: {
    height: 6,
    overflow: 'hidden',
    borderRadius: 3,
    backgroundColor: tokens.surfaceMuted,
  },
  fill: (part: number) => ({ width: `${String(part * 100)}%` }),
  filled: {
    display: 'block',
    height: '100%',
    minWidth: 3,
    borderRadius: 3,
    backgroundColor: tokens.foreground,
  },
  full: { backgroundColor: tokens.warningForeground },
  tools: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    paddingBlock: 12,
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
  },
  search: { flexGrow: 1, maxWidth: { default: 320, [breakpoints.phone]: 'none' } },
  name: { fontWeight: 500, overflowWrap: 'anywhere' },
  figure: { fontVariantNumeric: 'tabular-nums' },
})

const sizeOf = (bytes: number): string => {
  const [n, unit] =
    bytes < 1024 * 1024
      ? [bytes / 1024, 'KB']
      : bytes < 1024 * 1024 * 1024
        ? [bytes / 1024 / 1024, 'MB']
        : [bytes / 1024 / 1024 / 1024, 'GB']
  return `${n > 0 && n < 0.1 ? '0.1' : n.toFixed(n >= 100 || Number.isInteger(n) ? 0 : 1)} ${unit}`
}
/** as near to full as somebody would want to hear of it */
const NEAR = 0.9

/** how much of the room is taken, and how much was uploaded lately */
function Room() {
  const query = useApiQuery(spaceApi)
  const { data } = useQuery(query.personalSpace.getOwnSpace.queryOptions())
  const part = data === undefined || data.room === 0 ? 0 : Math.min(1, data.used / data.room)
  return (
    <div data-testid="space-room" {...stylex.props(styles.band)}>
      <div {...stylex.props(styles.line)}>
        {data === undefined ? (
          <Words w={140} h={16} />
        ) : (
          <>
            <span {...stylex.props(styles.used)}>
              {sizeOf(data.used)}
              <span {...stylex.props(styles.of)}>{m.room_of({ room: sizeOf(data.room) })}</span>
            </span>
            <span {...stylex.props(styles.soft, styles.figure)}>
              {m.room_uploaded({
                days: data.days,
                uploaded: sizeOf(data.uploaded),
                uploads: sizeOf(data.uploads),
              })}
            </span>
          </>
        )}
      </div>
      <div
        role="meter"
        aria-label={m.room_taken()}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(part * 100)}
        {...stylex.props(styles.rail)}
      >
        {part > 0 && (
          <span {...stylex.props(styles.filled, part >= NEAR && styles.full, styles.fill(part))} />
        )}
      </div>
    </div>
  )
}

export default function SpacePage() {
  usePageTitle(m.title())
  const api = useApi(spaceApi)
  const query = useApiQuery(spaceApi)
  const cache = useQueryClient()
  const failures = useLoadFailure()
  const when = useWhen()
  const identity = useManifest().identity
  const [order, setOrder] = useState<Order>('latest')
  const [page, setPage] = useState(1)
  const [q, setQ] = useState('')
  const search = useFind(q, (next) => {
    setQ(next.trim())
    setPage(1)
  })
  const read = useQuery({
    ...query.personalSpace.listOwnFiles.queryOptions(filesRead(page, { q, order })),
    placeholderData: (before) => before,
  })
  const rows = read.data?.items ?? []
  const total = read.data?.total ?? 0
  const { picks, picked, drop } = usePicks(rows, {
    keyOf: ({ id }) => id,
    nameOf: ({ name }) => name,
    scope: q,
  })
  const [leaving, setLeaving] = useState<readonly OwnFile[]>([])
  const remove = useApiMutation({
    mutationFn: (files: readonly OwnFile[]) =>
      api.personalSpace.removeOwnFiles({ payload: { ids: files.map(({ id }) => id) } }),
    onSuccess: ({ files, bytes }) => {
      setLeaving([])
      drop()
      toast.success(m.removed({ count: files, size: sizeOf(bytes) }))
    },
    onSettled: () => cache.invalidateQueries({ queryKey: query.personalSpace.key() }),
  })
  const link = ({ id, name }: OwnFile) =>
    identity === undefined ? (
      <span {...stylex.props(styles.name)}>{name}</span>
    ) : (
      <a
        href={PersonalFiles.at({}).contentUrl(id, identity)}
        target="_blank"
        rel="noreferrer"
        {...stylex.props(linkStyles.link, styles.name)}
      >
        {name}
      </a>
    )
  const columns = [
    { key: 'name', name: m.column_name() },
    { key: 'size', name: m.column_size(), width: 110 },
    { key: 'at', name: m.column_at(), width: 170 },
    { key: 'act', name: '', width: 64 },
  ]
  const key = (file: OwnFile) => (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={m.removeOne({ name: file.name })}
      title={m.remove()}
      onClick={() => setLeaving([file])}
    >
      <Trash2Icon />
    </Button>
  )
  const [one] = leaving
  return (
    <>
      <ScreenFill />
      <FolioPage title={m.title()} opened="">
        <FolioSheet>
          <FolioHead ruled page={m.title()} title={m.title()} />
          <FolioBody data-testid="personal-space">
            <Room />
            {(total > 0 || q !== '') && (
              <div {...stylex.props(styles.tools)}>
                <SearchField
                  aria-label={m.search()}
                  placeholder={m.search()}
                  input={search}
                  xstyle={styles.search}
                />
                <ToggleGroup
                  value={order}
                  aria-label={m.order()}
                  onValueChange={(next) => {
                    if (next === '') return
                    setOrder(next as Order)
                    setPage(1)
                  }}
                >
                  <ToggleGroupItem value="latest">{m.order_latest()}</ToggleGroupItem>
                  <ToggleGroupItem value="largest">{m.order_largest()}</ToggleGroupItem>
                </ToggleGroup>
              </div>
            )}
            <AsyncSection
              pending={read.isPending}
              error={read.isError && read.data === undefined ? failures.of(read.error) : null}
              retrying={read.isFetching}
              loadingLabel={commonMessages.state_loading()}
              retryLabel={commonMessages.action_retry()}
              onRetry={() => void read.refetch()}
              skeleton={<WaitingPlain columns={columns} width={560} />}
            >
              {total === 0 ? (
                <Nothing
                  {...(q === '' ? { icon: FilesIcon } : { state: 'narrowed' })}
                  title={q === '' ? m.none() : m.noMatch()}
                />
              ) : (
                <>
                  <AtWidth from={768}>
                    <PlainTable
                      label={m.title()}
                      width={560}
                      rows={rows}
                      rowKey={({ id }) => id}
                      stale={read.isPlaceholderData}
                      columns={columns}
                      picks={picks}
                      cell={(file, column) =>
                        column === 'name' ? (
                          link(file)
                        ) : column === 'size' ? (
                          <span {...stylex.props(styles.figure)}>{sizeOf(file.size)}</span>
                        ) : column === 'at' ? (
                          when.lately(Date.parse(file.uploadedAt))
                        ) : (
                          key(file)
                        )
                      }
                    />
                  </AtWidth>
                  <AtWidth below={768}>
                    {rows.map((file) => (
                      <HandLine
                        key={file.id}
                        lead={
                          <Checkbox
                            checked={picks.has(file)}
                            aria-label={file.name}
                            onCheckedChange={() => picks.toggle(file)}
                          />
                        }
                        name={link(file)}
                        under={`${sizeOf(file.size)}  ${when.lately(Date.parse(file.uploadedAt))}`}
                        end={key(file)}
                      />
                    ))}
                  </AtWidth>
                </>
              )}
            </AsyncSection>
          </FolioBody>
          <ListFoot
            page={read.data?.page ?? page}
            size={ROWS}
            total={total}
            moves={{ go: ({ page: next }) => setPage(next ?? 1) }}
            label={m.title()}
            shown={m.shown}
            picked={picked.length === 0 ? null : m.picked({ count: picked.length })}
            onDrop={drop}
          >
            <Button variant="outline" size="sm" onClick={() => setLeaving(picked)}>
              {m.remove()}
            </Button>
          </ListFoot>
        </FolioSheet>
      </FolioPage>
      <ConfirmDialog
        open={leaving.length > 0}
        title={
          leaving.length === 1 && one
            ? m.confirm_one({ name: one.name })
            : m.confirm_many({ count: leaving.length })
        }
        description={m.confirm_says()}
        confirmLabel={m.remove()}
        cancelLabel={commonMessages.action_cancel()}
        pending={remove.isPending}
        onCancel={() => setLeaving([])}
        onConfirm={() => remove.mutate(leaving)}
      />
    </>
  )
}
