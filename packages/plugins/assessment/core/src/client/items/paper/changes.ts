import type { ApiResult } from '@qualy/web-runtime/api'
import type { assessmentApi } from '../../api.ts'
import type { ChangeLine } from '../../changes/ChangeList.tsx'
import { trimAmount } from '../../entry/model.ts'
import { groupNameOf, nameOf } from './words.ts'
import * as m from '#messages'

// What was changed about the questions and the groups of a round, in words:
// what somebody did, and for each thing that is different what it was and what
// it is. What is in a version of a question is told by the parts of it.

export type PaperChangeDto = ApiResult<
  typeof assessmentApi,
  'assessment',
  'listPaperChanges'
>['items'][number]
type Edit = PaperChangeDto['edits'][number]

const PART: Readonly<Record<Extract<Edit, { of: 'part' }>['part'], () => string>> = {
  basics: () => m.items_tabBasics(),
  scoring: () => m.items_scoringMethod(),
  form: () => m.question_fields(),
  review: () => m.items_reviewChain(),
  basis: () => m.question_basis(),
}

/** moved and nothing else is an act of its own to whoever did it */
const isMove = ({ kind, act, edits }: PaperChangeDto): boolean =>
  act === 'edited' && edits.length > 0 && edits.every(({ of }) => of === 'group') && kind === 'item'

export const actWords = (change: PaperChangeDto): string =>
  isMove(change)
    ? m.paper_actMoved()
    : (change.kind === 'item' ? m.paper_actItem : m.paper_actGroup)({ act: change.act })

export const subjectWords = ({ kind, name }: PaperChangeDto): string =>
  kind === 'item' ? nameOf(name) : groupNameOf(name)

const lineOf = (edit: Edit, change: PaperChangeDto): ChangeLine => {
  switch (edit.of) {
    case 'name':
      return { name: m.items_name(), from: nameOf(edit.from), to: nameOf(edit.to) }
    case 'group': {
      const said = (name: string | null) => (name === null ? m.items_groupWhole() : name)
      return {
        name: change.kind === 'item' ? m.items_fieldGroup() : m.items_groupParent(),
        from: said(edit.from),
        to: said(edit.to),
      }
    }
    case 'cap':
    case 'floor': {
      const none = edit.of === 'cap' ? m.items_structureUncapped() : m.items_paperFloorNone()
      const said = (amount: string | null) =>
        amount === null ? none : m.paper_points({ amount: trimAmount(amount) })
      return {
        name: edit.of === 'cap' ? m.items_groupCap() : m.items_groupFloor(),
        from: said(edit.from),
        to: said(edit.to),
      }
    }
    case 'most': {
      const said = (count: number | null) =>
        count === null ? m.items_maxEntriesAny() : m.records_many({ count })
      return { name: m.items_fieldMax(), from: said(edit.from), to: said(edit.to) }
    }
    case 'part':
      return { name: PART[edit.part]() }
  }
}

/** as many of them as say what it was about */
const SHOWN = 3

/** the parts of a question that are different stand together on one line; everything else says from what to what */
export const changeLines = (
  change: PaperChangeDto,
  listed: (names: readonly string[]) => string,
): readonly ChangeLine[] => {
  const parts = change.edits.filter(({ of }) => of === 'part')
  const plain = change.edits.filter(({ of }) => of !== 'part').map((edit) => lineOf(edit, change))
  const all = [
    ...plain,
    ...(parts.length === 0
      ? []
      : [
          {
            name: m.paper_changedParts({
              parts: listed(parts.map((edit) => lineOf(edit, change).name)),
            }),
          },
        ]),
  ]
  return all.length <= SHOWN + 1
    ? all
    : [...all.slice(0, SHOWN), { name: m.paper_changedMore({ count: all.length - SHOWN }) }]
}
