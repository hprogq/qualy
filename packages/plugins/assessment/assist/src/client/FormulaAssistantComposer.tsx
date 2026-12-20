'use client'
import { useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'
import { ArrowUpIcon, PaperclipIcon, XIcon } from 'lucide-react'
import * as m from '#messages'

// Where the author says what they want of the formula: one box, sent with a
// press or with the keyboard. What it is said about stands under it - the
// editor's content, or the proposal being reviewed, which a message then
// goes on from - with the two things that need no sentence beside it:
// checking the formula as it is, and writing it from the rule's own text.

const styles = stylex.create({
  frame: {
    display: 'flex',
    flexShrink: 0,
    flexDirection: 'column',
    gap: 8,
    paddingTop: 10,
    paddingBottom: 12,
    paddingInline: 14,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    backgroundColor: tokens.surface,
  },
  box: {
    display: 'flex',
    flexDirection: 'column',
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.input,
    boxShadow: {
      default: `inset 0 0 0 1px ${tokens.border}`,
      ':focus-within': `inset 0 0 0 1px ${tokens.foreground}`,
    },
  },
  boxOff: { opacity: 0.6 },
  text: {
    display: 'block',
    width: '100%',
    minHeight: 56,
    maxHeight: 160,
    paddingTop: 10,
    paddingBottom: 4,
    paddingInline: 12,
    borderWidth: 0,
    outlineStyle: 'none',
    resize: 'none',
    backgroundColor: 'transparent',
    color: tokens.foreground,
    fontFamily: 'inherit',
    fontSize: 13,
    lineHeight: 1.55,
    // grows with what is written, where the browser can
    fieldSizing: 'content',
    '::placeholder': { color: tokens.mutedForeground },
  },
  // beside a proposal under review the column is the proposal's: the box starts at one line
  textOnward: { minHeight: 34 },
  rule: {
    minHeight: 72,
    marginInline: 8,
    marginBottom: 4,
    paddingBlock: 8,
    paddingInline: 10,
    width: 'auto',
    borderRadius: 6,
    backgroundColor: tokens.surfaceMuted,
    fontSize: 12.5,
  },
  foot: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    paddingTop: 2,
    paddingBottom: 6,
    paddingLeft: 6,
    paddingRight: 6,
  },
  base: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 11,
    color: tokens.mutedForeground,
  },
  // what is said goes on from the proposal, not from the editor: said a little louder
  baseOnward: { color: tokens.foreground },
  spring: { flexGrow: 1 },
  quick: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  hint: { margin: 0, fontSize: 11, lineHeight: 1.5, color: tokens.mutedForeground },
  warn: { color: tokens.warningForeground },
})

export interface Asked {
  readonly instruction: string
  /** the rule's own text, where the author attached it */
  readonly rule: string
}

export function FormulaAssistantComposer({
  onward,
  off,
  working,
  onSend,
  onCheck,
  onCreate,
}: {
  /** a proposal is under review: what is said goes on from it */
  readonly onward: boolean
  /** why nothing can be asked here, in words; null when it can */
  readonly off: string | null
  /** what is being made now, in words: nothing more is asked until it is */
  readonly working: string | null
  readonly onSend: (asked: Asked) => void
  readonly onCheck: (asked: Asked) => void
  readonly onCreate: (asked: Asked) => void
}) {
  const [text, setText] = useState('')
  const [rule, setRule] = useState('')
  const [ruled, setRuled] = useState(false)
  const ruleRef = useRef<HTMLTextAreaElement | null>(null)
  const asked = (): Asked => ({ instruction: text, rule: ruled ? rule : '' })
  const said = text.trim() !== ''
  const disabled = off !== null || working !== null
  const done = (act: (asked: Asked) => void) => () => {
    act(asked())
    setText('')
  }
  const attach = () => {
    setRuled(true)
    // the box is drawn after this press: focus it once it is there
    requestAnimationFrame(() => ruleRef.current?.focus())
  }
  return (
    <div {...stylex.props(styles.frame)} data-testid="assistant-composer">
      <div {...stylex.props(styles.box, disabled && styles.boxOff)}>
        <textarea
          aria-label={m.formula_panel()}
          placeholder={(onward ? m.formula_onwardPlaceholder : m.formula_askPlaceholder)()}
          maxLength={2_000}
          value={text}
          disabled={disabled}
          onChange={(event) => setText(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || !said) return
            event.preventDefault()
            done(onSend)()
          }}
          {...stylex.props(styles.text, onward && styles.textOnward)}
        />
        {ruled && !onward ? (
          <textarea
            ref={ruleRef}
            aria-label={m.formula_ruleLabel()}
            placeholder={m.formula_rulePlaceholder()}
            maxLength={20_000}
            value={rule}
            disabled={disabled}
            onChange={(event) => setRule(event.currentTarget.value)}
            {...stylex.props(styles.text, styles.rule)}
          />
        ) : null}
        <div {...stylex.props(styles.foot)}>
          {onward ? null : ruled ? (
            <Button variant="ghost" size="xs" disabled={disabled} onClick={() => setRuled(false)}>
              <XIcon aria-hidden />
              {m.formula_ruleRemove()}
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="xs"
              data-testid="assistant-rule"
              disabled={disabled}
              onClick={attach}
            >
              <PaperclipIcon aria-hidden />
              {m.formula_ruleAdd()}
            </Button>
          )}
          <span {...stylex.props(styles.spring)} />
          <span
            data-testid="assistant-base"
            data-base={onward ? 'proposal' : 'editor'}
            {...stylex.props(styles.base, onward && styles.baseOnward)}
          >
            {(onward ? m.formula_baseProposal : m.formula_baseEditor)()}
          </span>
          <Button
            size="icon-sm"
            aria-label={m.formula_send()}
            title={m.formula_send()}
            data-testid="assistant-send"
            disabled={disabled || !said}
            onClick={done(onSend)}
          >
            <ArrowUpIcon />
          </Button>
        </div>
      </div>
      {onward ? null : (
        <div {...stylex.props(styles.quick)}>
          <Button
            variant="outline"
            size="xs"
            data-testid="assistant-check"
            disabled={disabled}
            onClick={done(onCheck)}
          >
            {m.formula_check()}
          </Button>
          <Button
            variant="outline"
            size="xs"
            data-testid="assistant-create"
            disabled={disabled}
            onClick={() => {
              // written from the rule's text or from a sentence: with neither, the rule is asked for
              if (!said && (!ruled || rule.trim() === '')) attach()
              else done(onCreate)()
            }}
          >
            {m.formula_create()}
          </Button>
        </div>
      )}
      <p
        data-testid="assistant-hint"
        data-off={off === null ? undefined : true}
        {...stylex.props(styles.hint, off !== null && styles.warn)}
      >
        {off ?? working ?? (onward ? m.formula_sendHintOnward : m.formula_sendHint)()}
      </p>
    </div>
  )
}
