import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { PlusIcon, UsersIcon } from 'lucide-react'
import { AsyncSection } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { FolioBody, HandLine } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { OutlineTable } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  ObjectLink,
  useApiQuery,
  useLoadFailure,
  useObjectVisit,
  usePageQueryState,
} from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useQuery } from '@qualy/web-runtime/query'
import { useWhen } from '@qualy/web-runtime/when'
import { ListFoot, PickedKey } from '@qualy/web-table/list-foot'
import { Marked } from '@qualy/web-table/marked'
import { PlainTable } from '@qualy/web-table/plain-table'
import { Seek } from '@qualy/web-table/seek'
import { usePicks } from '@qualy/web-table/use-picks'
import { accessApi } from '../api.ts'
import { GrantOrigin } from '../GrantOrigin.tsx'
import type { Role } from '../rules/role-rules.ts'
import { HolderActs } from './HolderActs.tsx'
import { HOLDERS, holdersRead } from './reads.ts'
import * as m from '#messages'

// Who holds one role: where, since when and until when. A line is a grant and
// not a person, since somebody may hold it at two units. One that was given
// inside something - a round, say - says so and is managed there.

type Grant = ApiResult<typeof accessApi, 'access', 'listRoleGrants'>['items'][number]

/** past as many as these there is a field to find one */
const READABLE = 20

const styles = stylex.create({
  seek: {
    paddingBlock: 14,
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  who: { display: 'flex', minWidth: 0, alignItems: 'baseline', gap: 9 },
  name: { flexShrink: 0, fontWeight: 600 },
  quiet: { color: tokens.mutedForeground },
  soft: { color: tokens.surfaceMutedForeground },
  cut: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
})

export function RoleHolders({ role, onGive }: { role: Role; onGive: (() => void) | undefined }) {
  const query = useApiQuery(accessApi)
  const queries = useQueryClient()
  const failures = useLoadFailure()
  const when = useWhen()
  const visit = useObjectVisit()
  const toPerson = (grant: Grant) => visit({ type: 'auth.user', id: grant.userId })?.()
  const [words, setWords] = usePageQueryState('q')
  const [page, setPage] = useState(1)
  const [asking, setAsking] = useState<'date' | 'revoke' | null>(null)
  const read = useQuery({
    ...query.access.listRoleGrants.queryOptions(holdersRead(role.id, page, words)),
    placeholderData: (before) => before,
  })
  const rows = read.data?.items ?? []
  const total = read.data?.total ?? 0
  const at = read.data?.page ?? page
  const mayPick = (grant: Grant) => grant.manageable && !grant.scoped
  const { picks, picked, drop } = usePicks(rows.filter(mayPick), {
    keyOf: (grant) => grant.id,
    nameOf: (grant) => grant.userDisplayName,
    scope: `${role.id} ${words}`,
  })
  const refresh = async () => {
    drop()
    await Promise.all([
      queries.invalidateQueries({ queryKey: query.access.key() }),
      queries.invalidateQueries({ queryKey: ['audit'] }),
    ])
  }
  const where = (grant: Grant) =>
    grant.target.kind === 'tenant' ? m.role_wholeTenant() : grant.target.orgNodeName
  const reach = (grant: Grant) =>
    grant.target.kind === 'tenant'
      ? m.role_wholeTenant()
      : grant.target.coverage === 'subtree'
        ? m.role_withBelow()
        : m.role_unitOnly()
  const until = (grant: Grant) =>
    grant.validUntil === null
      ? m.role_forGood()
      : m.role_untilDayOf({ day: when.dayUntil(Date.parse(grant.validUntil)) })
  if (role.grantCount === 0 && words === '') {
    return (
      <FolioBody>
        <Nothing
          fills
          icon={UsersIcon}
          title={m.role_nobody()}
          {...(onGive === undefined ? {} : { says: m.role_nobodySays() })}
        >
          {onGive !== undefined && (
            <Button onClick={onGive}>
              <PlusIcon aria-hidden />
              {m.role_give()}
            </Button>
          )}
        </Nothing>
      </FolioBody>
    )
  }
  const cell = (grant: Grant, column: string) => {
    switch (column) {
      case 'name':
        return (
          <span {...stylex.props(styles.who)}>
            <span {...stylex.props(styles.name)}>
              <ObjectLink object={{ type: 'auth.user', id: grant.userId }}>
                <Marked text={grant.userDisplayName} sought={words} />
              </ObjectLink>
            </span>
            {grant.userBusinessNo !== null && (
              <span {...stylex.props(styles.cut, styles.quiet)}>
                <Marked text={grant.userBusinessNo} sought={words} />
              </span>
            )}
          </span>
        )
      case 'unit':
        return (
          <span title={where(grant)} {...stylex.props(styles.cut)}>
            <Marked text={where(grant)} sought={words} />
          </span>
        )
      case 'reach':
        return (
          <span {...stylex.props(styles.soft)}>
            {grant.resource === null ? reach(grant) : <GrantOrigin grant={grant} />}
          </span>
        )
      case 'at':
        return <span {...stylex.props(styles.soft)}>{when.day(Date.parse(grant.grantedAt))}</span>
      default:
        return <span {...stylex.props(styles.soft)}>{until(grant)}</span>
    }
  }
  return (
    <>
      <FolioBody data-testid="role-holders">
        {(role.grantCount > READABLE || words !== '') && (
          <div {...stylex.props(styles.seek)}>
            <Seek
              label={m.role_seekHolder()}
              sought={words}
              onSeek={(next) => {
                setWords(next)
                setPage(1)
              }}
            />
          </div>
        )}
        <AsyncSection
          pending={read.isPending}
          error={read.isError && read.data === undefined ? failures.of(read.error) : null}
          retrying={read.isFetching}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void read.refetch()}
          skeleton={
            <OutlineTable
              exact
              columns={[
                { name: m.role_holders() },
                { name: m.audit_at(), width: 208 },
                { name: m.role_reach(), width: 132 },
                { name: m.role_givenAt(), width: 132 },
                { name: m.role_until(), width: 150 },
              ]}
            />
          }
        >
          {total === 0 ? (
            <Nothing state="narrowed" title={m.role_noHolder({ words })} />
          ) : (
            <>
              <AtWidth from={768}>
                <PlainTable
                  label={m.role_holders()}
                  width={760}
                  rows={rows}
                  rowKey={(grant) => grant.id}
                  stale={read.isPlaceholderData}
                  picks={rows.some(mayPick) ? picks : undefined}
                  mayPick={mayPick}
                  onOpen={toPerson}
                  columns={[
                    { key: 'name', name: m.role_holders() },
                    { key: 'unit', name: m.audit_at(), width: 208 },
                    { key: 'reach', name: m.role_reach(), width: 132 },
                    { key: 'at', name: m.role_givenAt(), width: 132 },
                    { key: 'until', name: m.role_until(), width: 150 },
                  ]}
                  cell={cell}
                />
              </AtWidth>
              <AtWidth below={768}>
                {rows.map((grant) => (
                  <HandLine
                    key={grant.id}
                    data-row={grant.id}
                    name={<Marked text={grant.userDisplayName} sought={words} />}
                    beside={grant.userBusinessNo}
                    under={
                      grant.resource === null ? (
                        <>
                          {where(grant)}
                          {grant.target.kind !== 'tenant' && ` ${reach(grant)}`}
                        </>
                      ) : (
                        <GrantOrigin grant={grant} />
                      )
                    }
                    end={until(grant)}
                    onOpen={() => toPerson(grant)}
                  />
                ))}
              </AtWidth>
            </>
          )}
        </AsyncSection>
      </FolioBody>
      <ListFoot
        page={at}
        size={HOLDERS}
        total={total}
        moves={{ go: ({ page: next }) => setPage(next ?? 1) }}
        label={m.role_holders()}
        shown={(range) => m.role_shown(range)}
        picked={picked.length === 0 ? null : m.role_picked({ count: picked.length })}
        onDrop={drop}
      >
        <PickedKey name={m.role_date()} onPress={() => setAsking('date')} />
        <PickedKey name={m.role_revokeMany()} onPress={() => setAsking('revoke')} />
      </ListFoot>
      <HolderActs
        role={role}
        grantIds={picked.map(({ id }) => id)}
        asking={asking}
        onDone={refresh}
        onClose={() => setAsking(null)}
      />
    </>
  )
}
