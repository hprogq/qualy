import { useLayoutEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon, SparkleIcon } from 'lucide-react'
import { generated } from '@qualy/ui/generated'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { AnswerHint, FieldHint, HintSpot, HintTone } from './hints.ts'
import { toneOf } from './hints.ts'
import * as m from '#messages'

// The hints of whoever looked at the material before, drawn: a small mark
// beside what it is about, and under it what the material has to say, where
// that is not what was filed. What agrees is a mark and no words.

/** shows places in the material; which mark asked is what lights up with them */
export type ShowSpots = (key: string, spots: readonly HintSpot[], tone: HintTone) => void

const styles = stylex.create({
  mark: {
    display: 'grid',
    flexShrink: 0,
    width: 16,
    height: { default: 22, [breakpoints.phone]: 24 },
    placeItems: 'center',
  },
  glyph: { width: 15, height: 15, strokeWidth: 2.2, color: tokens.successForeground },
  due: { width: 8, height: 8, borderRadius: 2, backgroundColor: tokens.warning },
  waits: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 12%, transparent)`,
  },
  sparkle: { width: 14, height: 14, flexShrink: 0 },
  // ---- what the material says ----
  note: {
    minWidth: 0,
    margin: 0,
    fontSize: { default: 13, [breakpoints.phone]: 14.5 },
    lineHeight: { default: '21px', [breakpoints.phone]: '22px' },
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
  },
  folded: {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 2,
    overflow: 'hidden',
  },
  lead: { fontWeight: 600, color: tokens.warningForeground },
  go: {
    position: 'relative',
    display: 'block',
    width: '100%',
    padding: 0,
    fontSize: 'inherit',
    lineHeight: 'inherit',
    textAlign: 'start',
    color: 'inherit',
    borderRadius: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
    // two lines of small letters, and as large as a finger to whoever reaches for them
    '::after': {
      content: '""',
      position: 'absolute',
      insetInline: -4,
      insetBlock: { default: -3, [breakpoints.phone]: -9 },
    },
  },
  held: { position: 'relative', minWidth: 0 },
  // at the end of the second line, over what is left of it
  moreOver: {
    position: 'absolute',
    insetBlockEnd: 0,
    insetInlineEnd: 0,
    paddingInlineStart: 28,
    backgroundImage: `linear-gradient(to right, transparent, var(--line-ground, ${tokens.surface}) 24px)`,
  },
  more: {
    zIndex: 1,
    padding: 0,
    fontSize: { default: 13, [breakpoints.phone]: 14.5 },
    lineHeight: '21px',
    color: tokens.foreground,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)`,
    textUnderlineOffset: 3,
    cursor: 'pointer',
  },
  answer: { display: 'flex', alignItems: 'flex-start', gap: 5, marginBlockStart: 2 },
})

const TONE_WORD: Readonly<Record<HintTone, () => string>> = {
  same: m.bench_hintSame,
  odd: m.bench_hintOdd,
  unsaid: m.bench_hintUnsaid,
}

/**
 * How one thing came out: a check, or a square for what has to be looked at.
 * Where the material says nothing there is nothing to see, and a point stands
 * there only while somebody is still at it.
 */
export function HintMark({ tone, waits = false }: { tone: HintTone | undefined; waits?: boolean }) {
  if (tone === undefined || tone === 'unsaid')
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
      {...stylex.props(styles.mark)}
    >
      {tone === 'same' ? (
        <CheckIcon aria-hidden {...stylex.props(styles.glyph)} />
      ) : (
        <span aria-hidden {...stylex.props(styles.due)} />
      )}
    </span>
  )
}

export function Sparkle() {
  return <SparkleIcon aria-hidden {...stylex.props(generated.mark, styles.sparkle)} />
}

/**
 * A sentence of a hint, its first words the ones that matter; pressed, it
 * shows where it stands. Two lines of it are seen, and the rest is a press
 * away where there is more.
 */
function Note({
  lead,
  rest,
  onGo,
}: {
  /** what came of it */
  lead: string | null
  /** and what the material has to say, word for word */
  rest: string | null
  onGo: (() => void) | undefined
}) {
  const [whole, setWhole] = useState(false)
  const [text, setText] = useState<HTMLSpanElement | null>(null)
  const [more, setMore] = useState(false)
  useLayoutEffect(() => {
    if (text === null || whole) return
    const look = () => setMore(text.scrollHeight > text.clientHeight + 1)
    look()
    const watched = new ResizeObserver(look)
    watched.observe(text)
    return () => watched.disconnect()
  }, [text, whole, lead, rest])
  const says = (
    <span ref={setText} {...stylex.props(styles.note, !whole && styles.folded)}>
      {lead !== null && <b {...stylex.props(styles.lead)}>{lead}</b>}
      {lead !== null && rest !== null && ' '}
      {rest}
    </span>
  )
  return (
    <div {...stylex.props(styles.held)}>
      {onGo === undefined ? (
        says
      ) : (
        <button
          type="button"
          title={m.bench_hintShow()}
          onClick={onGo}
          {...stylex.props(styles.go)}
        >
          {says}
        </button>
      )}
      {(more || whole) && (
        <button
          type="button"
          aria-expanded={whole}
          onClick={() => setWhole(!whole)}
          {...stylex.props(styles.more, !whole && styles.moreOver)}
        >
          {(whole ? m.bench_foldRule : m.bench_wholeRule)()}
        </button>
      )}
    </div>
  )
}

/**
 * What the material has instead of what was filed. A field that agrees with
 * it says nothing, and one the material is silent about only why.
 */
export function FieldNote({ hint, onShow }: { hint: FieldHint; onShow: ShowSpots }) {
  const tone = toneOf(hint.says)
  if (tone === 'same') return null
  const go = hint.at.length === 0 ? undefined : () => onShow(hint.field, hint.at, tone)
  if (tone === 'unsaid')
    return hint.note === null ? null : <Note lead={null} rest={hint.note} onGo={go} />
  const [lead, rest] =
    hint.note === null
      ? [hint.found === null ? null : m.bench_hintFound({ words: hint.found }), null]
      : [hint.note, hint.found]
  return lead === null ? null : <Note lead={lead} rest={rest} onGo={go} />
}

/** whether something that is said beside it is worth a line of its own */
export const saysMore = (hint: FieldHint | undefined): boolean =>
  hint !== undefined &&
  toneOf(hint.says) !== 'same' &&
  (hint.note !== null || (hint.says === 'differs' && hint.found !== null))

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
  const tone = ANSWER_TONE[hint.says]
  const words = ANSWER_WORD[hint.says]()
  const says = hint.note === '' ? words : `${words}${m.queue_colon()}${hint.note}`
  return (
    <div data-answer={hint.says} {...stylex.props(styles.answer)}>
      <Sparkle />
      <Note
        lead={tone === 'odd' ? says : null}
        rest={tone === 'odd' ? null : says}
        onGo={hint.at.length === 0 ? undefined : () => onShow(hint.wordId, hint.at, tone)}
      />
    </div>
  )
}
