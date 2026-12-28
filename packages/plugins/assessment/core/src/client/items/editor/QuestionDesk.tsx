import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
  type Ref,
} from 'react'
import * as stylex from '@stylexjs/stylex'
import { UiSlot } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { ScrollArea } from '@qualy/ui/scroll-area'
import { useLingering } from '@qualy/ui/use-lingering'

import { questionReviewSlot } from '../../../surfaces.ts'
import { type ItemDto } from '../../entry/model.ts'
import { useWidthOf } from '../../use-width-of.ts'
import { useFinePointer } from '../../review/pointer.ts'
import { ImpactDialog } from '../ImpactDialog.tsx'
import { useResponseRule } from '../../deadline/use-response-rule.ts'
import { ReasonDialog } from '../ReasonDialog.tsx'
import { type Compositions } from '../compositions.ts'
import { type ItemOptions } from '../options.ts'
import { type TreeGroup } from '../paper.ts'
import { groupChoicesOf, placementOf } from '../structure.ts'
import { BasicsPart } from './BasicsPart.tsx'
import { BasisPart } from './BasisPart.tsx'
import { QuestionBar } from './QuestionBar.tsx'
import { QuestionSheets } from './QuestionSheets.tsx'
import { ReviewRouteTest } from './ReviewRouteTest.tsx'
import { RouteReuse } from './RouteReuse.tsx'
import { alikeOn, routesInUse } from './routes.ts'
import { RoutePart } from './RoutePart.tsx'
import { FailureList, FailureNotice } from './SaveFailure.tsx'
import { ScoringPart } from './ScoringPart.tsx'
import { SubmissionPart } from './SubmissionPart.tsx'
import { NARROW_BAR } from './bar-shape.ts'
import { type Naming } from './compare.ts'
import { bar, form } from './form.stylex.ts'
import { areasOf, type EditorArea, type EditorEntity, type EditorProblem } from './draft/problem.ts'
import { copyable } from './draft/reading.ts'
import { stagesOn } from './draft/writing.ts'
import type { Draft } from './draft/shape.ts'
import { QuestionPane, type PaneTab } from './pane/QuestionPane.tsx'
import { useTrial } from './pane/use-trial.ts'
import { outlineOf, type Outline } from './problems.ts'
import { useFormAreas } from './use-form-areas.ts'
import { type PaneRoom } from './use-pane-room.ts'
import { useProposal } from './use-proposal.ts'
import { useQuestionSaving } from './use-question-saving.ts'
import { useQuestion, type OpenSheet } from './use-question.ts'
import * as m from '#messages'

// One question on its desk: the bar that says what it is and what can be
// done with it, and its whole form under it as one page.
//
// The form was once three screens behind three words, and what a person sets
// on one of them is read by the arithmetic on the next. As one page the
// parts are read together, and the list beside the desk goes to any of them.

const styles = stylex.create({
  work: {
    containerName: bar.name,
    containerType: 'inline-size',
    display: 'flex',
    width: '100%',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
  },
  // the form, and beside it what it is tried out in
  bench: {
    position: 'relative',
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
  room: { minWidth: 0, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  // the way back to a panel that is not on screen
  paneKey: { display: 'inline-flex' },
  paneKeyBeside: { display: { default: 'none', [bar.single]: 'inline-flex' } },
  // The form answers to the width it is given, not to the window: beside
  // the assistant or a panel of its own it is narrow on a wide screen.
  column: {
    containerName: form.name,
    containerType: 'inline-size',
    width: '100%',
    maxWidth: 928,
    marginInline: 'auto',
    boxSizing: 'border-box',
    paddingInline: { default: 24, [bar.narrow]: 16 },
    paddingTop: { default: 20, [bar.narrow]: 16 },
    // the last part can still be brought up to where it is read
    paddingBottom: 56,
  },
  parts: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 22,
    margin: 0,
    borderWidth: 0,
    padding: 0,
  },
  failures: { display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 18 },
})

/** the panel a problem's own row opens into, where the row has one */
const sheetOf = (entity: EditorEntity | undefined, code: string): OpenSheet | null =>
  entity?.kind === 'field'
    ? { kind: 'field', key: entity.key }
    : entity?.kind === 'stage'
      ? { kind: 'stage', key: entity.key }
      : // where a determination starts from is chosen in its row, not in its panel
        entity?.kind === 'recognition' && code !== 'recognition-unlinked'
        ? { kind: 'recognition', handle: entity.handle }
        : null

/** what the list beside the desk can ask of it */
export interface DeskHandle {
  /** bring one part of the form to the top */
  readonly goTo: (area: EditorArea) => void
}

/** what stands beside the form, which goes with the reader from question to question */
export interface PaneState {
  readonly tab: PaneTab
  /** put away, even where there is room for it */
  readonly off: boolean
}

export function QuestionDesk({
  batchId,
  batchStatus,
  materialRange,
  item,
  groups,
  items,
  paperId,
  options,
  compositions,
  composing,
  blank,
  begun,
  arriving,
  pane,
  room,
  lead,
  handle,
  onOutline,
  onArea,
  onPane,
  onReload,
  onSaved,
  onNext,
  onDuplicate,
  onVoid,
  onDelete,
}: {
  batchId: string
  batchStatus: string
  /** the round's own dates, which bound what a date field may be asked */
  materialRange: { start: string; end: string }
  /** the question as the round's list last had it; null while it has never been saved */
  item: ItemDto | null
  groups: readonly TreeGroup[]
  items: readonly ItemDto[]
  /** the group every other hangs from */
  paperId: string | null
  options: ItemOptions
  compositions: Compositions
  /** the name what is typed here is kept under */
  composing: string
  /** what a question never saved opens as */
  blank: Draft
  /** it was started a moment ago, and what it is called is what comes first */
  begun: boolean
  /** the part the address asked for */
  arriving: EditorArea | null
  pane: PaneState
  room: PaneRoom
  /** the way back and to its neighbours, where no column beside the desk holds them */
  lead?: ReactNode
  handle: Ref<DeskHandle>
  /** what each part still wants, for the list beside the desk */
  onOutline: (outline: Outline) => void
  onArea: (area: EditorArea) => void
  onPane: (pane: PaneState) => void
  onReload: () => Promise<unknown>
  /** saved; the reader is staying with it, or was on the way out of the page */
  onSaved: (saved: ItemDto, sent: Draft, staying: boolean) => void
  /** the next question not in use yet; absent when there is none */
  onNext?: (() => void) | undefined
  /** another question like this one, as it stands here */
  onDuplicate?: ((draft: Draft) => void) | undefined
  onVoid?: (() => void) | undefined
  /** told what is written in it by now, or null when nothing would be lost */
  onDelete?: ((written: string | null) => void) | undefined
}) {
  const rule = useResponseRule(batchId)
  const question = useQuestion({
    batchId,
    batchStatus,
    item,
    groups,
    options,
    held: compositions.resume(composing),
    blank,
  })
  const { draft, problems, dirty, written, work, status } = question
  const viewport = useRef<HTMLDivElement>(null)
  const areas = areasOf(draft.mode)
  const { goTo, goToProblem, goToTop } = useFormAreas({
    viewport,
    shape: areas.join(),
    onArea,
  })
  const onProblem = (problem: EditorProblem) => {
    const sheet = sheetOf(problem.entity, problem.code)
    goToProblem(problem, { focus: sheet === null })
    if (sheet !== null) question.setSheet(sheet)
  }
  const saving = useQuestionSaving({
    question,
    others: compositions.unsaved.size - (compositions.unsaved.has(composing) ? 1 : 0),
    onReload,
    onSaved,
    onProblem,
  })

  // What is typed stays with its question for as long as the page is open.
  // A question never saved is one the list shows only once something has
  // been written into it, and a proposal nobody wrote into goes with the desk
  // it was read on: it still waits wherever it came from.
  const { hold, drop } = compositions
  const keptUnder = useRef(composing)
  useEffect(() => {
    // its first save gives a question another name to keep its changes under
    if (keptUnder.current !== composing) drop(keptUnder.current)
    keptUnder.current = composing
    if (written) hold(composing, work)
    else drop(composing)
  }, [written, work, composing, hold, drop])

  const outline = useMemo(() => outlineOf(draft.mode, problems), [draft.mode, problems])
  const outlined = JSON.stringify(outline)
  useEffect(() => {
    onOutline(outline)
    // told again only when it says something else
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outlined, onOutline])

  useImperativeHandle(handle, () => ({ goTo }), [goTo])
  // before the first frame, or the form is seen at its top and then moves
  const arrived = useRef(false)
  useLayoutEffect(() => {
    if (arrived.current) return
    arrived.current = true
    if (arriving !== null && arriving !== 'basics') goTo(arriving, { glide: false })
  }, [arriving, goTo])

  // A question just started is named before anything else, a copy as much as
  // a blank one. A finger is left alone: a box in focus brings the keyboard.
  const nameBox = useRef<HTMLInputElement>(null)
  const nameFirst = useFinePointer() && begun
  useEffect(() => {
    if (!nameFirst) return
    nameBox.current?.focus({ preventScroll: true })
    nameBox.current?.select()
  }, [nameFirst])

  // what was refused is said at the top of the form, which a reader who
  // pressed save from the foot of it is not looking at
  const refused = saving.refused !== null
  const listed = saving.failed !== null
  useEffect(() => {
    if (refused || listed) goToTop()
  }, [refused, listed, goToTop])

  const [measure, width] = useWidthOf()
  const placement = useMemo(
    () => placementOf(groups, items, draft.scoreGroupId, paperId),
    [groups, items, draft.scoreGroupId, paperId],
  )
  const choices = useMemo(
    () =>
      groupChoicesOf(groups, paperId, {
        unnamed: m.items_groupUnnamed(),
        paper: m.items_groupWhole(),
      }),
    [groups, paperId],
  )
  const archived = batchStatus === 'archived'
  const readOnly = archived || status === 'voided'

  // ---- the ways the round's other questions are reviewed -------------------
  const saved = question.item?.id
  const others = useMemo(() => items.filter((one) => one.id !== saved), [items, saved])
  const routes = useMemo(() => routesInUse(others, options), [others, options])
  const alike = useMemo(() => alikeOn('normal', draft.stages, routes), [draft.stages, routes])

  // ---- what stands beside the form ----------------------------------------
  // Nothing is asked of the server for a panel nobody sees.
  const { beside, asked: paneAsked, ask: askPane } = room
  const shown = paneAsked || (beside && !pane.off)
  const trial = useTrial(question, shown && pane.tab === 'try')
  const showPane = () => {
    if (pane.off) onPane({ ...pane, off: false })
    if (!beside) askPane(!paneAsked)
  }

  // ---- a change somebody proposes to it ------------------------------------
  const proposal = useProposal({
    question,
    readOnly,
    readAgain: async () => {
      const fresh = await saving.readAgain()
      void onReload()
      return fresh
    },
    // what it would change is read first, wherever there is room for it
    onTaken: () => {
      onPane({ tab: 'versions', off: false })
      askPane(!beside)
    },
  })
  const proposed = question.proposed !== undefined
  useEffect(() => {
    if (!proposed) return
    return () => askPane(false)
  }, [proposed, askPane])
  const asked = useLingering(proposal.waiting)
  const naming = useMemo(
    (): Naming => ({
      locale: question.locale,
      contract: question.contract,
      group: (id) => choices.find((one) => one.id === id)?.label ?? '',
      method: (ref) =>
        question.calculators.find((one) => one.ref === ref)?.label ?? m.items_calculatorFixed(),
      options,
    }),
    [question.locale, question.contract, question.calculators, choices, options],
  )
  const impact = useLingering(saving.impact)
  const reason = useLingering(saving.askingReason ? true : null)

  return (
    <div
      ref={measure}
      {...stylex.props(styles.work)}
      data-testid="item-editor"
      data-mode={draft.mode}
      data-dirty={dirty}
    >
      <QuestionBar
        question={question}
        saving={saving}
        lead={lead}
        actions={
          <span {...stylex.props(pane.off ? styles.paneKey : styles.paneKeyBeside)}>
            <Button
              variant="outline"
              size="sm"
              aria-expanded={shown}
              onClick={showPane}
              data-testid="question-pane-open"
            >
              {(pane.tab === 'try' ? m.items_try : m.items_versions)()}
            </Button>
          </span>
        }
        archived={archived}
        narrow={width !== null && width < NARROW_BAR}
        onGo={onProblem}
        onNext={!dirty && status === 'active' ? onNext : undefined}
        onDuplicate={
          onDuplicate === undefined || !copyable(draft) ? undefined : () => onDuplicate(draft)
        }
        onVoid={onVoid}
        onDelete={onDelete === undefined ? undefined : () => onDelete(dirty ? draft.title : null)}
      />
      <div {...stylex.props(styles.bench)}>
        <ScrollArea scrollbars="y" viewportRef={viewport} xstyle={styles.room}>
          <div {...stylex.props(styles.column)} data-testid="question-form">
            {(listed || saving.refused !== null) && (
              <div {...stylex.props(styles.failures)}>
                {saving.failed !== null && (
                  <FailureList
                    verb={saving.failed}
                    problems={saving.holding}
                    onGo={onProblem}
                    onDismiss={saving.onDismiss}
                  />
                )}
                {saving.refused !== null && (
                  <FailureNotice
                    refused={saving.refused}
                    saved={question.item !== null}
                    busy={saving.busy}
                    blocked={question.wrong}
                    onReload={() => void saving.reload()}
                    onOverwrite={() => void saving.overwrite()}
                    onRetry={saving.retry}
                  />
                )}
              </div>
            )}
            {/* A round that is closed and a question that is withdrawn are
              read here and changed nowhere. */}
            <fieldset
              disabled={readOnly}
              {...stylex.props(styles.parts)}
              data-testid="question-parts"
            >
              <BasicsPart
                draft={draft}
                groups={choices}
                automaticLocked={question.item !== null && question.item.status !== 'draft'}
                problems={problems}
                attempted={saving.attempted}
                nameRef={nameBox}
                onPatch={question.patch}
                onMode={question.setMode}
              />
              <ScoringPart
                question={question}
                placement={placement}
                attempted={saving.attempted}
                busy={saving.saving}
              />
              <BasisPart
                batchId={batchId}
                item={
                  question.item === null
                    ? null
                    : { id: question.item.id, title: question.item.title }
                }
                draft={draft}
                readOnly={readOnly}
                onPatch={question.patch}
              />
              {areas.includes('form') && (
                <SubmissionPart question={question} attempted={saving.attempted} />
              )}
              {areas.includes('review') && (
                <RoutePart
                  question={question}
                  chain="normal"
                  options={options}
                  attempted={saving.attempted}
                  note={alike === 0 ? undefined : m.items_routeSame({ count: alike })}
                  actions={
                    <>
                      <RouteReuse question={question} routes={routes} options={options} />
                      {stagesOn(draft, 'normal').length > 0 && (
                        <ReviewRouteTest batchId={batchId} draft={draft} />
                      )}
                    </>
                  }
                />
              )}
              {areas.includes('escalation') && (
                <RoutePart
                  question={question}
                  chain="escalation"
                  options={options}
                  attempted={saving.attempted}
                  note={m.items_escalationWhen()}
                />
              )}
            </fieldset>
          </div>
        </ScrollArea>
        {(paneAsked || !pane.off) && (
          <QuestionPane
            question={question}
            trial={trial}
            placement={placement}
            naming={naming}
            materialRange={materialRange}
            tab={pane.tab}
            asked={paneAsked}
            readOnly={readOnly}
            onTab={(tab) => onPane({ ...pane, tab })}
            onGo={(problem) => {
              askPane(false)
              onProblem(problem)
            }}
            onHide={() => (paneAsked ? askPane(false) : onPane({ ...pane, off: true }))}
          />
        )}
      </div>

      <QuestionSheets question={question} materialRange={materialRange} onGo={goTo} />
      {question.item !== null && (
        <UiSlot
          token={questionReviewSlot}
          context={{ itemId: question.item.id, propose: proposal.propose }}
        />
      )}
      {asked !== null && (
        <ConfirmDialog
          open={proposal.waiting !== null}
          title={m.items_proposalReplaceTitle()}
          description={m.items_proposalReplaceHint({ title: asked.title })}
          confirmLabel={m.items_proposalReplace()}
          cancelLabel={commonMessages.action_cancel()}
          onConfirm={proposal.onReplace}
          onCancel={proposal.onKeep}
        />
      )}
      {reason !== null && (
        <ReasonDialog
          open={saving.askingReason}
          title={m.items_reasonTitle()}
          description={m.items_reasonHint()}
          busy={saving.saving}
          onConfirm={saving.onReason}
          onClose={saving.onStop}
        />
      )}
      {impact !== null && (
        <ImpactDialog
          open={saving.impact !== null}
          impact={impact}
          rule={rule ?? null}
          busy={saving.saving}
          onConfirm={saving.onEffects}
          onClose={saving.onStop}
        />
      )}
    </div>
  )
}
