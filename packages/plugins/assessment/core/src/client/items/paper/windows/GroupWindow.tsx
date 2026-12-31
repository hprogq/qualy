import { type ChangeEvent, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { ToldNote } from '@qualy/ui/folio'
import { Input } from '@qualy/ui/input'
import { Textarea } from '@qualy/ui/textarea'
import { toast } from '@qualy/ui/toast'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { assessmentApi } from '../../../api.ts'
import { trimAmount, unitsOf } from '../../../entry/model.ts'
import { Choice } from '../../Choice.tsx'
import type { TreeGroup } from '../../paper.ts'
import { groupChoicesOf } from '../../structure.ts'
import { pathOf } from '../path-of.ts'
import { groupsRefused, groupSpec } from '../use-edits.ts'
import type { PaperWork } from '../use-paper.ts'
import { groupNameOf } from '../words.ts'
import * as m from '#messages'

// One group: what it is called, what it counts in, and how much at most and at
// least. The outermost of them is what the round is worth, and counts in
// nothing. A save sends the whole tree, and every group keeps its own id.

const styles = stylex.create({
  two: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    alignItems: 'start',
    gap: 14,
  },
  unit: { fontSize: 14, color: tokens.mutedForeground },
  note: { margin: 0, fontSize: 13.5, lineHeight: '21px', color: tokens.mutedForeground },
  due: { color: tokens.warningForeground },
})

/** as it is typed; a group of deductions counts from less than nothing */
const AMOUNT = /^-?\d{0,9}(?:\.\d{0,4})?$/

const written = (amount: string | null): string => (amount === null ? '' : trimAmount(amount))
const sent = (words: string): string | null => {
  const said = words.trim().replace(/\.$/, '')
  return said === '' || said === '-' ? null : said
}
const same = (words: string, amount: string | null): boolean => {
  const said = sent(words)
  return said === null || amount === null ? said === amount : unitsOf(said) === unitsOf(amount)
}

const REFUSED: Readonly<Record<string, () => string>> = {
  'group-not-found': m.items_groupRefusedNotFound,
  'floor-above-cap': () => m.paper_floorAbove({ whole: 'no' }),
  'reason-required': m.items_groupRefusedReason,
  'parent-not-in-batch': m.items_groupRefusedParent,
  'parent-is-self': m.items_groupRefusedParent,
  'parent-cycle': m.items_groupRefusedParent,
  'one-paper-only': m.items_groupRefusedParent,
}

export function GroupWindow({
  open,
  work,
  group,
  parentId,
  onClose,
  onMade,
}: {
  open: boolean
  work: PaperWork
  /** none while it is made */
  group: TreeGroup | null
  /** what a new one is made in; null for the outermost, which is in nothing */
  parentId: string | null
  onClose: () => void
  /** a new one is there */
  onMade: (groupId: string) => void
}) {
  const api = useApi(assessmentApi)
  const { groups, batchId, version, running, tree } = work
  const whole = group === null ? parentId === null : group.parentGroupId === null
  const [name, setName] = useState(group?.name ?? (whole ? m.items_paperDefaultName() : ''))
  const [parent, setParent] = useState(group?.parentGroupId ?? parentId ?? '')
  const [cap, setCap] = useState(group === null ? (whole ? '100' : '') : written(group.cap))
  const [floor, setFloor] = useState(written(group?.floor ?? null))
  const [reason, setReason] = useState('')

  // it may count in any group but itself and what lies in it
  const inside = (id: string): boolean =>
    group !== null && (id === group.id || pathOf(tree, id).some((one) => one.id === group.id))
  const places = groupChoicesOf(groups, tree.root?.id ?? null, {
    unnamed: m.items_groupUnnamed(),
    paper: m.items_groupWhole(),
  }).filter(({ id }) => !inside(id))

  const [most, least] = [sent(cap), sent(floor)]
  const crossed = most !== null && least !== null && unitsOf(least) > unitsOf(most)
  const above = whole ? undefined : tree.groupOf(parent)
  // more than what it counts in takes, which is no mistake but worth knowing
  const beyond =
    above !== undefined && above.cap !== null && most !== null && unitsOf(most) > unitsOf(above.cap)
  const moved =
    group !== null &&
    (!same(cap, group.cap) ||
      !same(floor, group.floor) ||
      (!whole && parent !== group.parentGroupId))
  const explains = moved && running

  const save = useApiMutation({
    mutationFn: () => {
      const values = {
        name: name.trim(),
        cap: most,
        floor: least,
        parentGroupId: whole ? null : parent === '' ? (tree.root?.id ?? null) : parent,
      }
      // in another group it stands after those there are
      const last = group !== null && values.parentGroupId !== group.parentGroupId
      const all = groups.map((one) =>
        one.id === group?.id
          ? { ...groupSpec(one), ...values, ...(last ? { sortOrder: groups.length } : {}) }
          : groupSpec(one),
      )
      return api.assessment.replaceScoreGroups({
        params: { batchId },
        payload: {
          groups: group === null ? [...all, values] : all,
          expectedVersion: version,
          ...(reason.trim() === '' ? {} : { reason: reason.trim() }),
        },
      })
    },
    onSuccess: (saved) => {
      toast.success(m.items_groupsSaved())
      const known = new Set(groups.map(({ id }) => id))
      const made = saved.groups.find(({ id }) => !known.has(id))
      work.putGroups(saved)
      onClose()
      void work.refresh()
      if (group === null && !whole && made !== undefined) onMade(made.id)
    },
    onError: (error) => {
      if (error._tag === 'ASSESSMENT_SCORE_GROUP_VERSION_CONFLICT') {
        // what was typed stays, over the groups as they are now
        toast.error(m.paper_groupsChanged())
        void work.refresh()
        return
      }
      const [first] = error._tag === 'ASSESSMENT_SCORE_GROUP_INVALID' ? error.refusals : []
      const says = first === undefined ? undefined : REFUSED[first.reason]
      toast.error(says === undefined ? groupsRefused(error) : says())
    },
  })
  const typed = (set: (words: string) => void) => (event: ChangeEvent<HTMLInputElement>) => {
    if (AMOUNT.test(event.target.value)) set(event.target.value)
  }
  return (
    <FormDialog
      open={open}
      title={
        whole
          ? group === null
            ? m.items_paperStartTitle()
            : m.items_paperEdit()
          : group === null
            ? m.items_groupNew()
            : m.paper_editGroup()
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button
            disabled={
              save.isPending || name.trim() === '' || crossed || (explains && reason.trim() === '')
            }
            onClick={() => save.mutate()}
          >
            {m.items_save()}
          </Button>
        </>
      }
    >
      <Field label={m.items_groupName()} required>
        {(id, control) => (
          <Input
            id={id}
            {...control}
            autoFocus={group === null}
            maxLength={100}
            placeholder={whole ? m.paper_wholeNameHint() : m.paper_groupNameHint()}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        )}
      </Field>
      {!whole && (
        <Field label={m.items_groupParent()}>
          {(id) => (
            <Choice
              id={id}
              value={parent}
              options={places.map(({ id: value, label }) => ({ value, label }))}
              onChange={setParent}
            />
          )}
        </Field>
      )}
      <div {...stylex.props(styles.two)}>
        <Field label={whole ? m.items_paperTotal() : m.items_groupCap()}>
          {(id) => (
            <Input
              id={id}
              inputMode="decimal"
              value={cap}
              placeholder={m.items_structureUncapped()}
              onChange={typed(setCap)}
              tail={<span {...stylex.props(styles.unit)}>{m.items_fixedValueUnit()}</span>}
            />
          )}
        </Field>
        <Field label={m.items_groupFloor()}>
          {(id) => (
            <Input
              id={id}
              inputMode="decimal"
              value={floor}
              placeholder={m.items_paperFloorNone()}
              onChange={typed(setFloor)}
              tail={<span {...stylex.props(styles.unit)}>{m.items_fixedValueUnit()}</span>}
            />
          )}
        </Field>
      </div>
      {crossed ? (
        <p role="alert" {...stylex.props(styles.note, styles.due)}>
          {m.paper_floorAbove({ whole: whole ? 'yes' : 'no' })}
        </p>
      ) : beyond ? (
        <ToldNote>
          {above.parentGroupId === null
            ? m.paper_beyondTotal({ cap: trimAmount(above.cap ?? '') })
            : m.paper_beyondAbove({
                name: groupNameOf(above.name),
                cap: trimAmount(above.cap ?? ''),
              })}
        </ToldNote>
      ) : null}
      {explains && (
        <Field label={m.items_fieldReason()} required>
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
