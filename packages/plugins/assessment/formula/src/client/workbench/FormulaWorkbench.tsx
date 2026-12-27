import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ConfirmDialog } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { downloadText, fileNameOf } from '@qualy/ui/download'
import { toast } from '@qualy/ui/toast'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { inputOrder } from '@qualy/value-schema'
import { useLocale } from '@qualy/web-i18n'
import {
  UiSlot,
  openAssistant,
  useApi,
  useApiMutation,
  useApiQuery,
  useAssistantLocation,
  usePageHref,
  usePageNavigate,
  usePageQueryState,
  usePageTitle,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import type { FormulaDetail } from '../../api.ts'
import { formulaReviewSlot, type FormulaProposal, type FormulaReviewEnd } from '../../surfaces.ts'
import { formulaApi } from '../api.ts'
import { holdEditorLease } from '../code/editor-lease.ts'
import { insertInDraft, revealInDraft } from '../code/lazy-editors.ts'
import { useAsker } from '../code/use-asker.ts'
import { contentMark, isBlank, newKey, savedForm, type DraftExample } from '../draft/content.ts'
import { forgetFormulaLocally } from '../draft/local-store.ts'
import { demonstrated } from '../draft/beginnings.ts'
import { useDraft } from '../draft/use-draft.ts'
import { useSaving, type RestoreFrom } from '../draft/use-saving.ts'
import { ExamplesPlace } from '../examples/ExamplesPlace.tsx'
import { VersionsPlace } from '../history/VersionsPlace.tsx'
import { useCompilation } from '../language/use-compilation.ts'
import { languageClient, useFormulaLanguage } from '../language/use-language.ts'
import { useOutcomes, withReport } from '../language/use-outcomes.ts'
import { AddParameter, ParameterLines } from '../parameters/ParameterLines.tsx'
import { ParametersPlace } from '../parameters/ParametersPlace.tsx'
import { parameterEditing } from '../parameters/parameter-editing.ts'
import { PhoneBench } from '../phone/PhoneBench.tsx'
import { PhoneProposal } from '../phone/PhoneProposal.tsx'
import { takenExamples } from '../review/candidate-review.ts'
import { ProposalPlace, type Deciding } from '../review/ProposalPlace.tsx'
import { markedOf } from '../review/proposal-words.ts'
import { useProposal } from '../review/use-candidate-review.ts'
import { TrialSheet } from '../trial/TrialSheet.tsx'
import { useTrial } from '../trial/use-trial.ts'
import { refusalWords } from '../words/refusal-words.ts'
import type { Bench } from './bench.ts'
import { BlankPane } from './BlankPane.tsx'
import { CodePlace, type FootTab } from './CodePlace.tsx'
import { problemsOf, unusedOf } from './compile-state.ts'
import { DraftMenu } from './DraftKeys.tsx'
import { DraftNotices } from './DraftNotices.tsx'
import type { DraftEnd } from './DraftEnds.tsx'
import { standingOf, stopsOf, type Verdict } from './draft-standing.ts'
import { draftStateOf } from './draft-state.ts'
import { FormulaDetailsDialog } from './FormulaDetailsDialog.tsx'
import { FormulaRail } from './FormulaRail.tsx'
import { Frame } from './Frame.tsx'
import { CODE, addressOf, placeAt, type Place } from './place.ts'
import { PublishDialog } from './PublishDialog.tsx'
import { useAsking } from './use-asking.ts'
import { useWorkbenchKeys } from './use-workbench-keys.ts'
import * as m from '#messages'

// One formula, and everything there is of it.
//
// A formula has one draft that is written on, a revision left behind by every
// save that changed it, and publications frozen under the names their author
// gave them. This holds the draft and all that is made of it; which part of it
// is on the page is a place in the address, so what nobody saved outlives a
// look at any other.

/** a question a replacing action asks first, and what answering yes does */
interface Question {
  readonly title: string
  readonly description: string
  readonly confirmLabel: string
  readonly act: () => void
}

const NONE = {}

export function FormulaWorkbench({
  formula,
  copiedFrom,
  vanished,
  gone,
}: {
  readonly formula: FormulaDetail
  /** where it was started from, when it was started from somebody else's */
  readonly copiedFrom: { readonly functionName: string; readonly releaseName: string } | null
  /** it is no longer there, or no longer this reader's */
  readonly vanished: boolean
  /** what stands in its place then, once nothing unsaved is left here */
  readonly gone: ReactNode
}) {
  const api = useApi(formulaApi)
  const query = useApiQuery(formulaApi)
  const queryClient = useQueryClient()
  const goto = usePageNavigate()
  const locale = useLocale()
  const templates = usePageHref('assessment-formula/templates')
  const titleRef = usePageTitle(formula.name)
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
  const problems = useMemo(() => problemsOf(compilation, client), [compilation, client])
  const unused = useMemo(() => unusedOf(compilation), [compilation])
  const answers = useAsker(formula.draft.language, parameters)
  const trial = useTrial({ compilation, parameters, locale })
  // the editor's text and its undo history live as long as this page does, not
  // as long as whatever currently draws them
  const [lease] = useState(() => `formula-page-${newKey()}`)
  useEffect(() => holdEditorLease(lease), [lease])

  // ---- where in it the page is -----------------------------------------------
  const [address, setAddress] = usePageQueryState('view', '', { history: 'push' })
  const { waiting, propose: putUp, putDown } = useProposal()
  const asked = placeAt(address)
  // what was proposed is decided about by now, and the address still names it
  const place = asked.kind === 'proposal' && waiting === null ? CODE : asked
  const go = (next: Place) => setAddress(addressOf(next))
  const turn = useRef(go)
  turn.current = go
  const propose = useCallback(
    (proposal: FormulaProposal) => {
      const down = putUp(proposal)
      if (proposal.asked) turn.current({ kind: 'proposal' })
      return down
    },
    [putUp],
  )
  const [foot, setFoot] = useState<FootTab>('examples')
  const [failingOnly, setFailingOnly] = useState(false)
  const [lit, setLit] = useState<string | null>(null)
  const [trying, setTrying] = useState(false)
  const phone = useIsMobile()
  const page = useRef<HTMLDivElement>(null)

  // ---- what waits behind a dialog ----------------------------------------------
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [question, setQuestion] = useState<(Question & { readonly open: boolean }) | null>(null)
  const ask = (next: Question) => setQuestion({ ...next, open: true })
  /** asks first, where there is something unsaved to lose */
  const unlessDirty = (next: Question) => (dirty ? ask(next) : next.act())

  // ---- writing it back -----------------------------------------------------------
  const saving = useSaving({
    functionId,
    draft,
    refresh,
    onRefused: (at) => {
      if (at === 'parameters') return go({ kind: 'parameters' })
      setFoot(at)
      go(CODE)
    },
    onRestored: () => go(CODE),
  })
  const { save, publish } = saving
  const tried = useMemo(
    () => withReport(worked, examples, saving.refusedReport),
    [worked, examples, saving.refusedReport],
  )
  const saveShut = archived || vanished || draft.moved
  const saveDraft = () => {
    if (archived || vanished || !dirty) return
    void saving.saveNow()
  }
  useWorkbenchKeys({ onSave: saveDraft, leavingLoses: dirty })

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

  // ---- against the latest publication ------------------------------------------------
  const latest = useQuery({
    ...query.assessmentFormula.getFormulaVersion.queryOptions({
      params: { functionId, versionNo: String(latestVersionNo ?? 0) },
    }),
    enabled: latestVersionNo !== null,
  })
  const published = latestVersionNo === null ? undefined : latest.data?.version
  const relation =
    published === undefined
      ? 'unknown'
      : contentMark(published) === contentMark(formula.draft)
        ? 'same'
        : 'ahead'

  const standing = standingOf(draft.content, compilation, tried)
  const written = useMemo(() => savedForm(draft.content), [draft.content])
  const asking = useAsking({
    id: functionId,
    name: formula.name,
    revision: draft.base.revision,
    dirty,
    shut: blank || saveShut,
    save: saving.saveNow,
  })

  // a formula that is gone leaves only what nobody saved to look at
  if (vanished && !dirty) return gone

  const demonstrate =
    client === null
      ? null
      : () => {
          const act = () => draft.put(demonstrated(client))
          // what was entered in the tables already would have to make way
          if (inputOrder(parameters).length === 0 && examples.length === 0) return act()
          ask({
            title: m.begin_replaceTitle(),
            description: m.begin_replaceBody(),
            confirmLabel: m.begin_replaceConfirm(),
            act,
          })
        }
  const download = () => {
    const filename = fileNameOf([formula.name], `.${client?.extension ?? 'txt'}`)
    downloadText({ filename, text: source, type: 'text/plain;charset=utf-8' })
    toast.success(m.editor_downloaded({ file: filename }))
  }

  const bench: Bench = {
    formula,
    archived,
    draft,
    language: code,
    compilation,
    problems,
    uses: (compilation.state === 'done' ? compilation.compiled.uses : undefined) ?? NONE,
    unused,
    tried,
    standing,
    trial,
    asking,
    ask: answers,
    parameters: parameterEditing(draft, client),
    lit,
    onLit: setLit,
    lease,
    place,
    onGo: go,
    onPlace: ({ line, column }) => {
      if (place.kind !== 'code') go(CODE)
      void revealInDraft(lease, line, column)
    },
  }

  const onVerdict = (about: NonNullable<Verdict['about']>) => {
    if (about === 'parameters') return go({ kind: 'parameters' })
    if (place.kind === 'examples' && about === 'examples') return setFailingOnly(true)
    setFoot(about)
    go(CODE)
  }
  const onTry = ({ input }: DraftExample) => {
    trial.load(input)
    // where there is no room for the try beside the work, it is brought over it
    const side = page.current?.querySelector<HTMLElement>('[data-testid="formula-side"]')
    if (side === null || side === undefined || side.offsetWidth === 0) setTrying(true)
  }
  const menu = (
    <DraftMenu
      formula={formula}
      copiedFrom={copiedFrom}
      blank={blank}
      acts={{
        onDetails: () => setDetailsOpen(true),
        onDownload: download,
        onDelete: () =>
          ask({
            title: m.editor_deleteTitle(),
            description: m.editor_deleteDescription(),
            confirmLabel: m.editor_deleteConfirm(),
            act: () => remove.mutate(),
          }),
        onArchive: () =>
          ask({
            title: m.editor_archiveTitle(),
            description: m.editor_archiveDescription(),
            confirmLabel: m.editor_archiveConfirm(),
            act: () => setStatus.mutate('archived'),
          }),
        onUnarchive: () => setStatus.mutate('active'),
        // in the hand there is no rail that leads to it
        onVersions: phone ? () => go({ kind: 'versions', of: null }) : null,
      }}
    />
  )
  const end: DraftEnd = {
    saving: save.isPending,
    saveShut: saveShut || saving.busy,
    onSave: saveDraft,
    publishStops: stopsOf(standing, {
      blank,
      unchanged: relation === 'same' && !dirty,
      held: vanished || draft.moved,
    }),
    onPublish: saving.openPublish,
    menu,
    onVerdict,
    onTrial: () => setTrying(true),
  }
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

  // Nothing written yet, and nothing written before: the source area is the
  // choice of how to begin rather than an empty editor with a card over it.
  const beginning =
    !blank || draft.begun || archived ? null : (
      <BlankPane
        onDraft={() =>
          openAssistant(m.begin_assistantPrompt(), [
            {
              type: 'formula',
              id: functionId,
              name: formula.name,
              version: String(draft.base.revision),
            },
          ])
        }
        onDemonstrate={demonstrate}
        onBegin={language.state === 'loading' ? null : () => draft.begin(client?.bare ?? '')}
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

  const state = draftStateOf({
    formula,
    dirty,
    saving: save.isPending,
    publishing: publish.isPending,
    relation,
  })
  // ---- what is proposed ---------------------------------------------------------
  // it goes in onto what it was made from, and onto nothing else
  const stale =
    waiting !== null &&
    (formula.draftRevision !== waiting.proposal.baseRevision || draft.moved || dirty)
  const settle = (how: FormulaReviewEnd) => {
    if (waiting === null || saving.busy) return
    putDown()
    waiting.proposal.onEnd(how)
    if (place.kind === 'proposal') go(CODE)
  }
  const take = () => {
    if (waiting === null || saving.busy) return
    const { proposal, rows, choices } = waiting
    save.mutate(
      { ...proposal.formula, examples: takenExamples(rows, choices) },
      { onSuccess: () => settle('applied') },
    )
  }
  const deciding: Deciding = {
    saving: save.isPending,
    stale,
    archived,
    onApply: take,
    onClose: () => settle('declined'),
    onRedo: () => settle('stale'),
  }
  const read = place.kind === 'proposal' ? waiting : null
  const { onDone, onMove, onRemove } = bench.parameters
  const given = client?.given
  const rail = (
    <FormulaRail
      name={formula.name}
      titleRef={titleRef}
      state={state}
      {...(archived ? {} : { onDetails: () => setDetailsOpen(true) })}
      place={place}
      onGo={go}
      examples={{ count: examples.length, failing: standing.failing }}
      proposal={
        waiting === null
          ? null
          : {
              // what stands in its way is said where it is read over
              onTake: () => (stale || archived ? go({ kind: 'proposal' }) : take()),
              onClose: deciding.onClose,
            }
      }
      parameterCount={
        Object.keys((read?.proposal.formula ?? draft.content).parameters.properties).length
      }
      addParameter={
        archived || read !== null ? null : <AddParameter parameters={parameters} onDone={onDone} />
      }
    >
      <ParameterLines
        parameters={read?.proposal.formula.parameters ?? parameters}
        {...(read === null ? { unused } : { marked: markedOf(read, locale) })}
        lit={lit}
        onLit={setLit}
        {...(archived || read !== null
          ? {}
          : {
              editing: {
                onDone,
                onMove,
                onRemove,
                ...(given === undefined || place.kind !== 'code' || beginning !== null
                  ? {}
                  : {
                      onInsert: (name: string) =>
                        void insertInDraft(lease, given(name, draft.content.source)),
                    }),
              },
            })}
      />
    </FormulaRail>
  )

  const onTakeKept = () =>
    unlessDirty({
      title: m.editor_localDraftReplaceTitle(),
      description: m.editor_localDraftReplaceBody(),
      confirmLabel: m.editor_localDraftReplaceConfirm(),
      act: draft.takeKept,
    })
  const restoreFrom = (from: RestoreFrom, name: string) =>
    ask({
      title: m.state_restoreTitle(),
      description: (dirty ? m.state_restoreUnsaved : m.state_restoreBody)({ name }),
      confirmLabel: m.state_restore(),
      act: () => saving.restore.mutate(from),
    })
  const versions = (inHand: boolean) => (
    <VersionsPlace
      bench={bench}
      language={language}
      of={place.kind === 'versions' ? place.of : null}
      draftWords={state.words}
      restoring={saving.restore.isPending}
      phone={inHand}
      onRestore={restoreFrom}
      onChanged={() => void refresh()}
    />
  )
  const work =
    read !== null ? (
      <ProposalPlace bench={bench} language={language} waiting={read} deciding={deciding} />
    ) : place.kind === 'versions' ? (
      versions(false)
    ) : place.kind === 'examples' ? (
      <ExamplesPlace
        bench={bench}
        end={end}
        notices={notices}
        failingOnly={failingOnly}
        onFailingOnly={setFailingOnly}
        onTry={onTry}
      />
    ) : place.kind === 'parameters' ? (
      <ParametersPlace bench={bench} end={end} notices={notices} />
    ) : (
      <CodePlace
        bench={bench}
        end={end}
        notices={notices}
        beginning={beginning}
        foot={foot}
        onFoot={setFoot}
        onTry={onTry}
        onTakeKept={onTakeKept}
      />
    )

  return (
    <>
      <AtWidth below={768}>
        {read !== null ? (
          <PhoneProposal
            bench={bench}
            language={language}
            waiting={read}
            deciding={deciding}
            onBack={() => go(CODE)}
          />
        ) : place.kind === 'versions' ? (
          versions(true)
        ) : (
          <PhoneBench
            bench={bench}
            end={end}
            state={state}
            titleRef={titleRef}
            notices={notices}
            beginning={beginning}
            trying={trying}
            onTrying={setTrying}
            proposal={waiting === null ? null : () => go({ kind: 'proposal' })}
            onTakeKept={onTakeKept}
          />
        )}
      </AtWidth>
      <AtWidth from={768}>
        <div ref={page} style={{ display: 'contents' }}>
          <Frame rail={rail} testId="formula-workbench" status={formula.status}>
            {work}
          </Frame>
        </div>
      </AtWidth>
      <TrialSheet open={trying && !phone} trial={trial} onClose={() => setTrying(false)} />
      <PublishDialog
        open={saving.publishOpen}
        dirty={dirty}
        checks={standing.checks}
        ready={!standing.blocks}
        against={published === undefined ? null : { language, version: published, draft: written }}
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
      <UiSlot token={formulaReviewSlot} context={{ functionId, propose }} />
    </>
  )
}
