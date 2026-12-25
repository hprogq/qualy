import type { ApiResult } from '@qualy/web-runtime/api'
import type { assessmentApi } from '../api.ts'
import type { ChangeLine } from '../changes/ChangeList.tsx'
import { actsSaid } from './words.ts'
import * as m from '#messages'

// What was done to the stages of a round, as a reader would say it: the act by
// a name, and everything it made different in lines under it.

export type StageActDto = ApiResult<
  typeof assessmentApi,
  'assessment',
  'listPhaseChanges'
>['items'][number]
type Edit = StageActDto['edits'][number]

export type StageActKind =
  | 'template'
  | 'added'
  | 'removed'
  | 'entered'
  | 'early'
  | 'order'
  | 'undated'
  | 'dated'
  | 'time'
  | 'opens'
  | 'scope'
  | 'written'

type Of<Kind extends Edit['of'], One = Edit> = One extends { readonly of: infer Kinds }
  ? Kind extends Kinds
    ? One
    : never
  : never
const every = <Kind extends Edit['of']>(edits: readonly Edit[], kind: Kind) =>
  edits.filter((edit): edit is Of<Kind> => edit.of === kind)

/** what an act was about, by the first of these it did */
export const actKind = ({
  template,
  edits,
}: Pick<StageActDto, 'template' | 'edits'>): StageActKind => {
  const has = (kind: Edit['of']) => edits.some(({ of }) => of === kind)
  const [entered] = every(edits, 'entered')
  if (template !== null) return 'template'
  if (has('added')) return 'added'
  if (has('removed')) return 'removed'
  if (entered !== undefined) {
    return entered.due !== null && Date.parse(entered.at) < Date.parse(entered.due)
      ? 'early'
      : 'entered'
  }
  if (has('order')) return 'order'
  const times = every(edits, 'time')
  if (times.length > 0) {
    if (times.every(({ to }) => to === null)) return 'undated'
    return times.every(({ from }) => from === null) ? 'dated' : 'time'
  }
  if (edits.every(({ of }) => of === 'opens')) return 'opens'
  if (edits.every(({ of }) => of === 'items' || of === 'people')) return 'scope'
  return 'written'
}

export const actTitle = (act: Pick<StageActDto, 'template' | 'edits'>): string => {
  const { edits } = act
  const kind = actKind(act)
  switch (kind) {
    case 'template':
      return m.stages_actTemplate()
    case 'added': {
      const added = every(edits, 'added')
      return added.length === 1
        ? m.stages_actAdded({ name: added[0]!.stage })
        : m.stages_actAddedSome({ count: added.length })
    }
    case 'removed': {
      const gone = every(edits, 'removed')
      return gone.length === 1
        ? m.stages_actRemoved({ name: gone[0]!.stage })
        : m.stages_actRemovedSome({ count: gone.length })
    }
    case 'entered':
      return m.stages_actEntered({ name: every(edits, 'entered')[0]!.stage })
    case 'early':
      return m.stages_actEarly({ name: every(edits, 'entered')[0]!.stage })
    case 'order':
      return m.stages_order()
    case 'undated':
      return m.stages_undate()
    case 'dated':
      return m.stages_setTime()
    case 'time':
      return m.stages_changeTime()
    case 'opens':
      return m.stages_actOpens()
    case 'scope':
      return m.stages_actScope()
    case 'written':
      return m.stages_actWritten()
  }
}

/** the lines under the title; what the title says is not said again */
export const actLines = (
  act: Pick<StageActDto, 'template' | 'edits'>,
  moment: (at: number) => string,
): readonly ChangeLine[] => {
  const kind = actKind(act)
  const at = (when: string | null) =>
    when === null ? m.stages_undated() : moment(Date.parse(when))
  // several that came or went without a time are only named, and one alone is
  // named by the title
  const loose = [...every(act.edits, 'added'), ...every(act.edits, 'removed')].filter(
    (edit) => edit.at === null,
  )
  const names: readonly ChangeLine[] =
    kind === 'template' || loose.length < 2
      ? []
      : [{ name: loose.map(({ stage }) => stage).join(m.settings_listJoin()) }]
  const lines = act.edits.flatMap((edit): readonly ChangeLine[] => {
    switch (edit.of) {
      case 'added':
        return edit.at === null
          ? []
          : [{ name: m.stages_starting({ name: edit.stage }), to: at(edit.at) }]
      case 'removed':
        return edit.at === null
          ? []
          : [{ name: m.stages_wasStarting({ name: edit.stage }), to: at(edit.at) }]
      case 'entered':
        return kind === 'early'
          ? [{ name: m.stages_wasDue(), from: at(edit.due), to: at(edit.at) }]
          : kind === 'entered'
            ? []
            : [{ name: m.stages_actEntered({ name: edit.stage }) }]
      case 'time':
        return [
          {
            name: m.stages_starting({ name: edit.stage }),
            from: edit.from === null ? undefined : at(edit.from),
            to: at(edit.to),
          },
        ]
      case 'order':
        return [{ name: m.stages_newOrder(), to: edit.stages.join(m.settings_listJoin()) }]
      case 'opens':
        return [
          ...(edit.opened.length === 0
            ? []
            : [
                {
                  name: m.stages_quoted({ name: edit.stage }),
                  to: m.stages_openedActs({ acts: actsSaid(edit.opened) }),
                },
              ]),
          ...(edit.closed.length === 0
            ? []
            : [
                {
                  name: m.stages_quoted({ name: edit.stage }),
                  to: m.stages_closedActs({ acts: actsSaid(edit.closed) }),
                },
              ]),
        ]
      case 'items':
        return [
          {
            name: m.stages_itemsOf({ name: edit.stage }),
            from:
              edit.from === 0 ? m.stages_everything() : m.stages_someItems({ count: edit.from }),
            to: edit.to === 0 ? m.stages_everything() : m.stages_someItems({ count: edit.to }),
          },
        ]
      case 'people':
        return [
          {
            name: m.stages_peopleOf({ name: edit.stage }),
            from:
              edit.from === 0 ? m.stages_everything() : m.stages_somePeople({ count: edit.from }),
            to: edit.to === 0 ? m.stages_everything() : m.stages_somePeople({ count: edit.to }),
          },
        ]
      case 'name':
        return [{ name: m.stages_nameChanged(), from: edit.from, to: edit.stage }]
      case 'description':
        return [{ name: m.stages_descriptionOf({ name: edit.stage }) }]
      case 'entryNote':
        return [
          {
            name: m.stages_noteOf({ name: edit.stage }),
            from: edit.from === '' ? undefined : edit.from,
            to: edit.to === '' ? m.stages_noNote() : edit.to,
          },
        ]
    }
  })
  return [...names, ...lines]
}
