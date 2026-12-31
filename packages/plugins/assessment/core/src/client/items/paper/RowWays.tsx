import { useEffect } from 'react'
import { focusBack } from '@qualy/ui/focus-back'
import { useLingering } from '@qualy/ui/use-lingering'
import { useList } from '@qualy/web-i18n'
import { useWhen } from '@qualy/web-runtime/when'
import { useLead } from '../../round-claims/use-lead.ts'
import { trimAmount } from '../../entry/model.ts'
import { type WayFact, WayKey, WayLink, Ways } from '../../people/Ways.tsx'
import { newQuestion } from '../question-keys.ts'
import type { TreeGroup } from '../paper.ts'
import type { PaperGo } from '../use-place.ts'
import { questionActs } from '../structure.ts'
import type { Ask } from './asks.ts'
import type { PaperQuestion } from './tree.ts'
import type { PaperEdits } from './use-edits.ts'
import type { PaperWork } from './use-paper.ts'
import type { Press } from './use-press.ts'
import { groupNameOf, isAutomatic, nameOf, newsWords } from './words.ts'
import * as m from '#messages'

// What stands behind a line of the paper: which question or group it is, and
// the ways on from it, each said before it is taken. A press opens it where
// the press was, as the name of a person does elsewhere in a round.

/** a little beside the pointer, so that what was pressed is still seen */
const BESIDE = 36
const UNDER = 16

export function RowWays({
  work,
  go,
  ask,
  edits,
  press,
}: {
  work: PaperWork
  go: PaperGo
  ask: Ask
  edits: PaperEdits
  press: Press
}) {
  // what it told of is still there while it goes away
  const shown = useLingering(press.pressed)
  const open = press.pressed !== null
  const { shut: gone } = press
  // it stands where the press was, and the line it is about does not once the
  // list has gone on under it
  useEffect(() => {
    if (!open) return
    const stood = new Map<EventTarget, number>()
    const onScroll = ({ target }: Event) => {
      if (!(target instanceof Element) || target.closest('[role="dialog"]') !== null) return
      const from = stood.get(target)
      if (from === undefined) stood.set(target, target.scrollTop)
      else if (Math.abs(target.scrollTop - from) > 4) gone()
    }
    window.addEventListener('scroll', onScroll, true)
    return () => window.removeEventListener('scroll', onScroll, true)
  }, [open, gone])
  if (shown === null) return null
  const shut = () => press.shut()
  const pick = (act: () => void) => () => {
    shut()
    act()
  }
  const frame = {
    open,
    onOpenChange: (next: boolean) => {
      if (next) return
      shut()
      focusBack(shown.from)
    },
    offset: UNDER,
    trigger: (
      <span
        aria-hidden
        style={{ position: 'fixed', insetInlineStart: shown.x - BESIDE, insetBlockStart: shown.y }}
      />
    ),
  }
  if (shown.kind === 'group') {
    const group = work.tree.groupOf(shown.key)
    return group === undefined ? null : (
      <GroupWays {...{ work, go, ask, frame, group, pick, shut }} />
    )
  }
  const question = work.tree.questions.find(({ key }) => key === shown.key)
  return question === undefined ? null : (
    <QuestionWays {...{ work, go, ask, edits, frame, question, pick, shut }} />
  )
}

type Frame = Pick<Parameters<typeof Ways>[0], 'open' | 'onOpenChange' | 'offset' | 'trigger'>
interface Behind {
  readonly work: PaperWork
  readonly go: PaperGo
  readonly ask: Ask
  readonly frame: Frame
  /** goes away, and then does it */
  readonly pick: (act: () => void) => () => void
  readonly shut: () => void
}

/** the groups above something, down to the one it lies in */
const pathWords = (work: PaperWork, groupId: string | null): string => {
  const names: string[] = []
  let at = groupId === null ? undefined : work.tree.groupOf(groupId)
  while (at !== undefined && at.parentGroupId !== null) {
    names.unshift(groupNameOf(at.name))
    at = work.tree.groupOf(at.parentGroupId)
  }
  return names.length === 0 ? m.items_groupWhole() : names.join(' / ')
}

function GroupWays({ work, go, ask, frame, group, pick, shut }: Behind & { group: TreeGroup }) {
  const { closed, batchId } = work
  const points = (amount: string | null, none: string) =>
    amount === null ? none : m.paper_points({ amount: trimAmount(amount) })
  const empty = work.tree.ownOf(group.id).length + work.tree.kidsOf(group.id).length === 0
  return (
    <Ways
      {...frame}
      role={pathWords(work, group.parentGroupId)}
      name={groupNameOf(group.name)}
      facts={[
        { name: m.items_groupCap(), says: points(group.cap, m.items_structureUncapped()) },
        { name: m.items_groupFloor(), says: points(group.floor, m.items_paperFloorNone()) },
      ]}
      {...(closed
        ? {}
        : {
            deeds: (
              <>
                <WayKey onPick={pick(() => go.toSetup(newQuestion(), 'home', { into: group.id }))}>
                  {m.paper_newQuestion()}
                </WayKey>
                <WayKey onPick={pick(() => ask({ kind: 'new-group', parentId: group.id }))}>
                  {m.paper_newInner()}
                </WayKey>
                {empty && (
                  <WayKey danger onPick={pick(() => ask({ kind: 'drop-group', group }))}>
                    {m.paper_dropGroup()}
                  </WayKey>
                )}
              </>
            ),
          })}
    >
      <WayKey onPick={pick(() => go.toGroup(group.id))}>{m.paper_details()}</WayKey>
      {!closed && (
        <WayKey onPick={pick(() => ask({ kind: 'group', group }))}>{m.paper_editGroup()}</WayKey>
      )}
      <WayLink
        page="assessment/batch-statistics"
        params={{ batchId }}
        search={{ tab: 'items', group: work.tree.topOf(group.id)?.id ?? '' }}
        onGone={shut}
      >
        {m.statistics_title()}
      </WayLink>
    </Ways>
  )
}

function QuestionWays({
  work,
  go,
  ask,
  edits,
  frame,
  question,
  pick,
  shut,
}: Behind & { edits: PaperEdits; question: PaperQuestion }) {
  const { moment } = useWhen()
  const listed = useList()
  const { batchId } = work
  const { item } = question
  const lead = useLead('items')
  const at = {
    ...frame,
    role: pathWords(work, question.groupId),
    name: nameOf(question.title),
  }
  if (item === null) {
    return (
      <Ways
        {...at}
        facts={[{ name: m.paper_version(), says: m.items_versionNew() }]}
        deeds={
          <WayKey danger onPick={pick(() => ask({ kind: 'remove', question }))}>
            {m.items_delete()}
          </WayKey>
        }
      >
        <WayKey onPick={pick(() => go.toSetup(question.key, 'home', { into: question.groupId }))}>
          {m.paper_goOn()}
        </WayKey>
      </Ways>
    )
  }
  const standing = work.standing.get(item.id)
  const acts = questionActs(item.status, work.batch.status)
  const revision = item.currentRevision
  const used = item.status !== 'draft'
  const facts: WayFact[] = [
    {
      name: m.paper_version(),
      says: used ? m.items_versionNo({ no: revision?.revisionNo ?? 1 }) : m.paper_neverUsed(),
    },
    ...(revision === null
      ? []
      : [
          {
            name: m.paper_saved(),
            says: (
              <>
                <span>{moment(Date.parse(revision.createdAt))}</span>
                {standing?.savedBy != null && <span>{standing.savedBy}</span>}
              </>
            ),
          },
        ]),
  ]
  const news = item.status === 'voided' ? [] : newsWords(standing?.news ?? [], listed)
  const notes = [...news, ...(question.unsaved ? [m.items_unsaved()] : [])]
  const some = acts.publish || acts.copy || acts.restore || acts.void || acts.delete
  return (
    <Ways
      {...at}
      facts={facts}
      note={notes.length === 0 ? undefined : listed(notes)}
      {...(some
        ? {
            deeds: (
              <>
                {acts.publish && (
                  <WayKey onPick={pick(() => edits.publish(item.id))}>{m.items_publish()}</WayKey>
                )}
                {acts.copy && (
                  <WayKey onPick={pick(() => ask({ kind: 'copy', item }))}>{m.items_copy()}</WayKey>
                )}
                {!work.closed && item.status !== 'voided' && (
                  <WayKey onPick={pick(() => ask({ kind: 'move', item, to: null }))}>
                    {m.paper_moveTo()}
                  </WayKey>
                )}
                {acts.restore && (
                  <WayKey onPick={pick(() => ask({ kind: 'resume', item }))}>
                    {m.items_restore()}
                  </WayKey>
                )}
                {acts.void && (
                  <WayKey danger onPick={pick(() => ask({ kind: 'stop', item }))}>
                    {m.items_void()}
                  </WayKey>
                )}
                {acts.delete && (
                  <WayKey danger onPick={pick(() => ask({ kind: 'remove', question }))}>
                    {m.items_delete()}
                  </WayKey>
                )}
              </>
            ),
          }
        : {})}
    >
      <WayKey onPick={pick(() => go.toQuestion(item.id))}>{m.paper_details()}</WayKey>
      <WayKey onPick={pick(() => go.toSetup(item.id))}>
        {work.closed || item.status === 'voided' ? m.paper_seeSetup() : m.paper_setup()}
      </WayKey>
      {used && !isAutomatic(item) && (
        <WayLink
          page="assessment/batch-claims"
          params={{ batchId }}
          search={{ item: item.id, ...lead }}
          {...(standing === undefined
            ? {}
            : { figure: m.records_many({ count: standing.claims }) })}
          onGone={shut}
        >
          {m.records_tab()}
        </WayLink>
      )}
      {used && (
        <WayLink
          page="assessment/batch-statistics"
          params={{ batchId }}
          search={{ tab: 'items', item: item.id }}
          onGone={shut}
        >
          {m.statistics_title()}
        </WayLink>
      )}
    </Ways>
  )
}
