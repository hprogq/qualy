import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon, MinusIcon, SparkleIcon } from 'lucide-react'
import { generated } from '@qualy/ui/generated'
import { Ring, type RingTone } from '@qualy/ui/ring'
import { Spinner } from '@qualy/ui/spinner'
import { Strip, type StripPiece } from '@qualy/ui/strip'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { AnswerHint, ConditionHint, HintSpot, Hints, HintTone } from './hints.ts'
import { toneOf } from './hints.ts'
import type { Paper } from './papers.ts'
import * as m from '#messages'

// The hints of whoever looked at the material before, drawn: a small mark
// beside what it is about, the material's own words under it, and a press
// that brings the place in the material into sight.

/** shows places in the material; which mark asked is what lights up with them */
export type ShowSpots = (key: string, spots: readonly HintSpot[], tone: HintTone) => void

const styles = stylex.create({
  // ---- the mark ----
  mark: {
    display: 'grid',
    width: 16,
    height: { default: 22, [breakpoints.phone]: 23 },
    placeItems: 'center',
  },
  glyph: { width: 15, height: 15, strokeWidth: 2.4 },
  same: { color: tokens.successForeground },
  odd: { color: tokens.warningForeground },
  unsaid: { color: tokens.mutedForeground },
  oddSign: { fontSize: 15, lineHeight: 1, fontWeight: 700 },
  waits: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 12%, transparent)`,
  },
  // ---- what the material says ----
  line: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 5,
    marginBlockStart: 2,
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    whiteSpace: 'normal',
    color: tokens.surfaceMutedForeground,
  },
  lineOdd: { color: tokens.warningForeground },
  sparkle: { width: 13, height: 13, flexShrink: 0, marginBlockStart: 2.5 },
  words: { minWidth: 0, overflowWrap: 'anywhere', textWrap: 'pretty' },
  go: {
    position: 'relative',
    minWidth: 0,
    padding: 0,
    fontSize: 'inherit',
    lineHeight: 'inherit',
    textAlign: 'start',
    color: 'inherit',
    overflowWrap: 'anywhere',
    textDecorationLine: 'underline',
    textDecorationColor: {
      default: 'color-mix(in oklab, currentColor 35%, transparent)',
      ':hover': 'currentColor',
    },
    textUnderlineOffset: 3,
    borderRadius: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
    // a line of small letters, and as large as a finger to whoever reaches for it
    '::after': {
      content: '""',
      position: 'absolute',
      insetInline: -4,
      insetBlock: { default: -2, [breakpoints.phone]: -9 },
    },
  },
  // ---- a value to take or leave ----
  propose: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 3,
    marginBlockStart: 6,
  },
  take: {
    display: 'inline-flex',
    boxSizing: 'border-box',
    maxWidth: '100%',
    minHeight: { default: 28, [breakpoints.phone]: 40 },
    alignItems: 'center',
    gap: 5,
    paddingBlock: 2,
    paddingInline: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: {
      default: `color-mix(in oklab, ${tokens.foreground} 28%, transparent)`,
      ':hover': `color-mix(in oklab, ${tokens.foreground} 50%, transparent)`,
    },
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '20px',
    fontWeight: 600,
    textAlign: 'start',
    backgroundColor: tokens.surface,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  takeSays: { minWidth: 0, overflowWrap: 'anywhere' },
  from: { fontSize: 12.5, lineHeight: '18px', color: tokens.mutedForeground },
  // ---- the conditions ----
  condition: {
    display: 'grid',
    gridTemplateColumns: '16px minmax(0, 1fr)',
    columnGap: 10,
    paddingBlock: 9,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  conditionOdd: {
    marginInline: -10,
    paddingInline: 10,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 7%, transparent)`,
  },
  conditionText: { overflowWrap: 'anywhere', textWrap: 'pretty' },
  conditions: { paddingBlockStart: 16 },
  conditionsHead: {
    paddingBlockEnd: 6,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    fontWeight: 600,
  },
  more: {
    minHeight: { default: 34, [breakpoints.phone]: 44 },
    padding: 0,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    color: tokens.surfaceMutedForeground,
    cursor: 'pointer',
  },
  // ---- all of it in one line ----
  foot: {
    boxSizing: 'border-box',
    maxHeight: { default: 168, [breakpoints.phone]: 'none' },
    paddingBlock: 9,
    overflowY: 'auto',
    scrollbarWidth: 'thin',
    fontSize: { default: 13, [breakpoints.phone]: 13.5 },
    lineHeight: '19px',
    backgroundColor: tokens.surface,
  },
  footHead: { display: 'flex', minHeight: 24, alignItems: 'center', gap: 8 },
  footName: { minWidth: 0, fontWeight: 600 },
  footSays: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    columnGap: 9,
    marginInlineStart: 'auto',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  footOdd: { fontWeight: 600, color: tokens.warningForeground },
  far: (pieces: number) => ({ width: pieces * 8 }),
  footLine: {
    margin: 0,
    marginBlockStart: 2,
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
  },
  doing: { display: 'flex', flexWrap: 'wrap', columnGap: 12 },
  notice: { fontWeight: 600, color: tokens.warningForeground },
})

const TONE_WORD: Readonly<Record<HintTone, () => string>> = {
  same: m.bench_hintSame,
  odd: m.bench_hintOdd,
  unsaid: m.bench_hintUnsaid,
}

/** how one thing came out; a point that waits while somebody is still at it */
export function HintMark({ tone, waits = false }: { tone: HintTone | undefined; waits?: boolean }) {
  if (tone === undefined)
    return waits ? (
      <span role="img" aria-label={m.bench_hintWorking()} {...stylex.props(styles.mark)}>
        <span {...stylex.props(styles.waits)} />
      </span>
    ) : null
  return (
    <span
      role="img"
      aria-label={TONE_WORD[tone]()}
      title={TONE_WORD[tone]()}
      data-hint={tone}
      {...stylex.props(styles.mark, styles[tone])}
    >
      {tone === 'same' ? (
        <CheckIcon aria-hidden {...stylex.props(styles.glyph)} />
      ) : tone === 'odd' ? (
        <span aria-hidden {...stylex.props(styles.oddSign)}>
          !
        </span>
      ) : (
        <MinusIcon aria-hidden {...stylex.props(styles.glyph)} />
      )}
    </span>
  )
}

export function Sparkle() {
  return <SparkleIcon aria-hidden {...stylex.props(generated.mark, styles.sparkle)} />
}

/** one line of what was found, which leads to where it stands */
export function HintLine({
  id,
  tone,
  spots,
  onShow,
  children,
}: {
  id: string
  tone: HintTone
  spots: readonly HintSpot[]
  onShow: ShowSpots
  children: string
}) {
  return (
    <span {...stylex.props(styles.line, tone === 'odd' && styles.lineOdd)}>
      <Sparkle />
      {spots.length === 0 ? (
        <span {...stylex.props(styles.words)}>{children}</span>
      ) : (
        <button
          type="button"
          title={m.bench_hintShow()}
          onClick={() => onShow(id, spots, tone)}
          {...stylex.props(styles.go)}
        >
          {children}
        </button>
      )}
    </span>
  )
}

/** what the material has instead of what was filed, or beside it */
export function FieldHintLines({
  hint,
  onShow,
}: {
  hint: NonNullable<ReturnType<Hints['field']>>
  onShow: ShowSpots
}) {
  const tone = toneOf(hint.says)
  const lines = [
    ...(hint.found === null ? [] : [m.bench_hintFound({ words: hint.found })]),
    ...(hint.note === null ? [] : [hint.note]),
  ]
  return lines.map((line, at) => (
    <HintLine
      key={line}
      id={hint.field}
      tone={tone}
      spots={at === 0 ? hint.at : []}
      onShow={onShow}
    >
      {line}
    </HintLine>
  ))
}

/** a value a determination could take: pressed, it is what the field says */
export function Proposal({
  name,
  says,
  from,
  disabled,
  onTake,
}: {
  name: string
  says: string
  from: string
  disabled: boolean
  onTake: () => void
}) {
  return (
    <div {...stylex.props(styles.propose)}>
      <button
        type="button"
        data-testid="proposal"
        disabled={disabled}
        aria-label={m.bench_hintProposeFor({ name, value: says })}
        onClick={onTake}
        {...stylex.props(styles.take)}
      >
        <Sparkle />
        <span {...stylex.props(styles.takeSays)}>{m.bench_hintPropose({ value: says })}</span>
      </button>
      <span {...stylex.props(styles.from)}>{from}</span>
    </div>
  )
}

const CONDITION_WORD: Readonly<Record<ConditionHint['says'], () => string>> = {
  met: m.bench_hintConditionMet,
  unmet: m.bench_hintConditionUnmet,
  unclear: m.bench_hintConditionUnclear,
}

/** how many conditions stand there one by one before those that are met are folded away */
const LISTED = 3

/** the conditions of the question, each with whether the material meets it */
export function ConditionHints({
  conditions,
  onShow,
}: {
  conditions: readonly ConditionHint[]
  onShow: ShowSpots
}) {
  const [whole, setWhole] = useState(false)
  if (conditions.length === 0) return null
  const open = conditions.filter(({ says }) => says !== 'met')
  const met = conditions.filter(({ says }) => says === 'met')
  const folds = conditions.length > LISTED && met.length > 1
  const listed = folds && !whole ? open : [...open, ...met]
  return (
    <section
      aria-label={m.bench_hintConditions()}
      data-testid="bench-conditions"
      {...stylex.props(styles.conditions)}
    >
      <div aria-hidden {...stylex.props(styles.conditionsHead)}>
        {m.bench_hintConditions()}
      </div>
      {listed.map((one) => {
        const tone = toneOf(one.says)
        return (
          <div
            key={one.basisId}
            data-condition={one.says}
            {...stylex.props(styles.condition, tone === 'odd' && styles.conditionOdd)}
          >
            <span title={CONDITION_WORD[one.says]()}>
              <HintMark tone={tone} />
            </span>
            <div>
              <span {...stylex.props(styles.conditionText)}>{one.text}</span>
              {one.note !== '' && (
                <HintLine id={one.basisId} tone={tone} spots={one.at} onShow={onShow}>
                  {one.note}
                </HintLine>
              )}
            </div>
          </div>
        )
      })}
      {folds && (
        <button
          type="button"
          aria-expanded={whole}
          onClick={() => setWhole(!whole)}
          {...stylex.props(styles.more)}
        >
          {whole ? m.bench_hintMetLess() : m.bench_hintMetMore({ count: met.length })}
        </button>
      )}
    </section>
  )
}

const ANSWER_WORD: Readonly<Record<AnswerHint['says'], () => string>> = {
  settled: m.bench_hintAnswered,
  open: m.bench_hintStillOpen,
  unclear: m.bench_hintAnswerUnclear,
}
const ANSWER_TONE: Readonly<Record<AnswerHint['says'], HintTone>> = {
  settled: 'same',
  open: 'odd',
  unclear: 'unsaid',
}

/** whether the material answers something that was said before, under where it was said */
export function AnswerLine({ hint, onShow }: { hint: AnswerHint; onShow: ShowSpots }) {
  const words = ANSWER_WORD[hint.says]()
  return (
    <div data-answer={hint.says}>
      <HintLine id={hint.wordId} tone={ANSWER_TONE[hint.says]} spots={hint.at} onShow={onShow}>
        {hint.note === '' ? words : `${words}${m.queue_colon()}${hint.note}`}
      </HintLine>
    </div>
  )
}

const RING: Readonly<Record<HintTone, RingTone>> = { same: 'settled', odd: 'due', unsaid: 'ahead' }
/** of more than this many a ring is no longer read piece by piece */
const PIECES = 12

/** how far it has come, as pieces; null while nobody can say of how many */
const piecesOf = (progress: Hints['progress']): readonly StripPiece[] | null => {
  if (progress === null || progress.of === 0) return null
  const count = Math.min(progress.of, PIECES)
  const at = Math.min(count - 1, Math.floor((progress.done / progress.of) * count))
  return Array.from({ length: count }, (_, n) =>
    n === at ? { tone: 'ink', tall: true, busy: true } : { tone: n < at ? 'past' : 'ahead' },
  )
}

const unreadWord = ({ why, pages }: Hints['unread'][number], n: number): string => {
  switch (why) {
    case 'locked':
      return m.bench_unreadLocked({ n })
    case 'kind':
      return m.bench_unreadKind({ n })
    case 'too-long':
      return m.bench_unreadTooLong({ n, pages })
    case 'broken':
      return m.bench_unreadBroken({ n })
    case 'unreadable':
      return m.bench_unreadBlank({ n })
  }
}

/** how many of each came out, or how far whoever is still at it has come */
export function HintHead({
  hints,
  onNext,
  xstyle,
}: {
  hints: Hints
  /** goes to the next one that has to be looked at */
  onNext: () => void
  xstyle?: stylex.StyleXStyles
}) {
  const many = (tone: HintTone) => hints.tones.filter((one) => one === tone).length
  const [same, odd] = [many('same'), many('odd')]
  const working = hints.state === 'working'
  const said = same + odd > 0
  const far = piecesOf(hints.progress)
  // the pieces of a whole when there are too many to stand one by one
  const pieces =
    hints.tones.length <= PIECES
      ? hints.tones
      : hints.tones.toSorted((a, b) => a.localeCompare(b)).filter((_, n) => n % 2 === 0)
  return (
    <div data-testid="bench-hints-head" {...stylex.props(styles.footHead, xstyle)}>
      <Sparkle />
      <span {...stylex.props(styles.footName)}>{hints.name}</span>
      <span role="status" {...stylex.props(styles.footSays)}>
        {same > 0 && <span>{m.bench_hintSameMany({ count: same })}</span>}
        {odd > 0 && (
          <button type="button" onClick={onNext} {...stylex.props(styles.go, styles.footOdd)}>
            {m.bench_hintOddMany({ count: odd })}
          </button>
        )}
        {working ? (
          <>
            {!said && <span>{m.bench_hintWorking()}</span>}
            {far === null ? <Spinner /> : <Strip pieces={far} xstyle={styles.far(far.length)} />}
          </>
        ) : (
          <>
            {!said && <span>{m.bench_hintNothing()}</span>}
            <Ring size={18} pieces={said ? pieces.map((tone) => RING[tone]) : ['ahead']} />
          </>
        )}
      </span>
    </div>
  )
}

/** all of it in a line, and beneath it what is wrong with the material itself */
export function HintFoot({
  hints,
  papers,
  onShow,
  onNext,
  xstyle,
}: {
  hints: Hints
  papers: readonly Paper[]
  onShow: ShowSpots
  /** its line stands elsewhere where this is left out */
  onNext?: () => void
  xstyle?: stylex.StyleXStyles
}) {
  const working = hints.state === 'working'
  const said = hints.tones.some((tone) => tone !== 'unsaid')
  const number = (attachmentId: string) =>
    papers.find((paper) => paper.id === attachmentId)?.n ?? papers.length
  const line = (key: string, words: ReactNode) => (
    <p key={key} {...stylex.props(styles.footLine)}>
      {words}
    </p>
  )
  return (
    <section
      aria-label={hints.name}
      data-testid="bench-hints"
      data-state={hints.state}
      {...stylex.props(styles.foot, xstyle)}
    >
      {onNext !== undefined && <HintHead hints={hints} onNext={onNext} />}
      {hints.note !== null && line('note', hints.note)}
      {hints.notices.map((one, at) => (
        <p key={`${one.kind}:${String(at)}`} {...stylex.props(styles.footLine, styles.notice)}>
          {one.at.length === 0 ? (
            one.note
          ) : (
            <button
              type="button"
              title={m.bench_hintShow()}
              onClick={() => onShow(`notice:${String(at)}`, one.at, 'odd')}
              {...stylex.props(styles.go)}
            >
              {one.note}
            </button>
          )}
        </p>
      ))}
      {hints.unread.map((one) => line(one.attachmentId, unreadWord(one, number(one.attachmentId))))}
      {working && (hints.progress !== null || !said) && (
        <p {...stylex.props(styles.footLine, styles.doing)}>
          {hints.progress !== null && <span>{hints.progress.says}</span>}
          {!said && <span>{m.bench_hintGoesOn()}</span>}
        </p>
      )}
      {hints.state === 'failed'
        ? line('later', m.bench_hintLater())
        : (!working || said) && hints.caution !== null && line('caution', hints.caution)}
    </section>
  )
}
