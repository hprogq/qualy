import { useEffect, useRef, type RefObject } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { noAutofill } from '@qualy/ui/autofill'
import { Button } from '@qualy/ui/button'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { icon } from './controls.tsx'
import { shared } from './shared.styles.ts'
import type { Quiz } from './use-quiz.ts'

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
        {other && (
          <input
            {...noAutofill}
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
