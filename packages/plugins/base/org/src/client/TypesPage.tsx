'use client'
import { useState } from 'react'
import { ConfirmDialog } from '@qualy/ui/admin'
import {
  ContentsGap,
  ContentsLine,
  FolioBody,
  FolioHead,
  FolioKey,
  FolioPage,
  FolioSheet,
  SaveFoot,
} from '@qualy/ui/folio'
import { actLog, type ActLogContext } from '@qualy/ui-contract'
import { useList } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  LoadFailure,
  ScreenFill,
  UiSlot,
  usePageQueryState,
  usePageQueryUpdate,
  usePageTitle,
  useSlotOffered,
} from '@qualy/web-runtime'
import type { OrgShape } from './shape.ts'
import { AllTypes } from './types/AllTypes.tsx'
import { NewType } from './types/NewType.tsx'
import { TypeActs } from './types/TypeActs.tsx'
import { TypeSheet } from './types/TypeSheet.tsx'
import { TypesWaiting } from './types/TypesWaiting.tsx'
import { useRuleDrafts } from './types/use-rule-drafts.ts'
import { useTypesBack } from './types/use-types-back.ts'
import { useStructure } from './use-structure.ts'
import * as m from '#messages'

// The kinds of units there are, and which may stand under which: the rules the
// structure is built by, changed far less often than the structure itself.

const LOG = 'log'

function Types({ shape, refresh }: { shape: OrgShape; refresh: () => Promise<unknown> }) {
  const listed = useList()
  const readable = useSlotOffered(actLog)
  const [view] = usePageQueryState('view', '', { history: 'push' })
  const [typeId] = usePageQueryState('type', '', { history: 'push' })
  const write = usePageQueryUpdate()
  const drafts = useRuleDrafts(shape, refresh)
  const [held, setHeld] = useState<readonly [parent: string, child: string] | null>(null)
  const log = view === LOG && readable
  const type = log ? undefined : shape.typeById.get(typeId)
  // the rules are the whole organization's, so they are changed from its top
  const mayChange = shape.nodes.some((node) => node.parentId === null && node.manageable)
  const show = (next: { type?: string; view?: string; under?: string }) =>
    write({ type: '', view: '', under: '', ...next }, { history: 'push' })
  const named = (id: string) => shape.typeById.get(id)?.name ?? ''
  const back = useTypesBack()
  const { count } = drafts.turned
  const changes = [
    ...(drafts.added > 0 ? [m.rules_added({ count: drafts.added })] : []),
    ...(drafts.removed > 0 ? [m.rules_removed({ count: drafts.removed })] : []),
  ]
  return (
    <>
      <FolioPage
        title={m.types_title()}
        note={m.types_unitCount()}
        opened={log ? LOG : (type?.id ?? '')}
        back={back}
        lines={
          <>
            <ContentsLine
              id="all"
              tall
              strong
              name={m.types_all()}
              figure={shape.types.length}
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
            {shape.types.map((one) => (
              <ContentsLine
                key={one.id}
                id={one.id}
                name={one.name}
                figure={shape.unitsOf.get(one.id)?.length ?? 0}
                chosen={type?.id === one.id}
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
            {...(log || type !== undefined || !readable
              ? {}
              : {
                  handKeys: <FolioKey label={m.log()} onClick={() => show({ view: LOG })} />,
                })}
            {...(log || !mayChange
              ? {}
              : {
                  keys:
                    type === undefined ? (
                      <NewType
                        shape={shape}
                        refresh={refresh}
                        onMade={(id) => show({ type: id })}
                      />
                    ) : (
                      <TypeActs
                        key={type.id}
                        type={type}
                        isRoot={type.id === shape.rootTypeId}
                        refresh={refresh}
                        onGone={() => show({})}
                      />
                    ),
                })}
          />
          {log ? (
            <FolioBody>
              <UiSlot
                token={actLog}
                context={{ kinds: ['org.type', 'org.type-rule'] } satisfies ActLogContext}
              />
            </FolioBody>
          ) : type === undefined ? (
            <FolioBody data-testid="types-all">
              <AllTypes
                shape={shape}
                drafts={drafts}
                mayChange={mayChange}
                onOpen={(id) => show({ type: id })}
                onHeld={(parent, child) => setHeld([parent, child])}
              />
            </FolioBody>
          ) : (
            <TypeSheet
              shape={shape}
              type={type}
              drafts={drafts}
              mayChange={mayChange}
              onHeld={(parent, child) => setHeld([parent, child])}
            />
          )}
          {count > 0 && !log && (
            <SaveFoot
              says={m.unsaved({ count })}
              note={listed(changes)}
              dropLabel={m.drop()}
              saveLabel={m.save()}
              saving={drafts.saving}
              onDrop={drafts.turned.drop}
              onSave={() => void drafts.save()}
            />
          )}
        </FolioSheet>
      </FolioPage>
      <ConfirmDialog
        open={held !== null}
        title={
          held === null ? '' : m.rules_heldTitle({ parent: named(held[0]), child: named(held[1]) })
        }
        description={
          held === null
            ? ''
            : m.rules_heldSays({
                parent: named(held[0]),
                child: named(held[1]),
                count: shape.pairs(held[0], held[1]),
              })
        }
        confirmLabel={m.rules_seeUnits()}
        cancelLabel={commonMessages.action_cancel()}
        onCancel={() => setHeld(null)}
        onConfirm={() => {
          if (held === null) return
          setHeld(null)
          show({ type: held[1], under: held[0] })
        }}
      />
    </>
  )
}

export default function TypesPage() {
  usePageTitle(m.types_title())
  const { shape, failure, reading, refresh } = useStructure()
  return (
    <>
      <ScreenFill />
      {shape !== undefined ? (
        <Types shape={shape} refresh={refresh} />
      ) : failure === null ? (
        <TypesWaiting />
      ) : (
        <FolioPage title={m.types_title()} opened="">
          <FolioSheet>
            <FolioHead ruled page={m.types_title()} title={m.types_title()} />
            <FolioBody inset>
              <LoadFailure failure={failure} retrying={reading} onRetry={() => void refresh()} />
            </FolioBody>
          </FolioSheet>
        </FolioPage>
      )}
    </>
  )
}
