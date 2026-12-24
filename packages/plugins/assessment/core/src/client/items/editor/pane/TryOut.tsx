import { useEffect, useRef, type ReactNode, type Ref } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, PlusIcon, XIcon } from 'lucide-react'
import { useLocale } from '@qualy/web-i18n'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import * as commonMessages from '@qualy/web-i18n/messages'
import { ValueFieldsForm } from '@qualy/web-value-form/InputValueForm'
import { materializeFields } from '@qualy/web-value-form/model'
import { Button } from '@qualy/ui/button'
import { ScrollArea } from '@qualy/ui/scroll-area'
import { Skeleton } from '@qualy/ui/skeleton'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

import { EvidenceForm } from '../../../entry/EvidenceForm.tsx'
import { issueSentence } from '../../../entry/issues.ts'
import { answerOf, trimAmount } from '../../../entry/model.ts'
import type { UploadDoors } from '../../../entry/upload.ts'
import { recognitionProblemText } from '../../../review/recognition.ts'
import type { Placement } from '../../paper.ts'
import { Tag } from '../Rows.tsx'
import { areaOf, type EditorProblem } from '../draft/problem.ts'
import { foldingOf } from '../draft/writing.ts'
import type { Draft } from '../draft/shape.ts'
import type { Question } from '../use-question.ts'
import { movedFrom } from './trial.ts'
import type { TrialDesk } from './use-trial.ts'
import * as m from '#messages'

// The question tried out: filled in as a participant would, determined as a
// reviewer would, and scored as the round will.
//
// It is the form a participant really meets, not a picture of it, so what
// is hard to fill in is found here. Under it stand the values a reviewer
// settles, already carrying what was filed. The figure at the foot is the
// round's own arithmetic, and it follows both this form and the one the
// question is composed in.

const styles = stylex.create({
  room: { minHeight: 0, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  body: { display: 'flex', flexDirection: 'column', gap: 18, padding: 16 },
  record: { display: 'flex', flexDirection: 'column', gap: 18 },
  part: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 10 },
  partHead: {
    display: 'flex',
    minHeight: 24,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  partName: { margin: 0, fontSize: 12, fontWeight: 500, color: tokens.mutedForeground },
  quiet: { margin: 0, fontSize: 13, lineHeight: 1.5, color: tokens.mutedForeground },
  link: {
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    fontSize: 12,
    fontWeight: 400,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    textDecorationLine: 'underline',
    textUnderlineOffset: 2,
    cursor: 'pointer',
  },
  refused: { margin: 0, fontSize: 12, lineHeight: 1.5, color: tokens.danger, textWrap: 'pretty' },
  // ---- one of several records --------------------------------------------
  fold: {
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 10,
    backgroundColor: tokens.background,
  },
  foldHead: { display: 'flex', minWidth: 0, alignItems: 'center', paddingInlineEnd: 4 },
  foldKey: {
    display: 'flex',
    minWidth: 0,
    height: 40,
    flexGrow: 1,
    alignItems: 'center',
    gap: 8,
    paddingInline: 12,
    borderWidth: 0,
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    fontSize: 13,
    fontWeight: 500,
    textAlign: 'start',
    color: 'inherit',
    cursor: 'pointer',
  },
  foldName: { flexGrow: 1 },
  foldWorth: { fontSize: 13, fontWeight: 500, fontVariantNumeric: 'tabular-nums' },
  foldLost: { color: tokens.mutedForeground, textDecorationLine: 'line-through' },
  foldWaits: { fontSize: 12, fontWeight: 400, color: tokens.mutedForeground },
  foldBad: { fontSize: 12, fontWeight: 400, color: tokens.danger },
  foldBody: { paddingInline: 12, paddingBottom: 14, paddingTop: 2 },
  chevron: {
    width: 14,
    height: 14,
    flexShrink: 0,
    color: tokens.mutedForeground,
    transitionProperty: 'transform',
    transitionDuration: '120ms',
  },
  chevronOpen: { transform: 'rotate(180deg)' },
  icon: { width: 14, height: 14 },
  more: { alignSelf: 'flex-start', paddingInline: 8 },
  // ---- what it comes to ----------------------------------------------------
  // One height in every state, so nothing above it moves while it is typed.
  foot: {
    display: 'flex',
    flexShrink: 0,
    flexDirection: 'column',
    gap: 2,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
    paddingInline: 16,
    paddingBlock: 10,
    backgroundColor: tokens.background,
  },
  footLine: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: 12,
    fontSize: 12,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  footValue: {
    display: 'flex',
    minHeight: 32,
    alignItems: 'center',
    gap: 6,
    fontSize: 13,
    color: tokens.mutedForeground,
    transitionProperty: 'opacity',
    transitionDuration: '150ms',
  },
  footStale: { opacity: 0.55 },
  figure: {
    fontSize: 24,
    fontWeight: 600,
    lineHeight: '32px',
    letterSpacing: '-0.01em',
    fontVariantNumeric: 'tabular-nums',
    color: tokens.foreground,
  },
  figureWaits: { width: 56, height: 22, borderRadius: 6 },
  line: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
})

/** nothing is uploaded from here, whatever the form asks for */
const NO_DOORS: UploadDoors = {
  prepare: () => Promise.reject(new Error('a trial takes no files')),
  complete: () => Promise.reject(new Error('a trial takes no files')),
}

export function TryOut({
  question,
  trial,
  placement,
  materialRange,
  onGo,
}: {
  question: Question
  trial: TrialDesk
  /** the groups the score passes through, nearest first */
  placement: Placement
  /** the round's own dates, which bound what a date field may be asked */
  materialRange: { start: string; end: string }
  /** take the reader to what keeps the question from having a score */
  onGo: (problem: EditorProblem) => void
}) {
  const { draft, batchId, item } = question
  const several = trial.records.length > 1
  // a record just opened is met at its head, wherever the last one was left
  const viewport = useRef<HTMLDivElement>(null)
  const opened = useRef<HTMLDivElement>(null)
  const met = useRef(trial.open)
  useEffect(() => {
    if (met.current === trial.open) return
    met.current = trial.open
    const [port, fold] = [viewport.current, opened.current]
    if (port === null || fold === null) return
    port.scrollTop += fold.getBoundingClientRect().top - port.getBoundingClientRect().top - 12
  }, [trial.open])
  return (
    <>
      <ScrollArea scrollbars="y" viewportRef={viewport} xstyle={styles.room}>
        <div {...stylex.props(styles.body)} data-testid="trial-form">
          {draft.mode === 'automatic' ? (
            <p {...stylex.props(styles.quiet)}>{m.items_modeAutomaticHint()}</p>
          ) : (
            trial.records.map((one, index) => {
              const form = (
                <RecordForm
                  draft={draft}
                  trial={trial}
                  one={one}
                  where={{ batchId, itemId: item?.id ?? '' }}
                  materialRange={materialRange}
                  several={several}
                />
              )
              return several ? (
                <Fold
                  key={one.key}
                  ref={trial.open === one.key ? opened : undefined}
                  position={index + 1}
                  one={one}
                  waiting={trial.standing.kind === 'pending'}
                  open={trial.open === one.key}
                  onOpen={() => trial.setOpen(one.key)}
                  onRemove={() => trial.remove(one.key)}
                >
                  {form}
                </Fold>
              ) : (
                <div key={one.key}>{form}</div>
              )
            })
          )}
          {trial.more && (
            <Button
              variant="ghost"
              size="sm"
              {...stylex.props(styles.more)}
              onClick={trial.add}
              data-testid="trial-add"
            >
              <PlusIcon aria-hidden {...stylex.props(styles.icon)} />
              {m.items_tryAdd()}
            </Button>
          )}
        </div>
      </ScrollArea>
      <Score draft={draft} trial={trial} placement={placement} onGo={onGo} />
    </>
  )
}

type Tried = TrialDesk['records'][number]

/** one record: what a participant fills in, and what a reviewer settles about it */
function RecordForm({
  draft,
  trial,
  one,
  where,
  materialRange,
  several,
}: {
  draft: Draft
  trial: TrialDesk
  one: Tried
  where: { batchId: string; itemId: string }
  materialRange: { start: string; end: string }
  /** the foot speaks for them all, so each says for itself what is wrong with it */
  several: boolean
}) {
  const locale = useLocale()
  const words = usePickerWords()
  const { determinations, fields } = trial
  const values = determinations.map(({ handle, schema }) => ({ id: handle, schema }))

  // what the form would send back, for what has been filled in: a box
  // nobody has reached is not a mistake
  const filed: Record<string, string> = Object.create(null)
  for (const { field: key, reason } of one.tried?.issues ?? []) {
    const value = answerOf(one.payload, key)
    const field = fields.find((each) => each.key === key)
    if (reason === 'required' || value === undefined || field?.type === 'attachment') continue
    filed[key] = issueSentence(reason, field, { value, materialRange })()
  }

  // emptiness is what the foot waits for; only a value that is wrong is said
  const settled = new Map<string, string>()
  const say = (handle: string, reason: string) => {
    if (reason === 'required' || reason === 'missing') return
    const schema = determinations.find((each) => each.handle === handle)?.schema
    settled.set(handle, recognitionProblemText(schema, reason))
  }
  for (const { handle, reason } of one.tried?.unresolved ?? []) say(handle, reason)
  for (const [handle, reason] of materializeFields(values, one.drafts).issues) say(handle, reason)

  return (
    <div {...stylex.props(styles.record)} data-testid="trial-record">
      <section {...stylex.props(styles.part)}>
        <div {...stylex.props(styles.partHead)}>
          <h3 {...stylex.props(styles.partName)}>
            {(draft.participant ? m.items_tryFiled : m.items_tryRecorded)()}
          </h3>
          {!one.blank && (
            <Button variant="ghost" size="xs" onClick={() => trial.clear(one.key)}>
              {m.items_tryClear()}
            </Button>
          )}
        </div>
        {fields.length === 0 ? (
          <p {...stylex.props(styles.quiet)}>{m.items_tryNoFields()}</p>
        ) : (
          <EvidenceForm
            session={trial.session}
            fields={fields.map((field) =>
              field.label.trim() === '' ? { ...field, label: m.items_fieldUnnamed() } : field,
            )}
            value={one.payload}
            onChange={(next) => trial.file(one.key, next)}
            doors={NO_DOORS}
            where={where}
            materialRange={materialRange}
            problems={filed}
            filesInstead={m.items_tryNoFiles()}
          />
        )}
      </section>

      {draft.mode === 'review' && determinations.length > 0 && (
        <section {...stylex.props(styles.part)} data-testid="trial-determination">
          <div {...stylex.props(styles.partHead)}>
            <h3 {...stylex.props(styles.partName)}>{m.items_tryDetermined()}</h3>
          </div>
          <ValueFieldsForm
            words={{ ...words, yes: m.recognition_yes(), no: m.recognition_no() }}
            fields={values}
            drafts={one.drafts}
            onDraft={(handle, value) => {
              const found = determinations.find((each) => each.handle === handle)
              if (found !== undefined) trial.determine(one.key, found.parameter, value)
            }}
            locale={locale}
            problems={settled}
            scope="trial"
            asideOf={(handle) => {
              const found = determinations.find((each) => each.handle === handle)
              return found !== undefined && movedFrom(found, one.record, one.payload) ? (
                <button
                  type="button"
                  {...stylex.props(styles.link)}
                  onClick={() => trial.followFiling(one.key, found.parameter)}
                  data-testid="trial-follow"
                >
                  {m.items_tryFollow()}
                </button>
              ) : undefined
            }}
          />
        </section>
      )}

      {several && one.tried !== undefined && refusalOf(one.tried) !== null && (
        <p {...stylex.props(styles.refused)} role="alert" data-testid="trial-refusal">
          {refusalOf(one.tried)}
        </p>
      )}
    </div>
  )
}

/** why the rule gave no amount for these values, in words; null where it is not the rule's doing */
const refusalOf = (tried: { refusal: string | null; failed: boolean }): string | null =>
  tried.refusal !== null
    ? m.review_previewRefused({ reason: tried.refusal })
    : tried.failed
      ? m.items_tryFailed()
      : null

/** one of several records: a line saying what it is worth, and its form where it is the open one */
function Fold({
  ref,
  position,
  one,
  waiting,
  open,
  onOpen,
  onRemove,
  children,
}: {
  ref: Ref<HTMLDivElement> | undefined
  position: number
  one: Tried
  /** no answer has arrived yet */
  waiting: boolean
  open: boolean
  onOpen: () => void
  onRemove: () => void
  children: ReactNode
}) {
  const { tried } = one
  const left =
    tried !== undefined &&
    tried.amount !== null &&
    tried.counted !== null &&
    Number(tried.amount) !== 0 &&
    Number(tried.counted) === 0
  return (
    <div
      ref={ref}
      {...stylex.props(styles.fold)}
      data-testid="trial-fold"
      data-open={open}
      data-amount={tried?.amount ?? ''}
      data-counted={tried?.counted ?? ''}
    >
      <div {...stylex.props(styles.foldHead)}>
        <button
          type="button"
          {...stylex.props(styles.foldKey)}
          aria-expanded={open}
          onClick={onOpen}
        >
          <ChevronDownIcon
            aria-hidden
            {...stylex.props(styles.chevron, open && styles.chevronOpen)}
          />
          <span {...stylex.props(styles.foldName)}>{m.items_tryRecord({ n: position })}</span>
          {!one.whole ? (
            <span {...stylex.props(styles.foldWaits)}>{m.items_tryWaiting()}</span>
          ) : tried === undefined ? (
            waiting ? (
              <Skeleton {...stylex.props(styles.figureWaits)} />
            ) : null
          ) : tried.amount !== null ? (
            <>
              {left && <Tag>{m.items_tryNotCounted()}</Tag>}
              <span {...stylex.props(styles.foldWorth, left && styles.foldLost)}>
                {m.items_ceilingAmount({ value: trimAmount(tried.amount) })}
              </span>
            </>
          ) : refusalOf(tried) !== null ? (
            <span {...stylex.props(styles.foldBad)}>{m.items_tryNoAmount()}</span>
          ) : (
            <span {...stylex.props(styles.foldWaits)}>{m.items_tryWaiting()}</span>
          )}
        </button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={m.items_tryRemove({ n: position })}
          onClick={onRemove}
        >
          <XIcon aria-hidden />
        </Button>
      </div>
      {open && <div {...stylex.props(styles.foldBody)}>{children}</div>}
    </div>
  )
}

/** what the records come to together, or what the figure is still waiting for */
function Score({
  draft,
  trial,
  placement,
  onGo,
}: {
  draft: Draft
  trial: TrialDesk
  placement: Placement
  onGo: (problem: EditorProblem) => void
}) {
  const { standing, records } = trial
  const count = records.length
  const folding = foldingOf(draft)
  const rule =
    folding.rule === 'max'
      ? m.items_foldingMax()
      : folding.rule === 'top-n'
        ? m.items_foldingTopNOf({ count: folding.n })
        : m.items_foldingSum()
  const total = standing.kind === 'tried' ? standing.total : null
  // of one record alone, its own refusal is what the foot has to say
  const refused =
    standing.kind === 'tried' && count === 1 && records[0]?.tried !== undefined
      ? refusalOf(records[0].tried)
      : null
  const section = placement.sections.find((one) => one.cap !== null)
  const over = total !== null && section !== undefined && Number(total) > Number(section.cap)
  const blocker = standing.kind === 'blocked' ? standing.problem : null
  // the record being filled in says what it lacks by name; where all of it is
  // said but some of it cannot be read, its own fields say so
  const missing = (records.find((one) => one.key === trial.open)?.missing ?? []).filter(
    (name) => name.trim() !== '',
  )
  const wanting =
    missing.length === 0
      ? m.items_tryIncomplete()
      : m.items_tryMissing({ names: missing.join(m.items_listSeparator()) })
  return (
    <div
      {...stylex.props(styles.foot)}
      data-testid="trial-score"
      data-standing={standing.kind}
      data-total={total ?? ''}
      data-fresh={standing.kind === 'tried' ? standing.fresh : undefined}
      aria-live="polite"
    >
      <div {...stylex.props(styles.footLine)}>
        <span>{count > 1 ? m.items_tryTogether({ count, rule }) : m.items_tryScore()}</span>
        {section !== undefined && (
          <span data-testid="trial-cap" data-over={over}>
            {(over ? m.items_tryCapOver : m.items_tryCap)({
              name: section.name,
              value: trimAmount(section.cap ?? ''),
            })}
          </span>
        )}
      </div>
      <div
        {...stylex.props(
          styles.footValue,
          standing.kind === 'tried' && !standing.fresh && styles.footStale,
        )}
      >
        {total !== null ? (
          <>
            <span {...stylex.props(styles.figure)}>{trimAmount(total)}</span>
            {m.items_fixedValueUnit()}
          </>
        ) : refused !== null ? (
          <p {...stylex.props(styles.refused)} data-testid="trial-refusal">
            {refused}
          </p>
        ) : standing.kind === 'pending' ? (
          <Skeleton {...stylex.props(styles.figureWaits)} />
        ) : standing.kind === 'unavailable' ? (
          <>
            {m.items_tryUnavailable()}
            {draft.scoring.method !== 'unsupported' && (
              <Button variant="ghost" size="xs" onClick={trial.retry}>
                {commonMessages.action_retry()}
              </Button>
            )}
          </>
        ) : standing.kind === 'blocked' ? (
          <>
            {(blocker !== null && areaOf(blocker) === 'form'
              ? m.items_tryNeedsForm
              : m.items_tryNeedsScoring)()}
            {blocker !== null && (
              <Button
                variant="ghost"
                size="xs"
                onClick={() => onGo(blocker)}
                data-testid="trial-go"
              >
                {m.items_goToSettings()}
              </Button>
            )}
          </>
        ) : (
          <span {...stylex.props(styles.line)} title={wanting} data-testid="trial-wanting">
            {wanting}
          </span>
        )}
      </div>
    </div>
  )
}
