'use client'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { CheckIcon } from 'lucide-react'
import { repliesOf, type Answer, type Answers, type Question } from './formula-assistant.ts'
import * as m from '#messages'

// What a candidate leaves for its author to say: something the model had to
// assume, or a reading it had to pick. Each says how the candidate handles
// it now, and is answered with a press - it may stand, or one of the other
// ways it could go - or in the author's own words. Only an answer that
// asks for something else goes back to the model.

const styles = stylex.create({
  list: { display: 'flex', flexDirection: 'column', gap: 10 },
  heading: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    margin: 0,
    fontSize: 12.5,
    fontWeight: 600,
  },
  count: {
    display: 'inline-flex',
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingInline: 5,
    borderRadius: '9999px',
    backgroundColor: tokens.surfaceMuted,
    fontSize: 11,
    fontWeight: 400,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.surfaceMutedForeground,
  },
  question: {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
    paddingBlock: 10,
    paddingInline: 12,
    borderRadius: tokens.radiusMd,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
    backgroundColor: tokens.surface,
  },
  about: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 500 },
  // where a question stands, before its name: a dot while nothing is said of it, a tick once it is
  mark: {
    display: 'inline-flex',
    width: 12,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    color: tokens.mutedForeground,
  },
  openDot: {
    width: 6,
    height: 6,
    borderRadius: '9999px',
    backgroundColor: tokens.warning,
  },
  kind: { flexShrink: 0, fontSize: 11, fontWeight: 400, color: tokens.mutedForeground },
  detail: { margin: 0, fontSize: 12.5, lineHeight: 1.6, color: tokens.surfaceMutedForeground },
  quiet: { margin: 0, fontSize: 12, color: tokens.mutedForeground },
  ways: { display: 'flex', flexWrap: 'wrap', gap: 6, paddingTop: 2 },
  send: { display: 'flex', justifyContent: 'flex-end' },
})

/** one way a question may be answered, pressed like the decisions on an example */
function Way({
  chosen,
  onChoose,
  children,
}: {
  readonly chosen: boolean
  readonly onChoose: () => void
  readonly children: string
}) {
  return (
    <Button
      size="xs"
      variant={chosen ? 'default' : 'outline'}
      aria-pressed={chosen}
      data-testid="assistant-way"
      onClick={onChoose}
    >
      {children}
    </Button>
  )
}

export function FormulaAssistantQuestions({
  questions,
  answers,
  held,
  sending,
  onAnswer,
  onSend,
}: {
  readonly questions: readonly Question[]
  readonly answers: Answers
  /** why they cannot be answered now, in words; null when they can */
  readonly held: string | null
  readonly sending: boolean
  readonly onAnswer: (about: string, answer: Answer) => void
  /** goes on from the candidate with what was answered */
  readonly onSend: () => void
}) {
  if (questions.length === 0) return null
  const open = questions.filter((one) => answers[one.about] === undefined).length
  const replies = repliesOf(questions, answers)
  return (
    <section {...stylex.props(styles.list)} data-testid="assistant-questions" data-open={open}>
      <h3 {...stylex.props(styles.heading)}>
        {m.formula_questions()}
        {open === 0 ? null : <span {...stylex.props(styles.count)}>{open}</span>}
      </h3>
      {questions.map((one) => {
        const answer = answers[one.about]
        return (
          <div
            key={one.about}
            data-testid="assistant-question"
            data-answered={answer?.kind ?? ''}
            {...stylex.props(styles.question)}
          >
            <span {...stylex.props(styles.about)}>
              {held !== null ? null : (
                <span aria-hidden {...stylex.props(styles.mark)}>
                  {answer === undefined ? (
                    <span {...stylex.props(styles.openDot)} />
                  ) : (
                    <CheckIcon size={12} />
                  )}
                </span>
              )}
              <span>{one.about}</span>
              <span {...stylex.props(styles.kind)}>
                {(one.kind === 'assumption' ? m.formula_assumption : m.formula_ambiguity)()}
              </span>
            </span>
            <p {...stylex.props(styles.detail)}>{one.detail}</p>
            {held !== null ? null : (
              <>
                <div {...stylex.props(styles.ways)}>
                  <Way
                    chosen={answer?.kind === 'keep'}
                    onChoose={() => onAnswer(one.about, { kind: 'keep' })}
                  >
                    {m.formula_keepAsIs()}
                  </Way>
                  {one.options.map((option) => (
                    <Way
                      key={option}
                      chosen={answer?.kind === 'option' && answer.text === option}
                      onChoose={() => onAnswer(one.about, { kind: 'option', text: option })}
                    >
                      {option}
                    </Way>
                  ))}
                  <Way
                    chosen={answer?.kind === 'other'}
                    onChoose={() =>
                      onAnswer(one.about, {
                        kind: 'other',
                        text: answer?.kind === 'other' ? answer.text : '',
                      })
                    }
                  >
                    {m.formula_other()}
                  </Way>
                </div>
                {answer?.kind === 'other' ? (
                  <Input
                    autoFocus
                    aria-label={`${m.formula_otherPlaceholder()}：${one.about}`}
                    placeholder={m.formula_otherPlaceholder()}
                    maxLength={500}
                    value={answer.text}
                    onChange={(event) =>
                      onAnswer(one.about, { kind: 'other', text: event.currentTarget.value })
                    }
                  />
                ) : null}
              </>
            )}
          </div>
        )
      })}
      {held !== null ? (
        <p {...stylex.props(styles.quiet)}>{held}</p>
      ) : (
        <div {...stylex.props(styles.send)}>
          <Button
            size="sm"
            data-testid="assistant-answer"
            disabled={sending || replies.length === 0}
            onClick={onSend}
          >
            {m.formula_answer()}
          </Button>
        </div>
      )}
    </section>
  )
}
