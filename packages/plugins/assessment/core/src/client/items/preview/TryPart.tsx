import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon, Trash2Icon } from 'lucide-react'
import { useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import { ValueFieldsForm } from '@qualy/web-value-form/InputValueForm'
import { materializeFields } from '@qualy/web-value-form/model'
import { Button } from '@qualy/ui/button'
import { IconKey } from '@qualy/ui/icon-key'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { EvidenceForm } from '../../entry/EvidenceForm.tsx'
import { issueSentence } from '../../entry/issues.ts'
import { answerOf, trimAmount } from '../../entry/model.ts'
import type { UploadDoors } from '../../entry/upload.ts'
import { recognitionProblemText } from '../../review/recognition.ts'
import type { EditorProblem } from '../editor/draft/problem.ts'
import { foldingOf } from '../editor/draft/writing.ts'
import type { Draft } from '../editor/draft/shape.ts'
import type { Placement } from '../paper.ts'
import { nameOf } from '../paper/words.ts'
import type { Previewed } from './previewed.ts'
import { movedFrom } from './trial.ts'
import type { TrialDesk } from './use-trial.ts'
import * as m from '#messages'

// The question tried out: filled in as a participant would, determined as a
// reviewer would, and scored as the round will.
//
// It is the form a participant really meets, not a picture of it, so what is
// hard to fill in is found here. Under it stand the values a reviewer settles,
// already carrying what was filed. The figure at the foot is the round's own
// arithmetic, and follows both this form and whatever is changed of the
// question beside it.

const styles = stylex.create({
  name: {
    margin: 0,
    fontSize: 18,
    lineHeight: '26px',
    fontWeight: 600,
    letterSpacing: '-0.01em',
    overflowWrap: 'anywhere',
  },
  unnamed: { color: tokens.mutedForeground },
  says: {
    margin: 0,
    marginBlockStart: 3,
    fontSize: { default: 13, [breakpoints.phone]: 15 },
    lineHeight: { default: '20px', [breakpoints.phone]: '23px' },
    color: tokens.surfaceMutedForeground,
    whiteSpace: 'pre-line',
    overflowWrap: 'anywhere',
  },
  // ---- several of them ----
  records: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 4,
    marginBlockStart: 14,
    marginInline: -8,
  },
  record: {
    display: 'inline-flex',
    height: { default: 30, [breakpoints.phone]: 40 },
    alignItems: 'center',
    gap: 5,
    paddingInline: 9,
    borderWidth: 0,
    borderRadius: 8,
    fontFamily: 'inherit',
    fontSize: { default: 13, [breakpoints.phone]: 15 },
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  recordOn: {
    fontWeight: 600,
    color: tokens.foreground,
    backgroundColor: tokens.surfaceMuted,
  },
  glyph: { width: 14, height: 14 },
  // ---- what is filled in ----
  part: {
    marginBlockStart: { default: 20, [breakpoints.phone]: 24 },
  },
  partNext: {
    marginBlockStart: 26,
    paddingBlockStart: 20,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  head: {
    display: 'flex',
    minHeight: { default: 24, [breakpoints.phone]: 40 },
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginBlockEnd: 12,
  },
  headName: {
    margin: 0,
    fontSize: { default: 13, [breakpoints.phone]: 14.5 },
    lineHeight: '20px',
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
  },
  link: {
    padding: 0,
    borderWidth: 0,
    borderRadius: 3,
    fontFamily: 'inherit',
    fontSize: { default: 13, [breakpoints.phone]: 14.5 },
    lineHeight: '20px',
    fontWeight: 400,
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)`,
    textUnderlineOffset: 4,
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  follows: { fontSize: 12.5, fontWeight: 400, color: tokens.mutedForeground },
  quiet: { margin: 0, fontSize: 14, color: tokens.surfaceMutedForeground },
  refused: { margin: 0, marginBlockStart: 14, fontSize: 13, color: tokens.danger },
  // ---- what it comes to ----
  foot: {
    boxSizing: 'border-box',
    flexShrink: 0,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    paddingInline: 22,
    paddingBlock: 12,
    backgroundColor: tokens.surface,
  },
  // one height in every state, so nothing above it moves while it is typed
  result: {
    display: 'flex',
    minHeight: { default: 50, [breakpoints.phone]: 44 },
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    fontSize: 14,
    lineHeight: '20px',
  },
  what: { flexShrink: 0, color: tokens.surfaceMutedForeground },
  rule: { marginInlineStart: 8, fontSize: 13, color: tokens.mutedForeground },
  figure: {
    fontSize: 30,
    lineHeight: '36px',
    fontWeight: 600,
    letterSpacing: '-0.025em',
    fontVariantNumeric: 'tabular-nums',
    transitionProperty: 'opacity',
    transitionDuration: '150ms',
  },
  smaller: { fontSize: 24, lineHeight: '32px' },
  stale: { opacity: 0.55 },
  unit: { marginInlineStart: 4, fontSize: 14, fontWeight: 400, letterSpacing: 0 },
  waits: { minWidth: 0, margin: 0, textAlign: 'end', color: tokens.surfaceMutedForeground },
  bad: { color: tokens.danger },
  bone: { width: 56, height: 22, borderRadius: 6 },
  each: { maxHeight: 150, margin: 0, padding: 0, overflowY: 'auto', listStyle: 'none' },
  line: {
    display: 'flex',
    minHeight: { default: 28, [breakpoints.phone]: 36 },
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    fontSize: { default: 13.5, [breakpoints.phone]: 15 },
    fontVariantNumeric: 'tabular-nums',
  },
  lineKey: {
    padding: 0,
    borderWidth: 0,
    borderRadius: 3,
    fontFamily: 'inherit',
    fontSize: 'inherit',
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  lineOn: { fontWeight: 600, color: tokens.foreground },
  lost: { color: tokens.mutedForeground },
  left: { marginInlineStart: 8, fontSize: 12.5, color: tokens.mutedForeground },
  together: { borderBlockStartWidth: 0, marginBlockStart: 2 },
  cap: { margin: 0, fontSize: 13, lineHeight: '20px', color: tokens.warningForeground },
})

/** nothing is uploaded from here, whatever the form asks for */
const NO_DOORS: UploadDoors = {
  prepare: () => Promise.reject(new Error('a trial takes no files')),
  complete: () => Promise.reject(new Error('a trial takes no files')),
}

type Tried = TrialDesk['records'][number]

/** why the rule gave no amount for these values, in words; null where it is not the rule's doing */
const refusalOf = (tried: { refusal: string | null; failed: boolean }): string | null =>
  tried.refusal !== null
    ? m.review_previewRefused({ reason: tried.refusal })
    : tried.failed
      ? m.items_tryFailed()
      : null

export function TryPart({
  question: { batchId, item, draft },
  trial,
  materialRange,
}: {
  question: Previewed
  trial: TrialDesk
  /** the round's own dates, which bound what a date field may be asked */
  materialRange: { readonly start: string; readonly end: string }
}) {
  const several = trial.records.length > 1
  const open = trial.records.find(({ key }) => key === trial.open) ?? trial.records[0]
  const at = open === undefined ? 0 : trial.records.indexOf(open)
  const says = draft.description.trim()
  return (
    <div data-testid="trial-form">
      <h3 {...stylex.props(styles.name, draft.title.trim() === '' && styles.unnamed)}>
        {nameOf(draft.title)}
      </h3>
      {says !== '' && <p {...stylex.props(styles.says)}>{says}</p>}
      {draft.mode === 'automatic' || open === undefined ? (
        <p {...stylex.props(styles.quiet, styles.part)}>{m.preview_nothingToFill()}</p>
      ) : (
        <>
          {(several || trial.more) && (
            <div role="group" aria-label={m.preview_records()} {...stylex.props(styles.records)}>
              {several &&
                trial.records.map(({ key }, index) => (
                  <button
                    key={key}
                    type="button"
                    aria-current={key === open.key || undefined}
                    onClick={() => trial.setOpen(key)}
                    {...stylex.props(styles.record, key === open.key && styles.recordOn)}
                  >
                    {m.items_tryRecord({ n: index + 1 })}
                  </button>
                ))}
              {trial.more && (
                <button
                  type="button"
                  data-testid="trial-add"
                  onClick={trial.add}
                  {...stylex.props(styles.record)}
                >
                  <PlusIcon aria-hidden {...stylex.props(styles.glyph)} />
                  {m.items_tryAdd()}
                </button>
              )}
              {several && (
                <IconKey
                  label={m.items_tryRemove({ n: at + 1 })}
                  title={m.items_tryRemove({ n: at + 1 })}
                  onClick={() => trial.remove(open.key)}
                >
                  <Trash2Icon aria-hidden {...stylex.props(styles.glyph)} />
                </IconKey>
              )}
            </div>
          )}
          <RecordForm
            draft={draft}
            trial={trial}
            one={open}
            where={{ batchId, itemId: item?.id ?? '' }}
            materialRange={materialRange}
            several={several}
          />
        </>
      )}
    </div>
  )
}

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
  materialRange: { readonly start: string; readonly end: string }
  /** the foot speaks for them all, so each says for itself what is wrong with it */
  several: boolean
}) {
  const locale = useLocale()
  const words = usePickerWords()
  const { determinations, fields } = trial
  const values = determinations.map(({ handle, schema }) => ({ id: handle, schema }))
  const fillable = fields.some(({ type }) => type !== 'attachment') || determinations.length > 0
  const person = draft.participant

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
    <div data-testid="trial-record">
      <section {...stylex.props(styles.part)}>
        <div {...stylex.props(styles.head)}>
          <h4 {...stylex.props(styles.headName)}>
            {(person ? m.items_tryFiled : m.items_tryRecorded)()}
          </h4>
          {fillable && (
            <button
              type="button"
              data-testid="trial-fill"
              onClick={() =>
                one.blank ? trial.fill(one.key, materialRange) : trial.clear(one.key)
              }
              {...stylex.props(styles.link)}
            >
              {(one.blank ? m.preview_example : m.items_tryClear)()}
            </button>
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
        <section data-testid="trial-determination" {...stylex.props(styles.part, styles.partNext)}>
          <div {...stylex.props(styles.head)}>
            <h4 {...stylex.props(styles.headName)}>
              {(person ? m.items_tryDetermined : m.preview_judgedByStaff)()}
            </h4>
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
            asideOf={(handle): ReactNode => {
              const found = determinations.find((each) => each.handle === handle)
              if (found === undefined || found.from === null) return undefined
              return movedFrom(found, one.record, one.payload) ? (
                <button
                  type="button"
                  data-testid="trial-follow"
                  onClick={() => trial.followFiling(one.key, found.parameter)}
                  {...stylex.props(styles.link)}
                >
                  {m.preview_follow()}
                </button>
              ) : (
                <span {...stylex.props(styles.follows)}>
                  {(person ? m.preview_follows : m.preview_followsStaff)()}
                </span>
              )
            }}
          />
        </section>
      )}

      {several && one.tried !== undefined && refusalOf(one.tried) !== null && (
        <p role="alert" data-testid="trial-refusal" {...stylex.props(styles.refused)}>
          {refusalOf(one.tried)}
        </p>
      )}
    </div>
  )
}

/** the names of what is still to be filled in, the first of them where there are many */
const wantsWords = (names: readonly string[]): string => {
  const said = names.filter((name) => name.trim() !== '')
  if (said.length === 0) return m.items_tryIncomplete()
  const first = said.slice(0, 2).join(m.items_listSeparator())
  return said.length <= 2
    ? m.preview_wants({ names: first })
    : m.preview_wantsMany({ names: first, count: said.length })
}

/** what the records come to, or what the figure is still waiting for */
export function TryFoot({
  question: { draft },
  trial,
  placement,
  onGo,
  held = false,
}: {
  question: Previewed
  trial: TrialDesk
  placement: Placement
  onGo?: ((problem: EditorProblem) => void) | undefined
  /** it stands in something with margins and an edge of its own */
  held?: boolean
}) {
  const { standing, records } = trial
  const several = records.length > 1
  const total = standing.kind === 'tried' ? standing.total : null
  const fresh = standing.kind !== 'tried' || standing.fresh
  const section = placement.sections.find((one) => one.cap !== null)
  const over = total !== null && section !== undefined && Number(total) > Number(section.cap)
  const figure = (amount: string) => (
    <span {...stylex.props(styles.figure, several && styles.smaller, !fresh && styles.stale)}>
      {trimAmount(amount)}
      <span {...stylex.props(styles.unit)}>{m.items_fixedValueUnit()}</span>
    </span>
  )
  return (
    <footer
      aria-live="polite"
      data-testid="trial-score"
      data-standing={standing.kind}
      data-total={total ?? ''}
      data-fresh={standing.kind === 'tried' ? standing.fresh : undefined}
      {...stylex.props(!held && styles.foot)}
    >
      {several && (
        <ul {...stylex.props(styles.each)}>
          {records.map((one, index) => (
            <RecordLine
              key={one.key}
              one={one}
              position={index + 1}
              open={one.key === trial.open}
              waiting={standing.kind === 'pending'}
              onOpen={() => trial.setOpen(one.key)}
            />
          ))}
        </ul>
      )}
      <div {...stylex.props(styles.result, several && styles.together)}>
        <span {...stylex.props(styles.what)}>
          {several ? m.preview_total() : m.items_tryScore()}
          {several && <span {...stylex.props(styles.rule)}>{ruleWords(draft)}</span>}
        </span>
        {total !== null ? (
          figure(total)
        ) : (
          <Waits trial={trial} several={several} draft={draft} onGo={onGo} />
        )}
      </div>
      {over && section !== undefined && (
        <p data-testid="trial-cap" {...stylex.props(styles.cap)}>
          {m.preview_capped({ name: section.name, cap: trimAmount(section.cap ?? '') })}
        </p>
      )}
    </footer>
  )
}

const ruleWords = (draft: Draft): string => {
  const folding = foldingOf(draft)
  return folding.rule === 'max'
    ? m.items_foldingMax()
    : folding.rule === 'top-n'
      ? m.paper_foldTop({ count: folding.n })
      : m.items_foldingSum()
}

/** why there is no figure yet */
function Waits({
  trial: { standing, records, open, retry },
  several,
  draft,
  onGo,
}: {
  trial: TrialDesk
  several: boolean
  draft: Draft
  onGo: ((problem: EditorProblem) => void) | undefined
}) {
  // of one record alone, its own refusal is what the foot has to say
  const alone = several ? undefined : records[0]?.tried
  const refused = standing.kind === 'tried' && alone !== undefined ? refusalOf(alone) : null
  if (refused !== null)
    return (
      <p data-testid="trial-refusal" {...stylex.props(styles.waits, styles.bad)}>
        {refused}
      </p>
    )
  switch (standing.kind) {
    case 'pending':
      return <Skeleton {...stylex.props(styles.bone)} />
    case 'unavailable':
      return (
        <p {...stylex.props(styles.waits)}>
          {m.items_tryUnavailable()}
          {draft.scoring.method !== 'unsupported' && (
            <Button variant="ghost" size="xs" onClick={retry}>
              {commonMessages.action_retry()}
            </Button>
          )}
        </p>
      )
    case 'blocked': {
      const { problem } = standing
      const says = problem?.block === 'form' ? m.items_tryNeedsForm : m.items_tryNeedsScoring
      return problem !== null && onGo !== undefined ? (
        <button
          type="button"
          data-testid="trial-go"
          onClick={() => onGo(problem)}
          {...stylex.props(styles.link, styles.waits)}
        >
          {says()}
        </button>
      ) : (
        <p {...stylex.props(styles.waits)}>{says()}</p>
      )
    }
    default:
      return (
        <p data-testid="trial-wanting" {...stylex.props(styles.waits)}>
          {wantsWords(records.find((one) => one.key === open)?.missing ?? [])}
        </p>
      )
  }
}

/** one of several: what it is worth, and whether that counts */
function RecordLine({
  one,
  position,
  open,
  waiting,
  onOpen,
}: {
  one: Tried
  position: number
  open: boolean
  /** no answer has arrived yet */
  waiting: boolean
  onOpen: () => void
}) {
  const { tried } = one
  const amount = tried?.amount ?? null
  const left =
    amount !== null &&
    tried !== undefined &&
    tried.counted !== null &&
    Number(amount) !== 0 &&
    Number(tried.counted) === 0
  return (
    <li
      data-testid="trial-line"
      data-amount={amount ?? ''}
      data-counted={tried?.counted ?? ''}
      {...stylex.props(styles.line)}
    >
      <button
        type="button"
        onClick={onOpen}
        {...stylex.props(styles.lineKey, open && styles.lineOn)}
      >
        {m.items_tryRecord({ n: position })}
      </button>
      <span {...stylex.props((left || amount === null) && styles.lost)}>
        {amount !== null
          ? m.paper_points({ amount: trimAmount(amount) })
          : tried !== undefined && refusalOf(tried) !== null
            ? m.items_tryNoAmount()
            : one.whole && waiting
              ? ''
              : m.items_tryWaiting()}
        {left && <span {...stylex.props(styles.left)}>{m.items_tryNotCounted()}</span>}
      </span>
    </li>
  )
}
