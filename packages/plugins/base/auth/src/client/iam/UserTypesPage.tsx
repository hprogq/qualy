'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { ConfirmDialog } from '@qualy/ui/admin'
import {
  ContentsGap,
  ContentsLine,
  FolioBody,
  FolioHead,
  FolioKey,
  FolioNote,
  FolioPage,
  FolioSheet,
  SaveFoot,
} from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { Dot, Status, Tag } from '@qualy/ui/screen'
import { actLog, type ActLogContext } from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  LoadFailure,
  ScreenFill,
  UiSlot,
  useApiQuery,
  useLoadFailure,
  usePageHref,
  usePageNavigate,
  usePageQueryState,
  usePageQueryUpdate,
  usePageTitle,
  useSheetDrafts,
  useSlotOffered,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { authApi } from '../api.ts'
import { peopleWho } from './people-address.ts'
import { AllTypes } from './types/AllTypes.tsx'
import { NewType } from './types/NewType.tsx'
import { TypeActs } from './types/TypeActs.tsx'
import { peopleAt, shutIn, type TypeRules, type UserType } from './types/type-rules.ts'
import { TypeSheet } from './types/TypeSheet.tsx'
import { TypesWaiting } from './types/TypesWaiting.tsx'
import { useTypeDrafts } from './types/use-type-drafts.ts'
import { useTypesBack } from './types/use-types-back.ts'
import * as m from '#messages'

// The kinds of people there are: where each may stand and how it signs in.

const LOG = 'log'

function Types({ rules, refresh }: { rules: TypeRules; refresh: () => Promise<unknown> }) {
  const go = usePageNavigate()
  const readable = useSlotOffered(actLog)
  const listsPeople = usePageHref('auth/users') !== undefined
  const [view] = usePageQueryState('view', '', { history: 'push' })
  const [typeId] = usePageQueryState('type', '', { history: 'push' })
  const write = usePageQueryUpdate()
  const drafts = useTypeDrafts(rules, refresh)
  const { count, says, saving, save, drop, hold } = useSheetDrafts(drafts.draft)
  const [held, setHeld] = useState<{ type: UserType; orgTypeId: string } | null>(null)
  const [asking, setAsking] = useState(false)
  const log = view === LOG && readable
  const type = log ? undefined : rules.userTypes.find((one) => one.id === typeId)
  const show = (next: { type?: string; view?: string }) =>
    write({ type: '', view: '', ...next }, { history: 'push' })
  const back = useTypesBack()
  const { canManage } = rules.capabilities
  const shut = shutIn(rules.userTypes)
  const kindOf = (id: string) => rules.orgTypes.find((one) => one.id === id)?.name ?? ''
  return (
    <>
      <FolioPage
        title={m.types_title()}
        note={m.types_peopleNote()}
        opened={log ? LOG : (type?.id ?? '')}
        back={back}
        lines={
          <>
            <ContentsLine
              id="all"
              tall
              strong
              name={m.types_all()}
              figure={rules.userTypes.length}
              chosen={!log && type === undefined}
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
            <ContentsGap />
            {rules.userTypes.map((one) => (
              <ContentsLine
                key={one.id}
                id={one.id}
                name={one.name}
                quiet={one.status === 'disabled'}
                figure={m.figure({ count: one.userCount })}
                chosen={type?.id === one.id}
                {...(shut.includes(one)
                  ? { mark: <Dot tone="warn" label={m.state_shut()} /> }
                  : {})}
                onPick={() => show({ type: one.id })}
              />
            ))}
          </>
        }
      >
        <FolioSheet>
          <FolioHead
            ruled
            page={m.types_title()}
            title={log ? m.log() : (type?.name ?? m.types_all())}
            contentsLabel={m.types_choose()}
            {...(type === undefined
              ? {}
              : {
                  note: type.isSystem ? (
                    <Tag>{m.types_system()}</Tag>
                  ) : (
                    <Status tone={type.status === 'active' ? 'ok' : 'bad'}>
                      {type.status === 'active' ? m.types_inUse() : m.state_disabled()}
                    </Status>
                  ),
                })}
            {...(log || type !== undefined || !readable
              ? {}
              : {
                  handKeys: <FolioKey label={m.log()} onClick={() => show({ view: LOG })} />,
                })}
            {...(log || (type === undefined && !canManage)
              ? {}
              : {
                  keys:
                    type === undefined ? (
                      <NewType
                        rules={rules}
                        refresh={refresh}
                        onMade={(id) => show({ type: id })}
                      />
                    ) : (
                      <>
                        {listsPeople && type.userCount > 0 && (
                          <FolioKey
                            variant="outline"
                            label={m.types_people2()}
                            onClick={() =>
                              go('auth/users', { search: peopleWho({ type: type.id }) })
                            }
                          />
                        )}
                        {canManage && !type.isSystem && (
                          <TypeActs
                            key={type.id}
                            type={type}
                            refresh={refresh}
                            onGone={() => show({})}
                          />
                        )}
                      </>
                    ),
                })}
          />
          {log ? (
            <FolioBody>
              <UiSlot
                token={actLog}
                context={{ kinds: ['auth.user-type'] } satisfies ActLogContext}
              />
            </FolioBody>
          ) : type === undefined ? (
            <FolioBody data-testid="user-types-all">
              {shut.length > 0 && (
                <FolioNote
                  due
                  data-testid="user-types-shut"
                  act={
                    <button
                      type="button"
                      onClick={() => show({ type: shut[0]!.id })}
                      {...stylex.props(linkStyles.link)}
                    >
                      {m.types_setUp()}
                    </button>
                  }
                >
                  {shut.length === 1
                    ? m.types_shutOne({ name: shut[0]!.name, count: shut[0]!.states.shut })
                    : m.types_shutMany({
                        kinds: shut.length,
                        count: shut.reduce((sum, one) => sum + one.states.shut, 0),
                      })}
                </FolioNote>
              )}
              <AllTypes
                rules={rules}
                drafts={drafts}
                onOpen={(id) => show({ type: id })}
                onHeld={(one, orgTypeId) => setHeld({ type: one, orgTypeId })}
              />
            </FolioBody>
          ) : (
            <TypeSheet
              key={type.id}
              rules={rules}
              type={type}
              drafts={drafts}
              hold={hold}
              onHeld={(one, orgTypeId) => setHeld({ type: one, orgTypeId })}
            />
          )}
          {count > 0 && !log && (
            <SaveFoot
              says={m.unsaved({ count })}
              {...(says[0] === undefined ? {} : { note: says[0] })}
              dropLabel={m.drop()}
              saveLabel={m.save()}
              saving={saving}
              onDrop={drop}
              onSave={() => (drafts.signedOut > 0 ? setAsking(true) : void save())}
            />
          )}
        </FolioSheet>
      </FolioPage>
      <ConfirmDialog
        open={held !== null}
        title={held === null ? '' : m.types_heldTitle({ kind: kindOf(held.orgTypeId) })}
        description={
          held === null
            ? ''
            : m.types_heldSays({
                count: peopleAt(held.type, held.orgTypeId),
                type: held.type.name,
                kind: kindOf(held.orgTypeId),
              })
        }
        confirmLabel={listsPeople ? m.types_seePeople() : commonMessages.action_close()}
        cancelLabel={commonMessages.action_cancel()}
        onCancel={() => setHeld(null)}
        onConfirm={() => {
          if (held === null) return
          setHeld(null)
          if (listsPeople) {
            go('auth/users', {
              search: peopleWho({ type: held.type.id, kind: held.orgTypeId }),
            })
          }
        }}
      />
      <ConfirmDialog
        open={asking}
        title={m.types_signOutTitle({ count: drafts.signedOut })}
        description={m.types_signOutSays()}
        confirmLabel={m.save()}
        cancelLabel={commonMessages.action_cancel()}
        pending={saving}
        onCancel={() => setAsking(false)}
        onConfirm={() => void save().then(() => setAsking(false))}
      />
    </>
  )
}

export default function UserTypesPage() {
  usePageTitle(m.types_title())
  const query = useApiQuery(authApi)
  const queries = useQueryClient()
  const read = useQuery(query.identity.getUserTypeRules.queryOptions())
  const failures = useLoadFailure()
  const refresh = () =>
    Promise.all([
      queries.invalidateQueries({ queryKey: query.identity.key() }),
      queries.invalidateQueries({ queryKey: ['audit'] }),
    ])
  return (
    <>
      <ScreenFill />
      {read.data !== undefined ? (
        <Types rules={read.data} refresh={refresh} />
      ) : !read.isError ? (
        <TypesWaiting />
      ) : (
        <FolioPage title={m.types_title()} opened="">
          <FolioSheet>
            <FolioHead ruled page={m.types_title()} title={m.types_title()} />
            <FolioBody inset>
              <LoadFailure
                failure={failures.of(read.error)}
                retrying={read.isFetching}
                onRetry={() => void read.refetch()}
              />
            </FolioBody>
          </FolioSheet>
        </FolioPage>
      )}
    </>
  )
}
