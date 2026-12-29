import { useContext, useLayoutEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon, SparkleIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { generated } from '@qualy/ui/generated'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { LOOKS_LIKE_A_DOCUMENT } from '../../entry/model.ts'
import { useAttachmentDescriptor } from '../../entry/use-attachment-descriptor.ts'
import { Crop } from './Crop.tsx'
import type { AnswerHint, FieldHint, HintSpot, HintTone } from './hints.ts'
import { toneOf } from './hints.ts'
import { PapersHere } from './papers.ts'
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
  // ---- the whole of it, beside its column ----
  window: { gap: 12, padding: '14px 16px', borderRadius: 13, fontSize: 14, lineHeight: '22px' },
  windowLead: { margin: 0, fontSize: 14, lineHeight: '22px', fontWeight: 600 },
  windowSays: {
    margin: 0,
    marginBlockStart: 6,
    maxHeight: 220,
    overflowY: 'auto',
    fontSize: 13.5,
    lineHeight: '22px',
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
    whiteSpace: 'pre-line',
  },
  windowAlone: { marginBlockStart: 0, color: tokens.foreground },
  windowFoot: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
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
export function HintMark({
  tone,
  waits = false,
  says,
}: {
  tone: HintTone | undefined
  waits?: boolean
  /** what it means to whoever cannot see it, where it is not said of an answer */
  says?: string
}) {
  if (tone === undefined || tone === 'unsaid')
    return waits ? (
      <span role="img" aria-label={m.bench_hintWorking()} {...stylex.props(styles.mark)}>
        <span {...stylex.props(styles.waits)} />
      </span>
    ) : null
  const word = says ?? TONE_WORD[tone]()
  return (
    <span role="img" aria-label={word} title={word} data-hint={tone} {...stylex.props(styles.mark)}>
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

/** the whole of a sentence, and the place in the material it speaks of */
function NoteWindow({
  lead,
  rest,
  spots,
  tone,
  onGo,
}: Omit<Said, 'onGo'> & { onGo: (() => void) | undefined }) {
  const papers = useContext(PapersHere)
  const [first] = spots
  const paper = papers.find(({ id }) => id === first?.attachmentId)
  const { metadata } = useAttachmentDescriptor(first?.attachmentId ?? '')
  const paged = metadata !== undefined && LOOKS_LIKE_A_DOCUMENT.has(metadata.declaredMime)
  return (
    <>
      <div>
        {lead !== null && <h4 {...stylex.props(styles.windowLead)}>{lead}</h4>}
        {rest !== null && (
          <p {...stylex.props(styles.windowSays, lead === null && styles.windowAlone)}>{rest}</p>
        )}
      </div>
      {first !== undefined && <Crop spots={spots} tone={tone} tall={92} line={26} />}
      {onGo !== undefined && (
        <div {...stylex.props(styles.windowFoot)}>
          <span>
            {paper !== undefined && m.bench_paperAt({ n: paper.n, page: paged ? first!.page : 0 })}
          </span>
          <Button variant="outline" size="sm" onClick={onGo}>
            {m.bench_hintShow()}
          </Button>
        </div>
      )}
    </>
  )
}

interface Said {
  /** what came of it */
  readonly lead: string | null
  /** and what the material has to say, word for word */
  readonly rest: string | null
  /** where it stands in the material */
  readonly spots: readonly HintSpot[]
  readonly tone: HintTone
  readonly onGo: () => void
}

/**
 * A sentence of a hint, its first words the ones that matter; pressed, it
 * shows where it stands. Two lines of it are seen. Where there is more, the
 * rest of it is a press away: in the hand it unfolds where it is, and on a
 * desk it comes out beside its column, with the place it speaks of.
 */
function Note({ lead, rest, spots, tone, onGo }: Said) {
  const hand = useIsMobile()
  const [whole, setWhole] = useState(false)
  const [text, setText] = useState<HTMLSpanElement | null>(null)
  const [more, setMore] = useState(false)
  const unfolded = hand && whole
  useLayoutEffect(() => {
    if (text === null || unfolded) return
    const look = () => setMore(text.scrollHeight > text.clientHeight + 1)
    look()
    const watched = new ResizeObserver(look)
    watched.observe(text)
    return () => watched.disconnect()
  }, [text, unfolded, lead, rest])
  const goes = spots.length > 0
  const says = (
    <span ref={setText} {...stylex.props(styles.note, !unfolded && styles.folded)}>
      {lead !== null && <b {...stylex.props(styles.lead)}>{lead}</b>}
      {lead !== null && rest !== null && ' '}
      {rest}
    </span>
  )
  return (
    <div {...stylex.props(styles.held)}>
      {goes ? (
        <button
          type="button"
          title={m.bench_hintShow()}
          onClick={onGo}
          {...stylex.props(styles.go)}
        >
          {says}
        </button>
      ) : (
        says
      )}
      {!more && !unfolded ? null : hand ? (
        <button
          type="button"
          aria-expanded={whole}
          onClick={() => setWhole(!whole)}
          {...stylex.props(styles.more, !whole && styles.moreOver)}
        >
          {(whole ? m.bench_foldRule : m.bench_wholeRule)()}
        </button>
      ) : (
        <Popover open={whole} onOpenChange={setWhole}>
          <PopoverTrigger asChild>
            <button type="button" {...stylex.props(styles.more, styles.moreOver)}>
              {m.bench_wholeRule()}
            </button>
          </PopoverTrigger>
          <PopoverContent
            side="right"
            align="start"
            // clear of the column it stands in, over the material
            sideOffset={37}
            width={408}
            fitViewport
            aria-label={lead ?? m.bench_hintWhole()}
            xstyle={styles.window}
          >
            <NoteWindow
              lead={lead}
              rest={rest}
              spots={spots}
              tone={tone}
              onGo={
                goes
                  ? () => {
                      setWhole(false)
                      onGo()
                    }
                  : undefined
              }
            />
          </PopoverContent>
        </Popover>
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
  const own = { spots: hint.at, tone, onGo: () => onShow(hint.field, hint.at, tone) }
  if (tone === 'unsaid')
    return hint.note === null ? null : <Note lead={null} rest={hint.note} {...own} />
  const [lead, rest] =
    hint.note === null
      ? [hint.found === null ? null : m.bench_hintFound({ words: hint.found }), null]
      : [hint.note, hint.found]
  return lead === null ? null : <Note lead={lead} rest={rest} {...own} />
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
        spots={hint.at}
        tone={tone}
        onGo={() => onShow(hint.wordId, hint.at, tone)}
      />
    </div>
  )
}
