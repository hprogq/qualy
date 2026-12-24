import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { UiSlot, useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import {
  useAssistant,
  useAssistantLocation,
  usePageHref,
  usePageNavigate,
  usePageQueryState,
  usePageTitle,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { ConfirmDialog } from '@qualy/ui/admin'
import { downloadText, fileNameOf } from '@qualy/ui/download'
import { toast } from '@qualy/ui/toast'
import { useIsMobile } from '@qualy/ui/use-mobile'
import type { FormulaDetail } from '../../api.ts'
import { formulaReviewSlot } from '../../surfaces.ts'
import { formulaApi } from '../api.ts'
import { holdEditorLease } from '../code/editor-lease.ts'
import { contentMark, isBlank, newKey } from '../draft/content.ts'
import { forgetFormulaLocally } from '../draft/local-store.ts'
import { starterContent } from '../draft/starter.ts'
import { useDraft } from '../draft/use-draft.ts'
import { useSaving, type RestoreFrom, type TakenProposal } from '../draft/use-saving.ts'
import { ReleaseView } from '../history/ReleaseView.tsx'
import type { FrozenPlace } from '../history/FrozenView.tsx'
import type { ReleaseInfo } from '../history/ReleaseInfoPopover.tsx'
import { RevisionView } from '../history/RevisionView.tsx'
import { VersionInfoDialog } from '../history/VersionInfoDialog.tsx'
import { VersionSharingDialog } from '../history/VersionSharingDialog.tsx'
import { VersionsDrawer, type HistoryList } from '../history/VersionsDrawer.tsx'
import { useCompilation } from '../language/use-compilation.ts'
import { languageClient, useFormulaLanguage } from '../language/use-language.ts'
import { useOutcomes, withReport } from '../language/use-outcomes.ts'
import { useProposal } from '../review/use-candidate-review.ts'
import { ReviewView } from '../review/ReviewView.tsx'
import { refusalWords } from '../words/refusal-words.ts'
import { DraftBar, PublishKey, SaveKey, VersionsKey, type Deciding } from './DraftBar.tsx'
import { DraftNotices } from './DraftNotices.tsx'
import { publishChecks, standingOf } from './draft-standing.ts'
import { DraftView, type PanelTab } from './DraftView.tsx'
import { EmptySource } from './EmptySource.tsx'
import { FormulaDetailsDialog } from './FormulaDetailsDialog.tsx'
import { PublishDialog } from './PublishDialog.tsx'
import { useWorkbenchKeys } from './use-workbench-keys.ts'
import { parseView, viewValue, type WorkbenchView } from './workbench-view.ts'
import * as m from '#messages'

// One formula, laid out like the tool it is.
//
// A formula has one draft that is edited, a revision left behind by every save
// that changed it, and publications frozen under the names their author gave
// them. This holds the draft and whatever is asked about it; which state is on
// screen - the draft, a proposal in its place, or a piece of its history - is
// a view over that, so the draft's unsaved edits outlive a look at any other.

/** a question a replacing action asks first, and what answering yes does */
interface Question {
  readonly title: string
  readonly description: string
  readonly confirmLabel: string
  readonly act: () => void
}

export function FormulaWorkbench({
  formula,
  versionCount,
  copiedFrom,
  vanished,
  gone,
  navigation,
  onNavigation,
}: {
  readonly formula: FormulaDetail
  readonly versionCount: number
  /** where it was started from, when it was started from somebody else's */
  readonly copiedFrom: { readonly functionName: string; readonly releaseName: string } | null
  /** it is no longer there, or no longer this reader's */
  readonly vanished: boolean
  /** what stands in the workbench's place then, once nothing unsaved is left here */
  readonly gone: ReactNode
  readonly navigation: boolean
  readonly onNavigation: (shown: boolean) => void
}) {
  const api = useApi(formulaApi)
  const query = useApiQuery(formulaApi)
  const queryClient = useQueryClient()
  const goto = usePageNavigate()
  const templates = usePageHref('assessment-formula/templates')
  const { available: assistant } = useAssistant()
  const titleRef = usePageTitle(formula.name)
  const narrow = useIsMobile()
  const { id: functionId, latestVersionNo } = formula
  const archived = formula.status === 'archived'
  const refresh = () => queryClient.invalidateQueries({ queryKey: query.assessmentFormula.key() })

  // ---- the draft, and what is made of it ------------------------------------
  const draft = useDraft(formula, (revision) => toast.success(m.editor_followed({ revision })))
  const { source, parameters, examples } = draft.content
  const { dirty } = draft
  const blank = isBlank(source)
  useAssistantLocation(formula.name, String(formula.draftRevision), dirty)
  const language = useFormulaLanguage(formula.draft.language)
  const client = languageClient(language)
  const code = useMemo(
    () => ({ id: formula.draft.language, client }),
    [formula.draft.language, client],
  )
  const compilation = useCompilation(language, source, parameters)
  const worked = useOutcomes(compilation, parameters, examples)
  // the editors' texts and undo histories live as long as this page does, not
  // as long as whatever currently draws them
  const [lease] = useState(() => `formula-page-${newKey()}`)
  useEffect(() => holdEditorLease(lease), [lease])

  // ---- which state of it is on screen -----------------------------------------
  // kept in the address so a reload or back lands on it again
  const [viewParam, setViewParam] = usePageQueryState('view', '', { history: 'push' })
  const view = parseView(viewParam)
  // Only a press inside the page moves anything: arriving on a link straight
  // to a version is simply where the reader is, with nothing to slide in.
  const [motion, setMotion] = useState<'forward' | 'back' | null>(null)
  const show = (next: WorkbenchView) => {
    setMotion(next.kind === 'draft' ? 'back' : 'forward')
    setViewParam(viewValue(next))
  }
  const [tab, setTab] = useState<PanelTab>(examples.length > 0 ? 'examples' : 'parameters')
  const [phoneTab, setPhoneTab] = useState('source')
  const [historyList, setHistoryList] = useState<HistoryList>('releases')
  const { proposal, propose, putDown } = useProposal()

  // ---- what waits behind a dialog or a drawer -----------------------------------
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  // whose audience, and whose name and notes, are open for changing; kept
  // while the dialog closes, so its words stay put as it slides away
  const [sharing, setSharing] = useState<{ open: boolean; of: ReleaseInfo } | null>(null)
  const [info, setInfo] = useState<{ open: boolean; of: ReleaseInfo } | null>(null)
  const [question, setQuestion] = useState<(Question & { readonly open: boolean }) | null>(null)
  const ask = (next: Question) => setQuestion({ ...next, open: true })
  /** asks first, where there is something unsaved to lose */
  const unlessDirty = (next: Question) => (dirty ? ask(next) : next.act())

  // ---- writing it back --------------------------------------------------------------
  const saving = useSaving({
    functionId,
    draft,
    refresh,
    onRefused: (at) => {
      setTab(at)
      setPhoneTab(at)
    },
    onRestored: () => {
      show({ kind: 'draft' })
      setPhoneTab('source')
    },
  })
  const { save, publish, restore, busy } = saving
  const tried = useMemo(
    () => withReport(worked, examples, saving.refusedReport),
    [worked, examples, saving.refusedReport],
  )
  const saveDraft = () => {
    if (view.kind !== 'draft' || archived || vanished || busy || !dirty) return
    // a proposal is up in the editor's place: what a save would keep is not
    // what is on screen
    if (proposal !== null) return void toast.info(m.review_saveHeld())
    // the draft moved under these edits: saving waits for the choice the
    // notice offers, rather than writing over it unasked
    if (draft.moved) return saving.setFailure(m.editor_remoteMovedSaveHeld())
    save.mutate(null)
  }
  const take = (taken: Omit<TakenProposal, 'onSaved'>) => {
    if (proposal === null || busy) return
    save.mutate({
      ...taken,
      onSaved: () => {
        putDown()
        proposal.onEnd('applied')
      },
    })
  }
  // it goes in onto what it was made from, and onto nothing else
  const stale =
    proposal !== null &&
    (formula.draftRevision !== proposal.baseRevision || archived || draft.moved || dirty)
  useWorkbenchKeys({
    onSave: saveDraft,
    // back from a piece of history to the draft
    onBack: view.kind === 'draft' ? null : () => show({ kind: 'draft' }),
    leavingLoses: dirty || proposal !== null,
  })

  const restoreFrom = (from: RestoreFrom, name: string) =>
    unlessDirty({
      title: m.editor_replaceDraftTitle(),
      description: m.editor_replaceDraftDescription({ name }),
      confirmLabel: m.editor_replaceDraftConfirm(),
      act: () => restore.mutate(from),
    })
  const restoreRelease = ({ versionNo, name }: { versionNo: number; name: string }) =>
    restoreFrom({ kind: 'published-version', versionNo }, name)
  const restoreRevision = (revisionNo: number) =>
    restoreFrom(
      { kind: 'draft-revision', revisionNo },
      m.history_revisionNumber({ number: revisionNo }),
    )

  const setStatus = useApiMutation({
    mutationFn: (status: 'active' | 'archived') =>
      api.assessmentFormula.setFormulaFunctionStatus({
        params: { functionId },
        payload: { status },
      }),
    onSuccess: (_answer, status) =>
      toast.success((status === 'archived' ? m.editor_archived : m.editor_unarchived)()),
    onError: (error) => saving.setFailure(refusalWords(error)),
    onSettled: () => refresh(),
  })
  // A formula nobody has published is its author's own draft and nothing else,
  // so it can be taken away. Once a version exists it is what questions are
  // scored by, and archiving is what stops it being used from here on.
  const remove = useApiMutation({
    mutationFn: () =>
      api.assessmentFormula.deleteFormulaFunction({
        params: { functionId },
        // the revision this page is looking at: deleting takes the draft and
        // its whole history, and must not take a save this page never saw
        query: { expectedDraftRevision: String(draft.base.revision) },
      }),
    onSuccess: async () => {
      toast.success(m.editor_deleted())
      // What this browser kept for it goes too, being work nothing can reach
      // any more: after the server agreed and never before, or a deletion that
      // failed would have taken it away.
      await forgetFormulaLocally(functionId)
      goto('assessment-formula/list')
      // Only the list changed for this visit: reading the formula again would
      // show "not found" over the workbench on its way out.
      void queryClient.invalidateQueries({
        queryKey: query.assessmentFormula.listFormulaFunctions.key(),
      })
    },
    onError: (error) => saving.setFailure(refusalWords(error)),
  })

  // ---- against the latest publication --------------------------------------------------
  const latest = useQuery({
    ...query.assessmentFormula.getFormulaVersion.queryOptions({
      params: { functionId, versionNo: String(latestVersionNo ?? 0) },
    }),
    enabled: latestVersionNo !== null,
  })
  const published = latestVersionNo === null ? undefined : latest.data?.version
  const relation =
    published === undefined
      ? 'none'
      : contentMark(published) === contentMark(formula.draft)
        ? 'same'
        : 'ahead'

  // a formula that is gone leaves only what nobody saved to look at
  if (vanished && !dirty) return gone

  const putStarter =
    client === null
      ? null
      : () => {
          const act = () => {
            draft.put(starterContent(client, draft.content))
            setPhoneTab('source')
          }
          if (blank) return act()
          ask({
            title: m.editor_loadExampleTitle(),
            description: m.editor_loadExampleDescription(),
            confirmLabel: m.editor_loadExampleConfirm(),
            act,
          })
        }
  const download = () => {
    const filename = fileNameOf([formula.name], `.${client?.extension ?? 'txt'}`)
    downloadText({ filename, text: source, type: 'text/plain;charset=utf-8' })
    toast.success(m.editor_downloaded({ file: filename }))
  }

  // ---- what belongs to the page, whichever state of the formula it shows ---------------------
  const inView = (screen: ReactNode) => (
    <>
      {screen}
      <VersionsDrawer
        open={versionsOpen}
        onOpenChange={setVersionsOpen}
        narrow={narrow}
        functionId={functionId}
        versionCount={versionCount}
        latestVersionNo={latestVersionNo}
        draftRevision={formula.draftRevision}
        view={view}
        onView={show}
        list={historyList}
        onList={setHistoryList}
        archived={archived}
        restoring={restore.isPending}
        onRestoreRelease={restoreRelease}
        onRestoreRevision={restoreRevision}
        onShare={(of) => setSharing({ open: true, of })}
        onEditInfo={(of) => setInfo({ open: true, of })}
      />
      {sharing === null ? null : (
        <VersionSharingDialog
          open={sharing.open}
          functionId={functionId}
          version={{ versionNo: sharing.of.versionNo, name: sharing.of.releaseName }}
          onClose={() => setSharing({ ...sharing, open: false })}
          onSaved={() => void refresh()}
        />
      )}
      {info === null ? null : (
        <VersionInfoDialog
          open={info.open}
          functionId={functionId}
          version={info.of}
          onClose={() => setInfo({ ...info, open: false })}
          onSaved={() => void refresh()}
        />
      )}
      <ConfirmDialog
        open={question?.open === true}
        title={question?.title ?? ''}
        description={question?.description ?? ''}
        confirmLabel={question?.confirmLabel ?? ''}
        cancelLabel={m.common_cancel()}
        onConfirm={() => {
          setQuestion((now) => (now === null ? null : { ...now, open: false }))
          question?.act()
        }}
        onCancel={() => setQuestion((now) => (now === null ? null : { ...now, open: false }))}
      />
      {/* Asked wherever the reader is, and in one place of the page: a look at
          a version costs a proposal nothing, and one that was put down is not
          put up again by the view that comes back. */}
      <UiSlot token={formulaReviewSlot} context={{ functionId, propose }} />
    </>
  )

  if (view.kind !== 'draft') {
    const place: FrozenPlace = {
      functionId,
      functionName: formula.name,
      language,
      archived,
      narrow,
      titleRef,
      lease,
      versionsKey: (
        <VersionsKey narrow={narrow} count={versionCount} onOpen={() => setVersionsOpen(true)} />
      ),
      ...(motion === 'forward' ? { motion } : {}),
      onBack: () => show({ kind: 'draft' }),
      restoring: restore.isPending,
    }
    return inView(
      view.kind === 'release' ? (
        <ReleaseView
          key={viewValue(view)}
          place={place}
          versionNo={view.versionNo}
          latestVersionNo={latestVersionNo}
          onRestore={restoreRelease}
          onEditInfo={(of) => setInfo({ open: true, of })}
        />
      ) : (
        <RevisionView
          key={viewValue(view)}
          place={place}
          revisionNo={view.revisionNo}
          draftRevision={formula.draftRevision}
          onRestore={restoreRevision}
        />
      ),
    )
  }

  const deciding: Deciding = { archived, blank, dirty, busy, held: proposal !== null, vanished }
  const standing = standingOf(draft.content, compilation, tried)
  const bar = (
    <DraftBar
      formula={formula}
      copiedFrom={copiedFrom}
      versionCount={versionCount}
      narrow={narrow}
      navigation={navigation}
      onNavigation={onNavigation}
      titleRef={titleRef}
      assistant={assistant}
      deciding={deciding}
      saveState={
        publish.isPending ? 'publishing' : save.isPending ? 'saving' : dirty ? 'dirty' : 'clean'
      }
      relation={relation}
      proposal={proposal?.title ?? null}
      onSave={saveDraft}
      onPublish={saving.openPublish}
      onVersions={() => setVersionsOpen(true)}
      onRelease={(versionNo) => show({ kind: 'release', versionNo })}
      onDetails={() => setDetailsOpen(true)}
      onStarter={() => putStarter?.()}
      onDownload={download}
      onDelete={() =>
        ask({
          title: m.editor_deleteTitle(),
          description: m.editor_deleteDescription(),
          confirmLabel: m.editor_deleteConfirm(),
          act: () => remove.mutate(),
        })
      }
      onArchive={() =>
        ask({
          title: m.editor_archiveTitle(),
          description: m.editor_archiveDescription(),
          confirmLabel: m.editor_archiveConfirm(),
          act: () => setStatus.mutate('archived'),
        })
      }
      onUnarchive={() => setStatus.mutate('active')}
    />
  )
  const notices = (
    <DraftNotices
      failure={saving.failure}
      vanished={vanished}
      moved={draft.moved}
      onDownload={download}
      onLeave={() => goto('assessment-formula/list')}
      onKeepMine={draft.keepMine}
      onDiscard={draft.discard}
    />
  )

  if (proposal !== null) {
    return inView(
      <ReviewView
        key={proposal.ref + String(proposal.baseRevision)}
        proposal={proposal}
        language={language}
        languageId={code.id}
        published={published?.source}
        status={formula.status}
        narrow={narrow}
        stale={stale}
        saving={save.isPending}
        bar={bar}
        notices={notices}
        phoneTab={phoneTab}
        onPhoneTab={setPhoneTab}
        onApply={take}
        onDiscard={() => {
          if (save.isPending) return
          putDown()
          proposal.onEnd(stale ? 'stale' : 'declined')
        }}
      />,
    )
  }

  // Nothing written yet, and nothing written before: the source area is the
  // choice of how to begin rather than an empty editor with a card over it.
  const beginning =
    !blank || draft.begun || archived ? null : (
      <EmptySource
        onStarter={putStarter}
        onBlank={draft.begin}
        onTemplates={
          templates === undefined
            ? null
            : () =>
                unlessDirty({
                  title: m.editor_leaveForTemplatesTitle(),
                  description: m.editor_leaveForTemplatesDescription(),
                  confirmLabel: m.editor_leaveForTemplatesConfirm(),
                  act: () => goto('assessment-formula/templates'),
                })
        }
      />
    )
  return inView(
    <DraftView
      functionId={functionId}
      status={formula.status}
      draft={draft}
      language={code}
      compilation={compilation}
      tried={tried}
      standing={standing}
      lease={lease}
      narrow={narrow}
      {...(motion === 'back' ? { motion } : {})}
      tab={tab}
      onTab={setTab}
      phoneTab={phoneTab}
      onPhoneTab={setPhoneTab}
      bar={bar}
      notices={notices}
      beginning={beginning}
      foot={
        <>
          <SaveKey {...deciding} wide onSave={saveDraft} />
          <PublishKey {...deciding} wide onPublish={saving.openPublish} />
        </>
      }
      onTakeKept={() =>
        unlessDirty({
          title: m.editor_localDraftReplaceTitle(),
          description: m.editor_localDraftReplaceBody(),
          confirmLabel: m.editor_localDraftReplaceConfirm(),
          act: draft.takeKept,
        })
      }
    >
      <PublishDialog
        open={saving.publishOpen}
        dirty={dirty}
        checks={publishChecks(standing, dirty)}
        pending={publish.isPending}
        nameProblem={saving.nameProblem}
        onClose={saving.closePublish}
        onPublish={(release) => publish.mutate(release)}
      />
      <FormulaDetailsDialog
        open={detailsOpen}
        functionId={functionId}
        draftRevision={draft.base.revision}
        detailsRevision={formula.detailsRevision}
        name={formula.name}
        description={formula.description}
        onClose={() => setDetailsOpen(false)}
        onSaved={() => void refresh()}
      />
    </DraftView>,
  )
}
