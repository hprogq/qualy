import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon } from 'lucide-react'
import { assertNever, useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { ConfirmDialog, Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { Textarea } from '@qualy/ui/textarea'
import { toast } from '@qualy/ui/toast'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { assessmentApi } from '../../../api.ts'
import { type ItemDto, trimAmount } from '../../../entry/model.ts'
import { itemKey } from '../../question-keys.ts'
import { Choice } from '../../Choice.tsx'
import { copyable, copyOf, draftOf, TITLE_MOST } from '../../editor/draft/reading.ts'
import { configOf, itemTypeOf, maxEntriesOf } from '../../editor/draft/writing.ts'
import { whyNotPublished } from '../../editor/refusals.ts'
import { groupChoicesOf } from '../../structure.ts'
import type { PaperQuestion } from '../tree.ts'
import type { Landing } from '../use-carry.ts'
import type { PaperEdits } from '../use-edits.ts'
import type { PaperWork } from '../use-paper.ts'
import { groupNameOf, nameOf } from '../words.ts'
import * as m from '#messages'

// What is asked before something is done to a question as a whole: another one
// made from it, a place of its own somewhere else, taken out of use and into
// use again, or taken away.

const styles = stylex.create({
  words: { margin: 0, fontSize: 14, lineHeight: '22px', color: tokens.surfaceMutedForeground },
  comes: {
    display: 'flex',
    flexDirection: 'column',
    gap: 7,
    margin: 0,
    paddingInlineStart: 18,
    fontSize: 14,
    lineHeight: '22px',
    listStyleType: 'disc',
    color: tokens.surfaceMutedForeground,
  },
  figure: { fontWeight: 600, color: tokens.foreground, fontVariantNumeric: 'tabular-nums' },
  due: { color: tokens.warningForeground },
  ways: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, fontSize: 15 },
  from: { color: tokens.mutedForeground },
  to: { fontWeight: 600 },
  glyph: { width: 16, height: 16, flexShrink: 0, color: tokens.mutedForeground },
})

interface Window {
  readonly open: boolean
  readonly work: PaperWork
  readonly onClose: () => void
}

const placesOf = ({ groups, tree }: PaperWork) =>
  groupChoicesOf(groups, tree.root?.id ?? null, {
    unnamed: m.items_groupUnnamed(),
    paper: m.items_groupWhole(),
  }).map(({ id: value, label }) => ({ value, label }))

const Foot = ({
  act,
  danger = false,
  ready,
  onAct,
  onClose,
}: {
  act: string
  danger?: boolean
  ready: boolean
  onAct: () => void
  onClose: () => void
}) => (
  <>
    <Button variant="outline" onClick={onClose}>
      {commonMessages.action_cancel()}
    </Button>
    <Button
      variant={danger ? 'destructive' : 'default'}
      disabled={!ready}
      data-testid="window-act"
      onClick={onAct}
    >
      {act}
    </Button>
  </>
)

/** another question set up as this one is, which nobody can file under yet */
export function CopyWindow({
  open,
  work,
  item,
  onClose,
  onMade,
}: Window & { item: ItemDto; onMade: (itemId: string) => void }) {
  const api = useApi(assessmentApi)
  const locale = useLocale()
  const { groups, options, compositions } = work
  // what somebody has written there and not saved goes with it
  const draft =
    compositions.resume(itemKey(item.id))?.draft ??
    (options === undefined ? null : draftOf(item, groups, options))
  const copy = draft === null ? null : copyOf(draft, (title) => m.items_copyTitle({ title }))
  const [title, setTitle] = useState(copy?.title ?? '')
  const [group, setGroup] = useState(item.scoreGroupId)
  const make = useApiMutation({
    mutationFn: () =>
      api.assessment.createItem({
        params: { batchId: work.batchId },
        payload: {
          itemType: itemTypeOf(copy!, item),
          title: title.trim(),
          scoreGroupId: group,
          maxEntries: maxEntriesOf(copy!),
          like: item.id,
          config: configOf(copy!, item, null, locale),
        },
      }),
    onSuccess: ({ item: made }) => {
      toast.success(m.paper_copied())
      work.put(made as ItemDto)
      onClose()
      void work.refresh()
      onMade(made.id)
    },
    onError: (error) => {
      switch (error._tag) {
        case 'ASSESSMENT_BATCH_NOT_FOUND':
          toast.error(m.error_batchNotFound())
          return
        case 'ASSESSMENT_BATCH_READ_ONLY':
          toast.error(m.error_batchReadOnly())
          return
        case 'ASSESSMENT_ITEM_CONFIG_INVALID':
          toast.error(m.items_fixCount({ count: error.issues.length }))
          return
        default:
          assertNever(error)
      }
    },
  })
  return (
    <FormDialog
      open={open}
      title={m.paper_copyTitle()}
      onClose={onClose}
      footer={
        <Foot
          act={m.items_copy()}
          ready={
            !make.isPending &&
            copy !== null &&
            copyable(copy) &&
            title.trim() !== '' &&
            group !== ''
          }
          onAct={() => make.mutate()}
          onClose={onClose}
        />
      }
    >
      <Field label={m.paper_questionName()} required>
        {(id, control) => (
          <Input
            id={id}
            {...control}
            autoFocus
            maxLength={TITLE_MOST}
            placeholder={m.paper_questionNameHint()}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        )}
      </Field>
      <Field label={m.items_fieldGroup()}>
        {(id) => <Choice id={id} value={group} options={placesOf(work)} onChange={setGroup} />}
      </Field>
      <p {...stylex.props(styles.words)}>{m.paper_copySays()}</p>
    </FormDialog>
  )
}

/** a question that counts elsewhere from now on; one in use in a round under way says why */
export function MoveWindow({
  open,
  work,
  edits,
  item,
  to,
  onClose,
}: Window & { edits: PaperEdits; item: ItemDto; to: Landing | null }) {
  const laid = to === null ? null : edits.landing(to)
  const [chosen, setChosen] = useState(laid?.groupId ?? '')
  const [reason, setReason] = useState('')
  const explains = work.running && item.status === 'active'
  const name = (groupId: string) => {
    const group = work.tree.groupOf(groupId)
    return group === undefined || group.parentGroupId === null
      ? m.items_groupWhole()
      : groupNameOf(group.name)
  }
  const target = work.tree.groupOf(chosen)
  return (
    <FormDialog
      open={open}
      title={m.paper_moveTitle()}
      description={nameOf(item.title)}
      onClose={onClose}
      footer={
        <Foot
          act={m.paper_move()}
          ready={
            chosen !== '' && chosen !== item.scoreGroupId && (!explains || reason.trim() !== '')
          }
          onAct={() => {
            edits.move({
              itemId: item.id,
              groupId: chosen,
              near: laid?.near,
              ...(explains ? { reason: reason.trim() } : {}),
            })
            onClose()
          }}
          onClose={onClose}
        />
      }
    >
      {laid === null ? (
        <Field label={m.paper_moveInto()} required>
          {(id) => (
            <Choice
              id={id}
              value={chosen}
              placeholder={m.paper_groupPick()}
              options={placesOf(work).filter(({ value }) => value !== item.scoreGroupId)}
              onChange={setChosen}
            />
          )}
        </Field>
      ) : (
        <p {...stylex.props(styles.words, styles.ways)}>
          <span {...stylex.props(styles.from)}>{name(item.scoreGroupId)}</span>
          <ArrowRightIcon aria-hidden {...stylex.props(styles.glyph)} />
          <span {...stylex.props(styles.to)}>{name(chosen)}</span>
        </p>
      )}
      {target !== undefined && (
        <p {...stylex.props(styles.words)}>
          {target.parentGroupId === null
            ? m.paper_moveSaysWhole()
            : target.cap === null
              ? m.paper_moveSaysFree({ name: name(chosen) })
              : m.paper_moveSays({ name: name(chosen), cap: trimAmount(target.cap) })}
        </p>
      )}
      {explains && (
        <Field label={m.paper_moveReason()} required>
          {(id, control) => (
            <Textarea
              id={id}
              {...control}
              rows={2}
              maxLength={500}
              placeholder={m.paper_reasonHint()}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          )}
        </Field>
      )}
    </FormDialog>
  )
}

/** taken out of use: what that ends, and what it leaves out of everybody's points */
export function StopWindow({ open, work, item, onClose }: Window & { item: ItemDto }) {
  const api = useApi(assessmentApi)
  const [reason, setReason] = useState('')
  const standing = work.standing.get(item.id)
  const unsaved = work.compositions.unsaved.has(itemKey(item.id))
  const stop = useApiMutation({
    mutationFn: () =>
      api.assessment.setItemStatus({
        params: { itemId: item.id },
        payload: { status: 'voided', reason: reason.trim() },
      }),
    onSuccess: () => {
      toast.success(m.paper_stopped())
      work.compositions.drop(itemKey(item.id))
      onClose()
      void work.refresh()
    },
    onError: (error) => toast.error(whyNotPublished(error)),
  })
  const counted = (count: number, says: string) =>
    count === 0 ? null : (
      <li>
        <span {...stylex.props(styles.figure)}>{m.records_many({ count })}</span> {says}
      </li>
    )
  return (
    <FormDialog
      open={open}
      title={m.items_voidTitle()}
      description={nameOf(item.title)}
      onClose={onClose}
      footer={
        <Foot
          danger
          act={m.items_void()}
          ready={!stop.isPending && reason.trim() !== ''}
          onAct={() => stop.mutate()}
          onClose={onClose}
        />
      }
    >
      <ul data-testid="stop-comes" {...stylex.props(styles.comes)}>
        {counted(standing?.unfinished ?? 0, m.paper_stopEnds())}
        {counted(standing?.passed ?? 0, m.paper_stopLeavesOut())}
        <li>{m.paper_stopShut()}</li>
        {unsaved && <li {...stylex.props(styles.due)}>{m.paper_stopUnsaved()}</li>}
      </ul>
      <Field label={m.paper_stoppedWhy()} required>
        {(id, control) => (
          <Textarea
            id={id}
            {...control}
            rows={2}
            maxLength={500}
            autoFocus
            placeholder={m.paper_stopHint()}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </Field>
    </FormDialog>
  )
}

export function ResumeWindow({
  open,
  edits,
  item,
  onClose,
}: Omit<Window, 'work'> & { edits: PaperEdits; item: ItemDto }) {
  return (
    <ConfirmDialog
      open={open}
      title={m.paper_resumeTitle({ name: nameOf(item.title) })}
      description={m.paper_resumeSays()}
      confirmLabel={m.items_restore()}
      cancelLabel={commonMessages.action_cancel()}
      onCancel={onClose}
      onConfirm={() => {
        edits.resume(item.id)
        onClose()
      }}
    />
  )
}

/** one that was never in use leaves without a trace, and one never saved has none to leave */
export function RemoveWindow({
  open,
  work,
  edits,
  question,
  onClose,
}: Window & { edits: PaperEdits; question: PaperQuestion }) {
  return (
    <ConfirmDialog
      open={open}
      tone="destructive"
      title={m.items_deleteConfirm({ title: nameOf(question.title) })}
      description={m.items_deleteConfirmHint()}
      confirmLabel={m.items_delete()}
      cancelLabel={commonMessages.action_cancel()}
      onCancel={onClose}
      onConfirm={() => {
        if (question.item === null) work.compositions.drop(question.key)
        else edits.remove(question.item.id)
        onClose()
      }}
    />
  )
}

export function DropGroupWindow({
  open,
  name,
  onClose,
  onDrop,
}: Omit<Window, 'work'> & { name: string; onDrop: () => void }) {
  return (
    <ConfirmDialog
      open={open}
      tone="destructive"
      title={m.items_deleteConfirm({ title: name })}
      description={m.paper_dropGroupSays()}
      confirmLabel={m.items_delete()}
      cancelLabel={commonMessages.action_cancel()}
      onCancel={onClose}
      onConfirm={() => {
        onDrop()
        onClose()
      }}
    />
  )
}
