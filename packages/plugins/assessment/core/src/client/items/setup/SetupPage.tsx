import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useLocation } from 'react-router'
import { LoadFailure, UiSlot } from '@qualy/web-runtime'
import { AtWidth } from '@qualy/ui/at-width'
import { ConfirmDialog } from '@qualy/ui/admin'
import { FolioSheet } from '@qualy/ui/folio'
import { useLingering } from '@qualy/ui/use-lingering'
import * as commonMessages from '@qualy/web-i18n/messages'
import { isProposed } from '@qualy/ui-contract'
import {
  type ProposedQuestion,
  questionBasisSlot,
  type QuestionReviewContext,
  questionReviewSlot,
} from '../../../surfaces.ts'
import type { ItemDto } from '../../entry/model.ts'
import type { Sent } from '../compositions.ts'
import type { Naming } from '../editor/compare.ts'
import { draftOf } from '../editor/draft/reading.ts'
import type { Draft } from '../editor/draft/shape.ts'
import { useProposal } from '../editor/use-proposal.ts'
import { useQuestion } from '../editor/use-question.ts'
import type { ItemOptions } from '../options.ts'
import type { Ask } from '../paper/asks.ts'
import type { PaperEdits } from '../paper/use-edits.ts'
import type { PaperWork } from '../paper/use-paper.ts'
import type { SetupPanel } from '../place.ts'
import type { PreviewDesk } from '../preview/use-preview.ts'
import { addressOf, DRAFT, draftKey, itemKey, itemsOf } from '../question-keys.ts'
import { composedFrom } from '../question/proposed.ts'
import { useStaffing } from '../question/use-staffing.ts'
import { groupChoicesOf, placementOf } from '../structure.ts'
import type { PaperGo } from '../use-place.ts'
import { owedBy } from './owed.ts'
import { leafOf } from './parts.ts'
import { SavingWindow } from './SavingWindow.tsx'
import type { Setup } from './setup.ts'
import { SetupFrame } from './SetupFrame.tsx'
import { SetupHand } from './SetupHand.tsx'
import { useSaving } from './use-saving.ts'
import type { VersionRecord } from './versions/use-versions.ts'
import * as m from '#messages'

const NOTHING_KEPT = {}

// One question of the round on the pages it is set up on.
//
// What is changed on any of them is one change of the question until it is
// saved, and stays with the question for as long as the page is open: going
// back to the list, or on to another question, asks nothing and loses nothing.

export function SetupPage({
  work,
  go,
  ask,
  edits,
  preview,
  readOver,
  bring,
  proposed,
  question,
  panel,
  into,
}: {
  work: PaperWork
  go: PaperGo
  ask: Ask
  edits: PaperEdits
  preview: PreviewDesk
  /** the changes somebody proposed that were put up here, by what each would have the question be */
  readOver: WeakSet<object>
  bring: QuestionReviewContext['bring']
  /** the one that is open, for as long as somebody proposes it */
  proposed: ProposedQuestion | null
  /** its id, or the name it is composed under */
  question: string
  panel: SetupPanel
  /** the group a question that was never saved is made in */
  into: string
}) {
  const { batchId, groups, items, options, compositions, refresh, tree } = work
  const queryClient = useQueryClient()
  /**
   * The questions first saved while the page has been open, by the name each
   * was composed under. Saving gives a question an id and the address moves to
   * it, and what is on screen has to stay the same thing.
   */
  const [savedAs, setSavedAs] = useState<ReadonlyMap<string, string>>(() => new Map())
  const handle = question.startsWith(DRAFT)
    ? question.slice(DRAFT.length)
    : ([...savedAs].find(([, id]) => id === question)?.[0] ?? null)
  const itemId = handle === null ? question : (savedAs.get(handle) ?? null)
  const item = itemId === null ? null : (items.find((one) => one.id === itemId) ?? null)
  /** what it is drawn as, which its first save does not change */
  const desk = handle === null ? itemKey(question) : draftKey(handle)
  /** the name its changes are kept under, which its first save does */
  const composing = itemId === null ? draftKey(handle ?? '') : itemKey(itemId)

  // a round with nothing but its outermost group has one place to count in
  const root = tree.root?.id ?? ''
  const intoGroup = groups.some(({ id }) => id === into)
    ? into
    : tree.kidsOf(root).length === 0
      ? root
      : ''
  const blank = useMemo(
    (): Draft | null =>
      options === undefined ? null : { ...draftOf(null, groups, options), scoreGroupId: intoGroup },
    [groups, options, intoGroup],
  )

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
  const asked = useRef({ question, panel })
  useEffect(() => {
    asked.current = { question, panel }
  })
  /** it is saved: the paper has it from this moment on */
  const saved = async (now: ItemDto, sent: Sent, staying: boolean) => {
    if (options !== undefined) compositions.settle(composing, now, sent, { groups, options })
    // a read that left before the save would take it away again
    await queryClient.cancelQueries({ queryKey: work.listedKey })
    work.put(now)
    if (handle !== null) setSavedAs((was) => new Map(was).set(handle, now.id))
    const at = asked.current
    // whoever proposed it says what comes next
    const led = isProposed(addressOf(at.question))
    if (!led && staying && here.current === pathname && at.question === draftKey(handle ?? '')) {
      go.toSetup(now.id, at.panel, { history: 'replace' })
    }
    void refresh()
  }

  // a proposal is only there for as long as this page is: one that is asked
  // for by its address alone has nothing in it to set up
  const there = proposed !== null || compositions.resume(composing) !== undefined || item !== null
  const lost = isProposed(addressOf(question)) && !there
  useEffect(() => {
    if (lost) go.toAll('all', 'replace')
  }, [lost, go])

  if (options === undefined || blank === null || lost) return null
  if (item === null && itemId !== null) return <Missing batchId={batchId} />
  return (
    <Opened
      key={desk}
      {...{ work, ask, edits, preview, readOver, bring, proposed, options, blank, composing }}
      {...{ item, panel }}
      leaving={handle !== null && isProposed(handle) && item !== null}
      to={(next) => go.toSetup(question, next, itemId === null ? { into } : {})}
      onSaved={(now, sent, staying) => void saved(now, sent, staying)}
    />
  )
}

function Opened({
  work,
  ask,
  edits,
  preview,
  readOver,
  bring,
  proposed,
  options,
  blank,
  composing,
  item,
  leaving,
  panel,
  to,
  onSaved,
}: {
  work: PaperWork
  ask: Ask
  edits: PaperEdits
  preview: PreviewDesk
  readOver: WeakSet<object>
  bring: QuestionReviewContext['bring']
  proposed: ProposedQuestion | null
  options: ItemOptions
  /** what a question that was never saved opens as */
  blank: Draft
  composing: string
  /** as the round's list last had it; null while it was never saved */
  item: ItemDto | null
  /** it was taken in, and its page goes on to something else */
  leaving: boolean
  panel: SetupPanel
  to: (panel: SetupPanel) => void
  onSaved: (saved: ItemDto, sent: Sent, staying: boolean) => void
}) {
  const { batchId, groups, items, compositions, tree, refresh } = work
  // as it was left, or as somebody proposes it
  const [held] = useState(
    () =>
      compositions.resume(composing) ??
      (proposed === null ? undefined : composedFrom(batchId, proposed, blank, groups, options)),
  )
  // nobody has written anything into it yet, and what it is called comes first
  const [begun] = useState(() => item === null && held === undefined)
  const question = useQuestion({ batchId, item, groups, options, held, blank })
  const { draft, problems, written, work: composition, status } = question
  const readOnly = work.closed || status === 'voided'
  const saving = useSaving({
    question,
    others: compositions.unsaved.size - (compositions.unsaved.has(composing) ? 1 : 0),
    holds: itemsOf(compositions.unsaved.keys()),
    onReload: refresh,
    onSaved,
  })

  // What is typed stays with its question for as long as the page is open.
  // One that was never saved is seen in the list once something has been
  // written into it, and a proposal nobody wrote into goes when the question
  // is left: it still waits wherever it came from.
  const { hold, drop } = compositions
  const keptUnder = useRef(composing)
  useEffect(() => {
    // its first save gives a question another name to keep its changes under
    if (keptUnder.current !== composing) drop(keptUnder.current)
    keptUnder.current = composing
    if (written) hold(composing, composition)
    else drop(composing)
  }, [written, composition, composing, hold, drop])

  // ---- a change somebody proposes to it ------------------------------------
  const proposal = useProposal({
    question,
    readOnly,
    readAgain: async () => {
      const fresh = await saving.readAgain()
      void refresh()
      return fresh
    },
    // what it would change is read first
    onTaken: () => to('versions'),
  })
  const replaces = useLingering(proposal.waiting)

  const root = tree.root?.id ?? null
  const placement = useMemo(
    () => placementOf(groups, items, draft.scoreGroupId, root),
    [groups, items, draft.scoreGroupId, root],
  )
  const { locale, contract, calculators, chosenCalculator } = question
  const naming = useMemo((): Naming => {
    const places = groupChoicesOf(groups, root, {
      unnamed: m.items_groupUnnamed(),
      paper: m.items_groupWhole(),
    })
    return {
      locale,
      contract,
      group: (id) => places.find((one) => one.id === id)?.label ?? '',
      method: (ref) =>
        calculators.find((one) => one.ref === ref)?.label ?? m.items_calculatorFixed(),
      options,
    }
  }, [groups, root, locale, contract, calculators, options])
  const staffing = useStaffing(work, question.item, draft)
  const owed = useMemo(
    () =>
      owedBy(problems, calculators.find((one) => one.ref === chosenCalculator.ref)?.label ?? ''),
    [problems, calculators, chosenCalculator.ref],
  )

  // the key everybody saves with
  const { send } = saving
  const mayGo = !readOnly && !saving.busy && (question.dirty || question.item === null)
  const onKey = useRef<() => void>(() => {})
  onKey.current = () => mayGo && send()
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 's' || !(event.metaKey || event.ctrlKey)) return
      if (event.shiftKey || event.altKey) return
      event.preventDefault()
      onKey.current()
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [])

  // An earlier version is put back at once as far as it is this page's to
  // read; what others kept of it is handed over by whoever keeps it.
  const [restoring, setRestoring] = useState<VersionRecord | null>(null)
  // so it is with what others would keep of one that is only proposed
  const makes = question.proposed?.makes
  const [filled, setFilled] = useState(false)
  const fills = !filled && makes !== undefined && Object.keys(makes.kept).length > 0

  const setup: Setup = {
    work,
    options,
    question,
    composing,
    saving,
    edits,
    ask,
    staffing,
    placement,
    naming,
    owed,
    readOnly,
    begun,
    leaving,
    to,
    putBack: (version) => {
      question.putBack(version)
      setRestoring(version)
    },
    preview,
  }
  const asking = useLingering(saving.asking)
  const { propose } = proposal
  const itemId = question.item?.id ?? null
  const reviewed = useMemo(
    (): QuestionReviewContext => ({
      batchId,
      itemId,
      propose: (by) => {
        readOver.add(by.question.config)
        return propose(by)
      },
      bring,
    }),
    [batchId, itemId, propose, readOver, bring],
  )
  return (
    <>
      <AtWidth from={768}>
        <SetupFrame setup={setup} leaf={leafOf(panel)} />
      </AtWidth>
      <AtWidth below={768}>
        <SetupHand setup={setup} panel={panel} />
      </AtWidth>
      <UiSlot token={questionReviewSlot} context={reviewed} />
      {fills && (
        <UiSlot
          token={questionBasisSlot}
          context={{
            batchId,
            item: null,
            parts: question.parts,
            shown: {
              kind: 'restored',
              kept: makes.kept,
              onPart: question.onProposedPart,
              onEnd: () => setFilled(true),
            },
          }}
        />
      )}
      {restoring !== null && (
        <UiSlot
          key={restoring.id}
          token={questionBasisSlot}
          context={{
            batchId,
            item: item === null ? null : { id: item.id, title: item.title },
            parts: question.parts,
            shown: {
              kind: 'restored',
              kept: restoring.parts ?? NOTHING_KEPT,
              onPart: question.onPart,
              onEnd: () => setRestoring(null),
            },
          }}
        />
      )}
      {asking !== null && (
        <SavingWindow setup={setup} asking={asking} open={saving.asking !== null} />
      )}
      {replaces !== null && (
        <ConfirmDialog
          open={proposal.waiting !== null}
          title={m.items_proposalReplaceTitle()}
          description={m.items_proposalReplaceHint({ title: replaces.title })}
          confirmLabel={m.items_proposalReplace()}
          cancelLabel={commonMessages.action_cancel()}
          onConfirm={proposal.onReplace}
          onCancel={proposal.onKeep}
        />
      )}
    </>
  )
}

/** an address that names a question the round does not have */
function Missing({ batchId }: { batchId: string }) {
  return (
    <FolioSheet label={m.items_tab()} alone>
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
    </FolioSheet>
  )
}
