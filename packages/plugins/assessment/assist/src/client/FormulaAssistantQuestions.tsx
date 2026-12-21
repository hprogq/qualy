'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CheckIcon,
} from 'lucide-react'
import { REPLY_MOST } from '../formula-limits.ts'
import type { Answer, Answers, OpenQuestion } from './formula-assistant.ts'
import * as m from '#messages'

const styles = stylex.create({
  dock: {
    flexShrink: 0,
    display: 'flex',
    flexDirection: 'column',
    minHeight: 0,
    maxHeight: '48%',
    marginInline: 14,
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.surfaceInset,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
    fontSize: 12.5,
    lineHeight: 1.5,
  },
  head: { display: 'flex', alignItems: 'center', flexShrink: 0, padding: 4, gap: 3 },
  title: {
    minWidth: 0,
    flexGrow: 1,
    display: 'flex',
    alignItems: 'center',
    gap: 5,
    font: 'inherit',
    color: 'inherit',
    fontWeight: 600,
    paddingInline: 6,
    borderWidth: 0,
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'start',
  },
  cut: { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  muted: { color: tokens.mutedForeground, margin: 0, whiteSpace: 'nowrap', fontSize: 12 },
  body: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    minHeight: 0,
    gap: 6,
    paddingInline: 10,
    paddingBottom: 10,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    overflowWrap: 'anywhere',
  },
  detail: { margin: 0, color: tokens.surfaceMutedForeground },
  review: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 3,
    borderWidth: 0,
    borderRadius: 6,
    textAlign: 'start',
    font: 'inherit',
    color: 'inherit',
    padding: 6,
    overflowWrap: 'anywhere',
    minWidth: 0,
    cursor: 'pointer',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
  },
  sub: { color: tokens.mutedForeground, fontSize: 12, whiteSpace: 'pre-wrap' },
  options: { display: 'flex', flexWrap: 'wrap', gap: 4 },
  way: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    font: 'inherit',
    textAlign: 'start',
    cursor: 'pointer',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    borderRadius: 6,
    paddingBlock: 5,
    paddingInline: 8,
    borderWidth: 0,
    color: 'inherit',
  },
  active: { backgroundColor: tokens.selectedSurface, fontWeight: 600 },
  mark: {
    flexShrink: 0,
    width: 14,
    height: 14,
    borderRadius: '50%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  checked: { color: tokens.background, backgroundColor: tokens.foreground },
  note: {
    font: 'inherit',
    color: 'inherit',
    backgroundColor: tokens.surfaceMuted,
    padding: 8,
    width: '100%',
    minWidth: 0,
    resize: 'none',
    fieldSizing: 'content',
    maxHeight: 88,
    borderWidth: 0,
    borderRadius: 6,
    '::placeholder': { color: tokens.mutedForeground },
  },
})

/** One independent note per question. Only the composer sends answers. */
export function FormulaAssistantQuestions({
  questions,
  general,
  answers,
  count,
  disabled,
  onAnswer,
}: {
  readonly questions: readonly OpenQuestion[]
  readonly general: string
  readonly answers: Answers
  readonly count: number
  readonly disabled: boolean
  readonly onAnswer: (id: string, next: Answer) => void
}) {
  const [all, setAll] = useState(false)
  const [selected, setSelected] = useState<string>()
  const [collapsed, setCollapsed] = useState(false)
  const index = Math.max(
    0,
    questions.findIndex((one) => one.id === selected),
  )
  const question = questions[index]
  if (question === undefined) return null
  const answer = answers[question.id]
  const note = answer?.note ?? ''
  const step = (by: number) => {
    setAll(false)
    setSelected(questions[index + by]?.id)
    setCollapsed(false)
  }
  return (
    <div
      data-testid="assistant-questions"
      data-open={questions.length - count}
      {...stylex.props(styles.dock)}
    >
      <div {...stylex.props(styles.head)}>
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
          {...stylex.props(styles.title)}
        >
          {collapsed ? (
            <ChevronUpIcon size={14} aria-hidden />
          ) : (
            <ChevronDownIcon size={14} aria-hidden />
          )}
          <span {...stylex.props(styles.cut)}>
            {collapsed || all ? m.formula_questions() : question.about}
          </span>
        </button>
        {questions.length > 1 ? (
          <Button
            variant="ghost"
            size="xs"
            data-testid="assistant-overview"
            aria-expanded={!collapsed && all}
            onClick={() => {
              setAll(collapsed || !all)
              setCollapsed(false)
            }}
          >
            {(all && !collapsed ? m.formula_singleQuestion : m.formula_allQuestions)()}
          </Button>
        ) : null}
        {questions.length > 1 && (!all || collapsed) ? (
          <>
            <Button
              data-testid="assistant-prev"
              variant="ghost"
              size="icon-sm"
              aria-label={m.formula_previousQuestion()}
              disabled={index === 0}
              onClick={() => step(-1)}
            >
              <ChevronLeftIcon aria-hidden />
            </Button>
            <span aria-live="polite" {...stylex.props(styles.muted)}>
              {index + 1} / {questions.length}
            </span>
            <Button
              data-testid="assistant-next"
              variant="ghost"
              size="icon-sm"
              aria-label={m.formula_nextQuestion()}
              disabled={index === questions.length - 1}
              onClick={() => step(1)}
            >
              <ChevronRightIcon aria-hidden />
            </Button>
          </>
        ) : null}
      </div>
      {collapsed ? null : all ? (
        <div {...stylex.props(styles.body)} data-testid="assistant-all-questions">
          {questions.map((one, at) => {
            const answer = answers[one.id]
            const words = [
              answer?.keep ? m.formula_keepAsIs() : answer?.choice,
              answer?.note?.trim(),
            ]
              .filter(Boolean)
              .join('\n')
            return (
              <button
                type="button"
                key={one.id}
                data-testid="assistant-preview"
                onClick={() => step(at - index)}
                {...stylex.props(styles.review)}
              >
                <strong>{one.about}</strong>
                <span {...stylex.props(styles.sub)}>{one.detail}</span>
                <span {...stylex.props(styles.sub)}>{words || m.formula_notSending()}</span>
              </button>
            )
          })}
          {general.trim() ? (
            <div>
              <strong>{m.formula_general()}</strong>
              <div {...stylex.props(styles.sub)}>{general}</div>
            </div>
          ) : null}
        </div>
      ) : (
        <div key={question.id} data-testid="assistant-question" {...stylex.props(styles.body)}>
          <p {...stylex.props(styles.detail)}>{question.detail}</p>
          <div {...stylex.props(styles.options)}>
            {[null, ...question.options].map((choice, at) => {
              const active = choice === null ? answer?.keep === true : answer?.choice === choice
              return (
                <button
                  key={at}
                  type="button"
                  aria-pressed={active}
                  disabled={disabled}
                  data-testid="assistant-way"
                  {...stylex.props(styles.way, active && styles.active)}
                  onClick={() =>
                    onAnswer(question.id, {
                      note,
                      ...(active ? {} : choice === null ? { keep: true } : { choice }),
                    })
                  }
                >
                  <span {...stylex.props(styles.mark, active && styles.checked)}>
                    {active ? <CheckIcon aria-hidden size={11} /> : null}
                  </span>
                  {choice ?? m.formula_keepAsIs()}
                </button>
              )
            })}
          </div>
          <textarea
            rows={1}
            maxLength={REPLY_MOST - Math.max(0, ...question.options.map((option) => option.length))}
            aria-label={m.formula_questionNote({ about: question.about })}
            placeholder={m.formula_otherPlaceholder()}
            value={note}
            disabled={disabled}
            data-testid="assistant-note"
            onChange={(event) =>
              onAnswer(question.id, { ...answer, note: event.currentTarget.value })
            }
            {...stylex.props(styles.note)}
          />
        </div>
      )}
    </div>
  )
}
