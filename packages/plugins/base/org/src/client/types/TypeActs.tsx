import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ConfirmDialog, Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioLines, LineOf } from '@qualy/ui/folio'
import { Input } from '@qualy/ui/input'
import { linkStyles } from '@qualy/ui/link-styles'
import { MoreMenu } from '@qualy/ui/more-menu'
import { toast } from '@qualy/ui/toast'
import type { NamespacedId } from '@qualy/ui-contract'
import { useList } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { PageLink, useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { orgApi } from '../api.ts'
import { refusalWords } from '../refusal-words.ts'
import type { OrgType } from '../shape.ts'
import * as m from '#messages'

// What may be done with a kind of unit itself: another name, or its removal,
// which first says what stands in the way.

const styles = stylex.create({
  says: { flexGrow: 1 },
})

function Rename({
  type,
  open,
  refresh,
  onClose,
}: {
  type: OrgType
  open: boolean
  refresh: () => Promise<unknown>
  onClose: () => void
}) {
  const api = useApi(orgApi)
  const listed = useList()
  const [name, setName] = useState(type.name)
  const [taken, setTaken] = useState<string | null>(null)
  const words = name.trim()
  const rename = useApiMutation({
    mutationFn: () => api.org.updateType({ params: { typeId: type.id }, payload: { name: words } }),
    onSuccess: () => {
      toast.success(m.renamed())
      onClose()
    },
    onError: (error) => {
      if (error._tag === 'ORG_TYPE_CONFLICT') setTaken(words)
      else toast.error(refusalWords(error, listed))
    },
    onSettled: refresh,
  })
  const ready = words !== '' && words !== type.name && !rename.isPending
  return (
    <FormDialog
      open={open}
      title={m.types_rename()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button disabled={!ready} onClick={() => rename.mutate()}>
            {m.save()}
          </Button>
        </>
      }
    >
      <Field
        label={m.types_name()}
        required
        {...(taken !== null && taken === words ? { error: m.error_typeConflict() } : {})}
      >
        {(id) => (
          <Input
            id={id}
            value={name}
            maxLength={100}
            onChange={(event) => setName(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && ready) rename.mutate()
            }}
          />
        )}
      </Field>
    </FormDialog>
  )
}

function Remove({
  type,
  open,
  refresh,
  onClose,
  onGone,
}: {
  type: OrgType
  open: boolean
  refresh: () => Promise<unknown>
  onClose: () => void
  onGone: () => void
}) {
  const api = useApi(orgApi)
  const query = useApiQuery(orgApi)
  const listed = useList()
  // asked anew each time: what stood in the way may have been dealt with
  const usage = useQuery({
    ...query.org.getTypeUsage.queryOptions({ params: { typeId: type.id } }),
    enabled: open,
    staleTime: 0,
  })
  const remove = useApiMutation({
    mutationFn: () => api.org.deleteType({ params: { typeId: type.id } }),
    onSuccess: () => {
      toast.success(m.types_deleted({ name: type.name }))
      onGone()
    },
    onError: (error) => {
      toast.error(refusalWords(error, listed))
      onClose()
    },
    onSettled: refresh,
  })
  const units = usage.data?.units
  const held = (usage.data?.usage ?? []).filter((one) => one.held > 0)
  const standing = units?.standing ?? 0
  const binned = units?.binned ?? 0
  const known = usage.data !== undefined && !usage.isFetching
  if (known && standing + binned + held.length === 0) {
    return (
      <ConfirmDialog
        open={open}
        tone="destructive"
        title={m.types_deleteTitle({ name: type.name })}
        description={m.types_deleteSays()}
        confirmLabel={m.remove()}
        cancelLabel={commonMessages.action_cancel()}
        pending={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={onClose}
      />
    )
  }
  return (
    <FormDialog
      open={open}
      waits={!known}
      title={m.types_heldTitle({ name: type.name })}
      description={m.heldSays()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_close()}
          </Button>
          <Button disabled={usage.isFetching} onClick={() => void usage.refetch()}>
            {m.checkAgain()}
          </Button>
        </>
      }
    >
      <FolioLines data-testid="type-held">
        {standing > 0 && (
          <LineOf>
            <span {...stylex.props(styles.says)}>{m.types_heldUnits({ count: standing })}</span>
            <PageLink
              page="org/page"
              unavailable={null}
              search={{ tab: 'list', f: JSON.stringify({ type: [type.id] }) }}
              className={stylex.props(linkStyles.link).className}
            >
              {m.see()}
            </PageLink>
          </LineOf>
        )}
        {binned > 0 && (
          <LineOf>
            <span {...stylex.props(styles.says)}>{m.types_heldBin({ count: binned })}</span>
            <PageLink
              page="org/page"
              unavailable={null}
              search={{ view: 'bin' }}
              className={stylex.props(linkStyles.link).className}
            >
              {m.see()}
            </PageLink>
          </LineOf>
        )}
        {held.map((one) => (
          <LineOf key={one.kind}>
            <span {...stylex.props(styles.says)}>{one.blocking}</span>
            {one.target !== null && (
              <PageLink
                page={one.target.pageId as NamespacedId}
                unavailable={null}
                params={one.target.params}
                search={one.target.search}
                className={stylex.props(linkStyles.link).className}
              >
                {m.see()}
              </PageLink>
            )}
          </LineOf>
        ))}
      </FolioLines>
    </FormDialog>
  )
}

export function TypeActs({
  type,
  isRoot,
  refresh,
  onGone,
}: {
  type: OrgType
  /** the kind the whole organization is of, which stays */
  isRoot: boolean
  refresh: () => Promise<unknown>
  onGone: () => void
}) {
  const [asking, setAsking] = useState<'rename' | 'delete' | null>(null)
  const close = () => setAsking(null)
  return (
    <>
      <MoreMenu
        outlined
        testId="type-more"
        label={m.moreOf({ name: type.name })}
        groups={[
          [{ name: m.types_rename(), onAct: () => setAsking('rename') }],
          [
            !isRoot && {
              name: m.remove(),
              danger: true,
              onAct: () => setAsking('delete'),
            },
          ],
        ]}
      />
      <Rename
        key={type.name}
        type={type}
        open={asking === 'rename'}
        refresh={refresh}
        onClose={close}
      />
      <Remove
        type={type}
        open={asking === 'delete'}
        refresh={refresh}
        onClose={close}
        onGone={onGone}
      />
    </>
  )
}
