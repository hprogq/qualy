import { useEffect, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { noAutofill } from '@qualy/ui/autofill'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { IconAct } from './controls.tsx'
import { shared } from './shared.styles.ts'
import { useTalk } from './talk.ts'

const HAIR = `inset 0 0 0 1px ${t.border}`
const s = stylex.create({
  asked: { paddingBlock: '13px 8px', paddingInline: 8 },
  head: { display: 'flex', alignItems: 'flex-start', gap: 8, padding: '0 4px 8px 8px' },
  question: {
    minWidth: 0,
    margin: 0,
    flexGrow: 1,
    fontSize: 15,
    lineHeight: '24px',
    fontWeight: 600,
    textWrap: 'var(--q-tidy-wrap)',
  },
  pages: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    margin: '-2px -2px 0 0',
    fontSize: 12.5,
    color: t.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  option: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: { default: 40, [breakpoints.phone]: 46 },
    alignItems: 'center',
    gap: 11,
    margin: 0,
    paddingBlock: 8,
    paddingInline: 9,
    borderWidth: 0,
    borderRadius: 9,
    color: t.foreground,
    font: 'inherit',
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': t.hoverSurface },
    cursor: { default: 'pointer', ':disabled': 'default' },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${t.focusRing}` },
  },
  // the whole line is the key, until there is something to be written in it
  whole: {
    display: 'flex',
    flexGrow: { default: 1, ':has(+ input)': 0 },
    alignItems: 'center',
    gap: 11,
    margin: 0,
    padding: 0,
    borderWidth: 0,
    color: 'inherit',
    font: 'inherit',
    textAlign: 'start',
    backgroundColor: 'transparent',
    cursor: { default: 'pointer', ':disabled': 'default' },
  },
  chosen: {
    fontWeight: 500,
    backgroundColor: {
      default: `color-mix(in oklab, ${t.foreground} 6%, transparent)`,
      ':hover': `color-mix(in oklab, ${t.foreground} 6%, transparent)`,
    },
  },
  number: {
    display: 'grid',
    width: { default: 21, [breakpoints.phone]: 22 },
    height: { default: 21, [breakpoints.phone]: 22 },
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: 6,
    fontSize: 12,
    fontWeight: 400,
    fontVariantNumeric: 'tabular-nums',
    color: t.mutedForeground,
    backgroundColor: t.surface,
    boxShadow: HAIR,
  },
  numberOn: { color: t.primaryForeground, backgroundColor: t.primary, boxShadow: 'none' },
  own: {
    minWidth: 0,
    flexGrow: 1,
    height: { default: 30, [breakpoints.phone]: 34 },
    marginBlock: -4,
    paddingInline: 10,
    borderWidth: 0,
    borderRadius: 8,
    outline: 'none',
    color: t.foreground,
    font: 'inherit',
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    fontWeight: 400,
    backgroundColor: t.surface,
    boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${t.foreground} 40%, transparent)`,
  },
})

/** the questions, one at a time, on top of what is written */
export function Questions() {
  const { quiz, locked, input } = useTalk()
  const { position, count, question, selected, other, last, move, pick, choose, chooseOther } = quiz
  const own = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (other) own.current?.focus()
  }, [other, position])
  if (!question) return null
  const name = `${question.callId}-q`
  return (
    <div data-testid="assistant-questions" {...stylex.props(s.asked)}>
      <div {...stylex.props(s.head)}>
        <p id={name} {...stylex.props(s.question)}>
          {question.question}
        </p>
        {count > 1 && (
          <span {...stylex.props(s.pages)}>
            <IconAct
              small
              label={m.previous()}
              disabled={position === 0 || locked}
              onPress={() => move(position - 1)}
            >
              <ChevronLeftIcon size={16} />
            </IconAct>
            {m.position({ at: position + 1, count })}
            <IconAct
              small
              label={m.next()}
              disabled={last || locked}
              onPress={() => move(position + 1)}
            >
              <ChevronRightIcon size={16} />
            </IconAct>
          </span>
        )}
      </div>
      <div role="radiogroup" aria-labelledby={name}>
        {question.options.map((option, i) => {
          const on = selected?.option === i
          return (
            <button
              key={i}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={locked}
              {...stylex.props(s.option, on && s.chosen)}
              onClick={() => choose(i)}
            >
              <span aria-hidden {...stylex.props(s.number, on && s.numberOn)}>
                {on ? <CheckIcon size={13} /> : i + 1}
              </span>
              <span {...stylex.props(shared.grow)}>{option}</span>
            </button>
          )
        })}
        <div {...stylex.props(s.option, other && s.chosen)}>
          <button
            type="button"
            role="radio"
            aria-checked={other}
            aria-label={m.custom()}
            disabled={locked}
            {...stylex.props(s.whole)}
            onClick={chooseOther}
          >
            <span aria-hidden {...stylex.props(s.number, other && s.numberOn)}>
              {other ? <CheckIcon size={13} /> : question.options.length + 1}
            </span>
            {!other && <span>{m.custom()}</span>}
          </button>
          {other && (
            <input
              {...noAutofill}
              ref={own}
              aria-label={m.answerOwn()}
              placeholder={m.answerOwn()}
              maxLength={2000}
              disabled={locked}
              value={selected?.other ?? ''}
              {...stylex.props(s.own)}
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
    </div>
  )
}
