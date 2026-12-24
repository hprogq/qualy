'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { ArrowLeftIcon } from 'lucide-react'

import {
  LoadFailure,
  ScreenFill,
  UiSlot,
  useApiQuery,
  useAssistantLocation,
  useLeaveGuard,
  useLoadFailure,
  usePageQueryState,
  usePageQueryUpdate,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection, ConfirmDialog } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { PageContainer } from '@qualy/ui/page-container'
import { Drill, type DrillMove } from '@qualy/ui/reveal'
import { Card, CardEmpty } from '@qualy/ui/screen'
import { useLingering } from '@qualy/ui/use-lingering'
import * as commonMessages from '@qualy/web-i18n/messages'

import { questionMakingSlot, type QuestionMakingContext } from '../../surfaces.ts'
import { assessmentApi } from '../api.ts'
import { NeighborKeys } from '../NeighborKeys.tsx'
import { AsideFrame } from '../batch/AsideFrame.tsx'
import { BatchScreen } from '../batch/BatchScreen.tsx'
import { standingOf } from '../batch/standing.ts'
import { type ItemDto } from '../entry/model.ts'
import { type BatchDto } from '../phase/model.ts'
import { DRAFT, draftKey, itemKey, useCompositions } from './compositions.ts'
import { QuestionDesk, type DeskHandle, type PaneState } from './editor/QuestionDesk.tsx'
import { copyOf, draftOf } from './editor/draft/reading.ts'
import type { Draft } from './editor/draft/shape.ts'
import type { EditorArea } from './editor/draft/problem.ts'
import { usualRoute } from './editor/routes.ts'
import { usePaneRoom } from './editor/use-pane-room.ts'
import { type Outline } from './editor/problems.ts'
import { GroupEditor } from './GroupEditor.tsx'
import { PaperShare } from './PaperShare.tsx'
import { StructureHead } from './StructureHead.tsx'
import { paperPage } from './page-shape.stylex.ts'
import { PaperStart, StartCard } from './PaperStart.tsx'
import { PublishDialog } from './PublishDialog.tsx'
import { QuestionList } from './QuestionList.tsx'
import { ReasonDialog } from './ReasonDialog.tsx'
import { ReviewGapNotice } from './ReviewGapNotice.tsx'
import { StructureTable } from './StructureTable.tsx'
import { VoidQuestionDialog } from './VoidQuestionDialog.tsx'
import { type GroupTarget, type TreeDraft, type TreeGroup } from './paper.ts'
import { QuestionSkeleton, StructureSkeleton } from './skeletons.tsx'
import {
  questionActs,
  structureRows,
  unpublishedOf,
  type Reach,
  type StructureRow,
  type UnpublishedSection,
} from './structure.ts'
import { useStandingOutline } from './use-standing-outline.ts'
import { useStructureEdits } from './use-structure-edits.ts'
import * as m from '#messages'

// Composing a round: the paper's structure, and one question opened out.
//
// Opening a question is a level down, not a different screen: the page is
// the same one, and going back lands on the row that was pressed. While one
// is open the whole paper stands beside it as a list, so going on to the
// next is a press rather than a way back and in again. A group is three
// fields, so it opens in a panel over the structure instead: nothing about
// it is worth losing sight of the tree for.
//
// Which question is open is in the address - a saved one by its id, one
// still being composed as `draft:<handle>` with the group it is being
// composed into beside it - so a reload, a shared link and the browser's own
// back button all land where the reader was. What is typed into any of them
// is kept for as long as the page is open, whichever is being looked at;
// only leaving the page asks what is to become of it.

const styles = stylex.create({
  // from right under the round's bar, as the roster begins
  structure: {
    containerName: paperPage.name,
    containerType: 'inline-size',
    display: 'flex',
    flexDirection: 'column',
    paddingTop: { default: 18, [breakpoints.phone]: 14 },
    paddingBottom: 24,
  },
  grow: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
  },
  // a question scrolls inside itself, so what holds it is held to the room it is given
  bounded: { minHeight: 0 },
  // a reading that failed is a card as tall as what it says, not the
  // height of the paper that did not arrive, and stands off the rail as the
  // paper does: as wide as what its margins leave
  failure: {
    width: 'auto',
    flexGrow: 0,
    margin: { default: 24, [breakpoints.phone]: 16 },
  },
  listTop: {
    display: 'flex',
    height: 48,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingInlineStart: 8,
    paddingInlineEnd: 6,
  },
  back: { paddingInline: 8, fontWeight: 400 },
  start: { display: 'flex', flexDirection: 'column', gap: 12 },
  barLead: { display: 'contents' },
  barWalk: { display: { default: 'inline-flex', '@media (max-width: 639.98px)': 'none' } },
  missing: { display: 'flex', flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
})

/** the round itself gone: nothing under it is there to read again */
const BATCH_MISSING = 'ASSESSMENT_BATCH_NOT_FOUND'

const AREAS: readonly EditorArea[] = ['basics', 'scoring', 'form', 'review', 'escalation']

/** the part of the form an address asks for; an older address says both routes with one word */
const areaNamed = (panel: string): EditorArea | null =>
  panel === 'rules' ? 'review' : (AREAS.find((area) => area === panel) ?? null)

/** a counter, so two things composed in one moment never share a handle */
let composed = 0
const freshHandle = () => `${Date.now().toString(36)}${(composed += 1).toString(36)}`

export default function ItemSettingsPage() {
  const [question] = usePageQueryState('question', '', { history: 'push' })
  const open = question !== ''
  return (
    <>
      {open && <ScreenFill from="always" />}
      <BatchScreen
        title={m.items_tab()}
        description={m.items_hint()}
        fixedNotices
        chrome="none"
        fill={open}
      >
        {(batch) => <Paper key={batch.id} batch={batch} question={question} />}
      </BatchScreen>
    </>
  )
}

/** the paper of one round: its structure, or the question the address names */
function Paper({ batch, question }: { batch: BatchDto; question: string }) {
  const batchId = batch.id
  const query = useApiQuery(assessmentApi)
  const queryClient = useQueryClient()
  const failures = useLoadFailure()

  const [composingInto] = usePageQueryState('group', '', { history: 'push' })
  const [panel] = usePageQueryState('panel', '', { history: 'replace' })
  // what stands beside the form: the question tried out unless the address
  // says otherwise, and the same from one question to the next
  const [besideForm, setBesideForm] = usePageQueryState('pane', '', { history: 'replace' })
  const pane = useMemo(
    (): PaneState => ({
      tab: besideForm === 'versions' ? 'versions' : 'try',
      off: besideForm === 'off',
    }),
    [besideForm],
  )
  const onPane = useCallback(
    (next: PaneState) =>
      setBesideForm(next.off ? 'off' : next.tab === 'versions' ? 'versions' : ''),
    [setBesideForm],
  )
  // one write for every key: two writes in one breath would each be made
  // from the address as it was before either
  const address = usePageQueryUpdate()

  const listed = query.assessment.listItems.queryOptions({ params: { batchId } })
  const groupsRead = useQuery(
    query.assessment.listScoreGroups.queryOptions({ params: { batchId } }),
  )
  const itemsRead = useQuery(listed)
  const optionsRead = useQuery(query.assessment.itemOptions.queryOptions({ params: { batchId } }))
  const alerts = useQuery({
    ...query.assessment.reviewAlerts.queryOptions({ params: { batchId }, query: {} }),
    refetchInterval: 60_000,
  })
  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: query.assessment.key() }),
    [queryClient, query],
  )
  const groups = useMemo(
    () => (groupsRead.data?.groups ?? []) as readonly TreeGroup[],
    [groupsRead.data],
  )
  const items = useMemo(() => (itemsRead.data?.items ?? []) as readonly ItemDto[], [itemsRead.data])
  const options = optionsRead.data
  const paper = groups.find((group) => group.parentGroupId === null)
  const paperId = paper?.id ?? null
  const sections = groups.filter((group) => group.parentGroupId === paperId)

  // ---- what is open --------------------------------------------------------
  const compositions = useCompositions()
  /**
   * The questions first saved while the page has been open, by the handle
   * each was composed under. Saving gives a question an id and the address
   * moves to it, and what is on screen has to stay the same thing.
   */
  const [savedAs, setSavedAs] = useState<ReadonlyMap<string, string>>(() => new Map())
  const handle = question.startsWith(DRAFT)
    ? question.slice(DRAFT.length)
    : ([...savedAs].find(([, id]) => id === question)?.[0] ?? null)
  const itemId = handle === null ? question : (savedAs.get(handle) ?? null)
  const item = itemId === null ? null : (items.find((one) => one.id === itemId) ?? null)
  useAssistantLocation(
    item?.title,
    item?.currentRevision?.revisionNo.toString(),
    item !== null && compositions.unsaved.has(itemKey(item.id)),
  )
  /** the desk the question is on, which its first save does not change */
  const desk = handle === null ? itemKey(question) : draftKey(handle)
  /** the name its changes are kept under, which its first save does */
  const composing = itemId === null ? draftKey(handle ?? '') : itemKey(itemId)

  const intoGroup = groups.some((one) => one.id === composingInto)
    ? composingInto
    : sections.length === 0
      ? (paperId ?? '')
      : ''
  const blank = useMemo(
    (): Draft | null =>
      options === undefined
        ? null
        : {
            ...draftOf(null, groups, options),
            scoreGroupId: intoGroup,
            stages: usualRoute(items, intoGroup, options),
          },
    [groups, items, options, intoGroup],
  )

  // ---- the paper as rows, unsaved questions among them ---------------------
  const waiting = new Map<string, TreeDraft>()
  for (const [key, one] of compositions.unsaved) {
    if (!key.startsWith(DRAFT)) continue
    const localId = key.slice(DRAFT.length)
    waiting.set(localId, { localId, groupId: one.groupId || (paperId ?? ''), title: one.title })
  }
  if (handle !== null && itemId === null && !waiting.has(handle)) {
    waiting.set(handle, { localId: handle, groupId: intoGroup || (paperId ?? ''), title: '' })
  }
  const rows = structureRows(groups, items, [...waiting.values()], paperId)
  const questions = rows.filter((row) => row.kind !== 'group')
  const keyOf = (row: StructureRow) => (row.kind === 'draft' ? draftKey(row.id) : itemKey(row.id))
  const at = questions.findIndex((row) => keyOf(row) === composing)

  // ---- moving about --------------------------------------------------------
  /** the question started last, whose name is where the reader begins */
  const [begun, setBegun] = useState<string | null>(null)
  const go = (row: StructureRow, part: EditorArea | null = null) => {
    setBegun(null)
    address(
      {
        question: row.kind === 'draft' ? draftKey(row.id) : row.id,
        group: row.kind === 'draft' ? (compositions.unsaved.get(keyOf(row))?.groupId ?? '') : '',
        panel: part === null || part === 'basics' ? '' : part,
      },
      { history: 'push' },
    )
  }
  const compose = (groupId: string) => {
    const key = draftKey(freshHandle())
    setBegun(key)
    address({ question: key, group: groupId, panel: '' }, { history: 'push' })
  }
  /**
   * Another question like one of these, open and still to be saved. It is
   * measured against a blank page, so that it counts as written from the
   * moment it is there.
   */
  const duplicate = (draft: Draft) => {
    if (options === undefined) return
    const copy = copyOf(draft, (title) => m.items_copyTitle({ title }))
    const key = draftKey(freshHandle())
    compositions.hold(key, { draft: copy, base: null, opening: draftOf(null, groups, options) })
    setBegun(key)
    address({ question: key, group: copy.scoreGroupId, panel: '' }, { history: 'push' })
  }
  // a panel put away stays away; which of its two views was open does not matter any more
  const leave = (history: 'push' | 'replace') =>
    address({ question: '', group: '', panel: '', pane: pane.off ? 'off' : '' }, { history })
  const close = () => leave('push')

  // Whether the reader is still here, read once a save has answered: the
  // address is written relative to the page that is open, and by then that
  // may be another one.
  const { pathname } = useLocation()
  const here = useRef<string | null>(null)
  useEffect(() => {
    here.current = pathname
    return () => {
      here.current = null
    }
  }, [pathname])
  const asked = useRef(question)
  useEffect(() => {
    asked.current = question
  })

  // A question deleted from its own screen may be off the list before the
  // address has let go of it, and is not called missing in between.
  const [leaving, setLeaving] = useState<string | null>(null)
  if (leaving !== null && leaving !== itemId) setLeaving(null)

  const edits = useStructureEdits({
    batchId,
    batchStatus: batch.status,
    groups,
    items,
    version: groupsRead.data?.version ?? null,
    onChanged: refresh,
    onDeleted: (gone) => {
      compositions.drop(itemKey(gone))
      if (itemId !== gone) return
      setLeaving(gone)
      // nothing is left to go back to
      leave('replace')
    },
  })

  /** a question saved from its desk: the paper has it from this moment on */
  const saved = async (now: ItemDto, sent: Draft, staying: boolean) => {
    if (options !== undefined) compositions.settle(composing, now, sent, { groups, options })
    // a read that left before the save would take it away again
    await queryClient.cancelQueries({ queryKey: listed.queryKey })
    queryClient.setQueryData(listed.queryKey, (was) => {
      if (was === undefined) return was
      const known = was.items.some((one) => one.id === now.id)
      return {
        ...was,
        items: known
          ? was.items.map((one) => (one.id === now.id ? now : one))
          : [...was.items, now],
      } as typeof was
    })
    if (handle !== null) setSavedAs((held) => new Map(held).set(handle, now.id))
    if (staying && here.current === pathname && asked.current === draftKey(handle ?? '')) {
      address({ question: now.id, group: '' }, { history: 'replace' })
    }
    void refresh()
  }

  // ---- what is asked over the page -----------------------------------------
  const [voiding, setVoiding] = useState<ItemDto | null>(null)
  // deleting leaves no record behind, so it is asked for out loud
  const [deleting, setDeleting] = useState<{ title: string; run: () => void } | null>(null)
  // the group whose panel is open over the structure, if any
  const [group, setGroup] = useState<GroupTarget | null>(null)
  // The questions about to be put to use together, as they stood when that
  // was asked for: publishing the first does not take it from under the hand.
  const [publishing, setPublishing] = useState<{
    readonly asked: string
    readonly sections: readonly UnpublishedSection[]
  } | null>(null)
  const shownGroup = useLingering(group)
  const shownVoid = useLingering(voiding)
  const shownMove = useLingering(edits.pendingMove)
  const shownDelete = useLingering(deleting)
  const shownPublishing = useLingering(publishing)
  const askToDelete = (row: { id: string; title: string }) =>
    setDeleting({ title: row.title, run: () => edits.remove(row.id) })

  // Each question whose route finds some of the roster nowhere, by how many
  // and on which route: a submission refused is said before an appeal is.
  const unreachable = new Map<string, Reach>()
  for (const one of alerts.data?.unreachable.routes ?? []) {
    const said = unreachable.get(one.itemId)
    if (said === undefined || (said.route === 'escalation' && one.route === 'normal')) {
      unreachable.set(one.itemId, { route: one.route, count: one.participants })
    }
  }

  // ---- which way the screen moved ------------------------------------------
  // Worked out from where it was a moment ago rather than recorded at each
  // press: back and forward are moves nobody in this file gets told about,
  // and they deserve the same direction as the keys that do the same thing.
  const open = question !== ''
  const was = useRef({ open, desk, at })
  const move: DrillMove = was.current.open === open ? 'none' : open ? 'in' : 'out'
  const step: DrillMove =
    was.current.desk === desk || !was.current.open
      ? 'none'
      : at < was.current.at
        ? 'previous'
        : 'next'
  useEffect(() => {
    const before = was.current
    was.current = { open, desk, at }
    // going back lands on the row that was opened
    if (!before.open || open) return
    const row = document.querySelector<HTMLElement>(
      `[data-row="${CSS.escape(rowKeyOf(before.desk, savedAs))}"]`,
    )
    row?.scrollIntoView({ block: 'center' })
    row
      ?.querySelector<HTMLElement>('[data-testid="structure-open"]')
      ?.focus({ preventScroll: true })
  }, [open, desk, at, savedAs])

  // ---- the question's own screen -------------------------------------------
  const form = useRef<DeskHandle>(null)
  const standing = useStandingOutline({ batchId, item, groups, options })
  const [said, setSaid] = useState<{ desk: string; outline: Outline } | null>(null)
  const [view, setView] = useState<{ desk: string; area: EditorArea } | null>(null)
  const onOutline = useCallback((outline: Outline) => setSaid({ desk, outline }), [desk])
  const onArea = useCallback((area: EditorArea) => setView({ desk, area }), [desk])
  const arriving = areaNamed(panel)
  const area = view?.desk === desk ? view.area : (arriving ?? 'basics')
  const room = usePaneRoom(open ? desk : null)

  const neighbor = (row: StructureRow | undefined) =>
    row === undefined || at < 0 ? null : () => go(row, area)
  const isUnused = (row: StructureRow) =>
    keyOf(row) !== composing && (row.kind === 'draft' || row.status === 'draft')
  const nextUnused = [...questions.slice(at + 1), ...questions.slice(0, Math.max(0, at))].find(
    isUnused,
  )
  // a round that is closed is read here and changed nowhere
  const closed = batch.status === 'archived'
  const add = closed
    ? undefined
    : () => compose(item?.scoreGroupId ?? compositions.unsaved.get(composing)?.groupId ?? intoGroup)

  const list = (lead: React.ReactNode, away: boolean, done?: () => void) => (
    <QuestionList
      rows={rows}
      unsaved={compositions.unsaved}
      open={composing}
      outline={said?.desk === desk ? said.outline : standing}
      at={area}
      lead={lead}
      away={away}
      onOpen={(row) => {
        done?.()
        go(row)
      }}
      onArea={(part) => {
        done?.()
        form.current?.goTo(part)
      }}
      onAdd={
        add === undefined
          ? undefined
          : () => {
              done?.()
              add()
            }
      }
    />
  )
  const walk = (withList: boolean) => {
    const place = at < 0 ? '' : m.items_place({ position: at + 1, total: questions.length })
    return (
      <NeighborKeys
        label={m.items_neighbors()}
        testId="question-neighbors"
        data={{ 'data-position': at < 0 ? '' : at + 1, 'data-total': questions.length }}
        previous={{ label: m.items_previousQuestion(), onPress: neighbor(questions[at - 1]) }}
        next={{ label: m.items_nextQuestion(), onPress: neighbor(questions[at + 1]) }}
        place={place}
        list={
          withList
            ? {
                heading: m.items_listName(),
                openLabel: place === '' ? m.items_listName() : m.items_listOpen({ place }),
                total: questions.length,
                testId: 'question-list-sheet',
                openTestId: 'question-list-open',
                children: (closeList) => list(undefined, false, closeList),
              }
            : undefined
        }
      />
    )
  }
  const leadKeys = (
    <span {...stylex.props(styles.barLead)}>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={m.items_back()}
        title={m.items_back()}
        onClick={close}
      >
        <ArrowLeftIcon aria-hidden />
      </Button>
      <span {...stylex.props(styles.barWalk)}>{walk(true)}</span>
    </span>
  )
  // in the bar where no list stands beside the desk to hold them
  const lead = room.asked ? leadKeys : <AtWidth below={1024}>{leadKeys}</AtWidth>

  const acts = questionActs(item?.status, batch.status)
  const questionScreen =
    options === undefined || blank === null ? null : (
      <AsideFrame
        ref={room.frame}
        testId="question-screen"
        asideTestId="question-column"
        label={m.items_listName()}
        away={room.asked}
        aside={list(
          <div {...stylex.props(styles.listTop)}>
            <Button
              variant="ghost"
              size="sm"
              className={stylex.props(styles.back).className}
              aria-label={m.items_back()}
              onClick={close}
            >
              <ArrowLeftIcon aria-hidden />
              {m.items_tab()}
            </Button>
            {walk(false)}
          </div>,
          room.asked,
        )}
      >
        <Drill
          move={step}
          drillKey={desk}
          className={stylex.props(styles.grow, styles.bounded).className}
        >
          {item === null && itemId !== null ? (
            leaving !== itemId && <QuestionMissing batchId={batchId} />
          ) : (
            <QuestionDesk
              key={desk}
              batchId={batchId}
              batchStatus={batch.status}
              materialRange={batch.materialRange}
              item={item}
              groups={groups}
              items={items}
              paperId={paperId}
              options={options}
              compositions={compositions}
              composing={composing}
              blank={blank}
              begun={begun === desk}
              arriving={arriving}
              pane={pane}
              room={room}
              lead={lead}
              handle={form}
              onOutline={onOutline}
              onArea={onArea}
              onPane={onPane}
              onReload={refresh}
              onSaved={(now, sent, staying) => void saved(now, sent, staying)}
              onNext={nextUnused === undefined ? undefined : () => go(nextUnused)}
              onDuplicate={acts.copy ? duplicate : undefined}
              onVoid={acts.void && item !== null ? () => setVoiding(item) : undefined}
              onDelete={
                item === null
                  ? (written) => {
                      const discard = () => {
                        compositions.drop(composing)
                        close()
                      }
                      if (written === null) discard()
                      else setDeleting({ title: written, run: discard })
                    }
                  : acts.delete
                    ? () => askToDelete(item)
                    : undefined
              }
            />
          )}
        </Drill>
      </AsideFrame>
    )

  /** the ways other plugins bring to make its questions, drawn as the place asks */
  const otherWays = (draw: QuestionMakingContext['draw']) => (
    <UiSlot
      token={questionMakingSlot}
      context={{ batch: { id: batchId, name: batch.name }, draw }}
      waitForFirstPaint
    />
  )
  const structureScreen =
    paper === undefined ? (
      <div {...stylex.props(styles.start)}>
        <StructureHead />
        {closed ? (
          <Card>
            <CardEmpty>{m.items_structureNothing()}</CardEmpty>
          </Card>
        ) : (
          <PaperStart
            batchId={batchId}
            version={groupsRead.data?.version ?? 0}
            otherWays={otherWays((way) => (
              <StartCard {...way} />
            ))}
            onCreated={() => void refresh()}
          />
        )}
      </div>
    ) : (
      <div {...stylex.props(styles.grow)}>
        <StructureTable
          batchId={batchId}
          batchStatus={batch.status}
          summary={
            <PaperShare
              paper={paper}
              roots={sections}
              onEdit={closed ? undefined : () => setGroup({ kind: 'edit', group: paper })}
            />
          }
          otherWays={otherWays(({ action, run }) => (
            <Button variant="outline" onClick={run}>
              {action}
            </Button>
          ))}
          rows={rows}
          unsaved={compositions.unsaved}
          unreachable={unreachable}
          selectedKey={null}
          onOpen={(row) => {
            if (row.kind !== 'group') {
              go(row)
              return
            }
            const found = groups.find((one) => one.id === row.id)
            if (found !== undefined) setGroup({ kind: 'edit', group: found })
          }}
          onAddGroup={(parentId) => setGroup({ kind: 'new', parentId: parentId ?? paper.id })}
          // from the head of the table no section is meant yet, so none is
          // assumed: where it counts is the first thing the form asks
          onAddItem={(groupId) => compose(groupId ?? (sections.length === 0 ? paper.id : ''))}
          onMove={edits.move}
          accepts={edits.accepts}
          onPublish={edits.publish}
          onPublishMany={() =>
            setPublishing({
              asked: freshHandle(),
              sections: unpublishedOf(rows, {
                paper: m.items_groupWhole(),
                unnamed: m.items_groupUnnamed(),
                unsaved: (id) => compositions.unsaved.has(itemKey(id)),
                reach: (id) => unreachable.get(id),
              }),
            })
          }
          onVoid={(id) => setVoiding(items.find((one) => one.id === id) ?? null)}
          onRestore={edits.restore}
          onDuplicate={(id) => {
            const found = items.find((one) => one.id === id)
            if (found === undefined || options === undefined) return
            duplicate(compositions.resume(itemKey(id))?.draft ?? draftOf(found, groups, options))
          }}
          onDelete={(id) => {
            const found = items.find((one) => one.id === id)
            if (found !== undefined) askToDelete(found)
          }}
        />
      </div>
    )

  // The paper, its questions and what a question may be set to are one
  // reading as far as the reader is concerned: a question cannot be opened
  // without the last, and it failing alone left the question a blank pane.
  const unread = groupsRead.error ?? itemsRead.error ?? optionsRead.error ?? null
  return (
    <AsyncSection
      pending={groupsRead.isPending || itemsRead.isPending || optionsRead.isPending}
      error={unread === null ? null : failures.of(unread, { missing: [BATCH_MISSING] })}
      framed
      retrying={groupsRead.isFetching || itemsRead.isFetching || optionsRead.isFetching}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => {
        if (groupsRead.isError) void groupsRead.refetch()
        if (itemsRead.isError) void itemsRead.refetch()
        if (optionsRead.isError) void optionsRead.refetch()
      }}
      skeleton={
        open ? (
          <QuestionSkeleton lead={lead} />
        ) : (
          <PageContainer size="broad" xstyle={styles.structure}>
            <StructureSkeleton />
          </PageContainer>
        )
      }
      xstyle={unread === null ? [styles.grow, open && styles.bounded] : styles.failure}
    >
      <Drill
        move={move}
        drillKey={open ? 'question' : 'structure'}
        className={stylex.props(styles.grow, open && styles.bounded).className}
      >
        {open ? (
          questionScreen
        ) : (
          <div {...stylex.props(styles.grow)}>
            <PageContainer size="broad" xstyle={styles.structure}>
              {structureScreen}
            </PageContainer>
            {!closed && (
              <ReviewGapNotice
                batchId={batchId}
                groups={alerts.data?.groups ?? []}
                blocked={alerts.data?.blocked}
                canAppoint={batch.capabilities.manage}
                cannotSubmit={alerts.data?.unreachable.cannotSubmit ?? 0}
                cannotAppeal={alerts.data?.unreachable.cannotAppeal ?? 0}
              />
            )}
            {compositions.unsaved.size > 0 && <KeepUnsaved />}
          </div>
        )}
      </Drill>

      {/* kept mounted while they shut, or they would vanish rather than close */}
      {shownGroup !== null && (
        <GroupEditor
          key={shownGroup.kind === 'edit' ? shownGroup.group.id : `new:${shownGroup.parentId}`}
          open={group !== null}
          batchId={batchId}
          batchStatus={batch.status}
          groups={groups}
          version={groupsRead.data?.version ?? 0}
          editing={shownGroup.kind === 'edit' ? shownGroup.group : null}
          parentId={shownGroup.kind === 'new' ? shownGroup.parentId : null}
          onClose={() => setGroup(null)}
          onDone={() => {
            setGroup(null)
            void refresh()
          }}
        />
      )}
      {shownPublishing !== null && (
        <PublishDialog
          key={shownPublishing.asked}
          open={publishing !== null}
          sections={shownPublishing.sections}
          seenAtOnce={standingOf(batch.status, batch.currentPhaseId) === 'active'}
          onOpenQuestion={(id) => {
            setPublishing(null)
            const row = rows.find((one) => one.kind === 'item' && one.id === id)
            if (row !== undefined) go(row)
          }}
          onChanged={refresh}
          onClose={() => setPublishing(null)}
        />
      )}
      {shownMove !== null && (
        <ReasonDialog
          open={edits.pendingMove !== null}
          title={m.items_moveReasonTitle()}
          description={m.items_reasonHint()}
          busy={edits.moving}
          onConfirm={edits.onMoveReason}
          onClose={edits.onMoveStopped}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        tone="destructive"
        title={m.items_deleteConfirm({
          title: shownDelete === null ? '' : shownDelete.title.trim() || m.items_untitled(),
        })}
        description={m.items_deleteConfirmHint()}
        confirmLabel={m.items_delete()}
        cancelLabel={commonMessages.action_cancel()}
        pending={edits.removing}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          deleting?.run()
          setDeleting(null)
        }}
      />
      {shownVoid !== null && (
        <VoidQuestionDialog
          open={voiding !== null}
          item={shownVoid}
          onClose={() => setVoiding(null)}
          onDone={() => {
            setVoiding(null)
            void refresh()
          }}
        />
      )}
    </AsyncSection>
  )
}

/** the row of a question that was open, by the desk it was on */
const rowKeyOf = (desk: string, savedAs: ReadonlyMap<string, string>): string => {
  if (!desk.startsWith(DRAFT)) return `i:${desk.slice('item:'.length)}`
  const handle = desk.slice(DRAFT.length)
  const itemId = savedAs.get(handle)
  return itemId === undefined ? `d:${handle}` : `i:${itemId}`
}

/** an address that names a question the round does not have */
function QuestionMissing({ batchId }: { batchId: string }) {
  return (
    <div {...stylex.props(styles.missing)} data-testid="question-missing">
      <LoadFailure
        size="section"
        headingLevel={2}
        failure={{
          kind: 'missing',
          title: m.items_missingTitle(),
          description: m.items_missingHint(),
          retryable: false,
        }}
        back={{ page: 'assessment/batch-items', params: { batchId }, label: m.items_back() }}
      />
    </div>
  )
}

/** changes waiting in questions nobody is looking at: leaving the page still asks about them */
function KeepUnsaved() {
  useLeaveGuard({ when: true, blocks: (from, to) => from.pathname !== to.pathname })
  return null
}
