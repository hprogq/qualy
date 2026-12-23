import { useEffect, useRef, useState, type RefObject } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { Answer, Work } from '../api.ts'
import { icon } from './controls.tsx'
import { shared } from './shared.styles.ts'

const s = stylex.create({
  ownAnswer: {
    display: 'block',
    width: 'calc(100% - 36px)',
    height: 32,
    marginInlineStart: 36,
    marginTop: 2,
    paddingInline: 10,
    borderRadius: 8,
    borderWidth: 0,
    outlineStyle: 'none',
    boxShadow: {
      default: `inset 0 0 0 1px ${t.border}`,
      ':focus': `inset 0 0 0 1px ${t.foreground}`,
    },
    backgroundColor: t.input,
    color: t.foreground,
    font: 'inherit',
    fontSize: 13,
  },
  quizHead: { gap: 0, minHeight: 28, marginBottom: 4 },
  quizQuestion: {
    display: 'block',
    paddingInline: 6,
    paddingBottom: 6,
    fontSize: 13,
    fontWeight: 600,
    lineHeight: 1.5,
  },
  skipKey: { color: t.mutedForeground, fontSize: 12.5 },
  count: {
    minWidth: 28,
    textAlign: 'center',
    fontSize: 12,
    color: t.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  choices: { display: 'flex', flexDirection: 'column', gap: 2 },
  choice: {
    width: '100%',
    alignItems: 'flex-start',
    gap: 10,
    paddingBlock: 6,
    paddingInline: 6,
    borderWidth: 0,
    borderRadius: 8,
    backgroundColor: { default: 'transparent', ':hover': t.hoverSurface },
    color: t.foreground,
    font: 'inherit',
    fontSize: 13,
    lineHeight: 1.55,
    textAlign: 'start',
    cursor: { default: 'pointer', ':disabled': 'default' },
  },
  chosen: { backgroundColor: { default: t.selectedSurface, ':hover': t.selectedSurface } },
  key: {
    display: 'grid',
    placeItems: 'center',
    flexShrink: 0,
    width: 20,
    height: 20,
    borderRadius: 6,
    fontSize: 11,
    fontWeight: 600,
    lineHeight: 1,
    color: t.mutedForeground,
    boxShadow: `inset 0 0 0 1px ${t.border}`,
  },
  keyOn: { color: t.background, backgroundColor: t.foreground, boxShadow: 'none' },
})

type Reply = (typeof Answer.Type)['answers'][number]
// How the reader answers one question: an option or their own words under
// Other, and a note beside either, written in the input below.
type Pick = { readonly option?: number; readonly other?: string; readonly note?: string }
const answerOf = (callId: string, pick: Pick | undefined): Reply => {
  const own = pick?.option === undefined
  const text = [own ? pick?.other?.trim() : '', pick?.note?.trim()].filter(Boolean).join('\n')
  return { callId, ...(own ? {} : { option: pick.option }), ...(text ? { text } : {}) }
}
const answered = (pick: Pick | undefined, allowText: boolean) =>
  pick?.option !== undefined ||
  (allowText && !!(pick?.other?.trim() || (pick?.other === undefined && pick?.note?.trim())))

/** what the reader has answered so far, and the question in front of them */
export function useQuiz(pending: Work['pending']) {
  const [index, move] = useState(0)
  const [answers, reply] = useState<Record<string, Pick>>({})
  const position = Math.min(index, pending.length - 1)
  const question = pending[position]
  const selected = question && answers[question.callId]
  // An option or Other, with whatever note was written beside it; the same
  // one again takes it back. An option moves on to the next open question.
  const pick = (change: (was: Pick) => Pick) => {
    if (!question) return
    reply((old) => ({ ...old, [question.callId]: change(old[question.callId] ?? {}) }))
  }
  const choose = (option: number) => {
    if (!question) return
    const taken = selected?.option === option
    pick(({ note }) => ({ ...(taken ? {} : { option }), ...(note ? { note } : {}) }))
    if (taken) return
    const next = pending.findIndex((p, i) => i > position && !answers[p.callId])
    if (next >= 0) move(next)
  }
  const other = selected?.other !== undefined
  const chooseOther = () =>
    pick(({ note, other: was }) => ({
      ...(was === undefined ? { other: '' } : {}),
      ...(note ? { note } : {}),
    }))
  const note = (words: string) =>
    pick(({ note: _, ...rest }) => ({ ...rest, ...(words ? { note: words } : {}) }))
  return {
    position,
    count: pending.length,
    question,
    selected,
    other,
    last: position === pending.length - 1,
    move,
    pick,
    choose,
    chooseOther,
    note,
    /** something has been answered already, which leaving would lose */
    touched: Object.keys(answers).length > 0,
    /** what has been written, to tell whether it has been touched since */
    content: JSON.stringify(answers),
    canAdvance: !!question && answered(selected, question.allowText),
    valid: pending.every((p) => answered(answers[p.callId], p.allowText)),
    replies: () => pending.map((p) => answerOf(p.callId, answers[p.callId])),
    reset: () => {
      reply({})
      move(0)
    },
  }
}
export type Quiz = ReturnType<typeof useQuiz>

// The questions, one at a time, on top of the composer.
export function Questions({
  quiz,
  locked,
  onSkip,
  input,
}: {
  quiz: Quiz
  locked: boolean
  onSkip: () => void
  /** the composer's own, where the last question leads */
  input: RefObject<HTMLTextAreaElement | null>
}) {
  const { position, count, question, selected, other, last, move, pick, choose, chooseOther } = quiz
  const own = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (other) own.current?.focus()
  }, [other, position])
  if (!question) return null
  return (
    <div data-testid="assistant-questions">
      <div {...stylex.props(shared.row, s.quizHead)}>
        {icon(
          m.previous(),
          <ChevronLeftIcon size={16} />,
          () => move(position - 1),
          position === 0 || locked,
        )}
        <span {...stylex.props(s.count)}>
          {position + 1}/{count}
        </span>
        {icon(m.next(), <ChevronRightIcon size={16} />, () => move(position + 1), last || locked)}
        <span {...stylex.props(shared.grow)} />
        <Button
          size="sm"
          variant="ghost"
          aria-label={m.skip()}
          title={m.skip()}
          disabled={locked}
          {...stylex.props(s.skipKey)}
          onClick={onSkip}
        >
          {m.skipShort()}
        </Button>
      </div>
      <strong id={`${question.callId}-q`} {...stylex.props(s.quizQuestion)}>
        {question.question}
      </strong>
      <div role="radiogroup" aria-labelledby={`${question.callId}-q`} {...stylex.props(s.choices)}>
        {question.options.map((option, i) => {
          const on = selected?.option === i
          return (
            <button
              key={i}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={locked}
              {...stylex.props(shared.row, s.choice, on && s.chosen)}
              onClick={() => choose(i)}
            >
              <span aria-hidden {...stylex.props(s.key, on && s.keyOn)}>
                {i + 1}
              </span>
              <span {...stylex.props(shared.grow)}>{option}</span>
            </button>
          )
        })}
        {question.allowText && (
          <button
            type="button"
            role="radio"
            aria-checked={other}
            disabled={locked}
            {...stylex.props(shared.row, s.choice, other && s.chosen)}
            onClick={chooseOther}
          >
            <span aria-hidden {...stylex.props(s.key, other && s.keyOn)}>
              {question.options.length + 1}
            </span>
            <span {...stylex.props(shared.grow)}>{m.custom()}</span>
          </button>
        )}
        {other && (
          <input
            ref={own}
            aria-label={m.custom()}
            placeholder={m.answerOwn()}
            maxLength={2000}
            disabled={locked}
            value={selected?.other ?? ''}
            {...stylex.props(s.ownAnswer)}
            onChange={(e) => {
              const words = e.currentTarget.value
              pick((was) => ({ ...was, other: words }))
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
              e.preventDefault()
              if (!last) move(position + 1)
              else input.current?.focus()
            }}
          />
        )}
      </div>
    </div>
  )
}
