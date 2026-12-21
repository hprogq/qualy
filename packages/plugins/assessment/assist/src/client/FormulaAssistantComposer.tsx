'use client'
import { useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'
import { ArrowUpIcon, PaperclipIcon, XIcon } from 'lucide-react'
import { INSTRUCTION_MOST, RULE_MOST } from '../formula-limits.ts'
import * as m from '#messages'

const styles = stylex.create({
  frame: {
    display: 'flex',
    flexShrink: 0,
    maxHeight: '48%',
    overflowY: 'auto',
    flexDirection: 'column',
    gap: 8,
    paddingTop: 10,
    paddingBottom: 12,
    paddingInline: 14,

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
  spring: { flexGrow: 1 },
  quick: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  hint: { margin: 0, fontSize: 11, lineHeight: 1.5, color: tokens.mutedForeground },
  blocked: { '::placeholder': { color: tokens.warningForeground } },
  warning: { color: tokens.warningForeground, paddingInline: 12, paddingTop: 8 },
})

export interface Asked {
  readonly instruction: string
  readonly rule: string
  readonly attached: boolean
}

export function FormulaAssistantComposer({
  asked,
  onward,
  off,
  working,
  first,
  questions,
  count,
  onEdit,
  onSend,
}: {
  readonly asked: Asked
  readonly onward: boolean
  readonly off: string | null
  readonly working: string | null
  readonly first: boolean
  readonly questions: boolean
  readonly count: number
  readonly onEdit: (change: Partial<Asked>) => void
  readonly onSend: (intent: 'change' | 'check' | 'create') => void
}) {
  const ruleRef = useRef<HTMLTextAreaElement | null>(null)
  const said = asked.instruction.trim() !== ''
  const disabled = off !== null || working !== null
  const attach = () => {
    onEdit({ attached: true })
    requestAnimationFrame(() => ruleRef.current?.focus())
  }
  const send =
    count === 0
      ? m.formula_send()
      : (said || asked.rule.trim() ? m.formula_sendTogether : m.formula_sendAnswers)({ count })
  return (
    <div {...stylex.props(styles.frame)} data-testid="assistant-composer">
      {onward || count > 0 ? null : (
        <div {...stylex.props(styles.quick)}>
          <Button
            variant="outline"
            size="xs"
            data-testid="assistant-check"
            disabled={disabled}
            onClick={() => onSend('check')}
          >
            {m.formula_check()}
          </Button>
          <Button
            variant="outline"
            size="xs"
            data-testid="assistant-create"
            disabled={disabled}
            onClick={() => {
              if (!said && asked.rule.trim() === '') attach()
              else onSend('create')
            }}
          >
            {m.formula_create()}
          </Button>
        </div>
      )}
      {first ? (
        <p data-testid="assistant-first-notice" {...stylex.props(styles.hint)}>
          {m.formula_sendHint()}
        </p>
      ) : null}
      <div
        data-testid="assistant-base"
        data-base={onward ? 'proposal' : 'editor'}
        data-off={off === null ? undefined : true}
        {...stylex.props(styles.box, off === null && disabled && styles.boxOff)}
      >
        {off && asked.instruction !== '' ? (
          <p role="status" {...stylex.props(styles.hint, styles.warning)}>
            {off}
          </p>
        ) : null}
        <textarea
          rows={1}
          aria-description={off ?? undefined}
          aria-label={m.formula_panel()}
          placeholder={
            off ??
            working ??
            (questions
              ? m.formula_generalNote()
              : (first ? m.formula_askPlaceholder : m.formula_onwardPlaceholder)())
          }
          maxLength={INSTRUCTION_MOST}
          value={asked.instruction}
          disabled={disabled}
          onChange={(event) => onEdit({ instruction: event.currentTarget.value })}
          {...stylex.props(
            styles.text,
            !first && styles.textOnward,
            off !== null && styles.blocked,
          )}
        />
        {asked.attached ? (
          <textarea
            ref={ruleRef}
            aria-label={m.formula_ruleLabel()}
            placeholder={m.formula_rulePlaceholder()}
            maxLength={RULE_MOST}
            value={asked.rule}
            disabled={disabled}
            onChange={(event) => onEdit({ rule: event.currentTarget.value })}
            {...stylex.props(styles.text, styles.rule)}
          />
        ) : null}
        <div {...stylex.props(styles.foot)}>
          {asked.attached ? (
            <Button
              variant="ghost"
              size="xs"
              disabled={disabled}
              onClick={() => onEdit({ attached: false, rule: '' })}
            >
              <XIcon aria-hidden />
              {m.formula_ruleRemove()}
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon-sm"
              data-testid="assistant-rule"
              title={m.formula_ruleAdd()}
              aria-label={m.formula_ruleAdd()}
              disabled={disabled}
              onClick={attach}
            >
              <PaperclipIcon aria-hidden />
            </Button>
          )}
          <span {...stylex.props(styles.spring)} />
          <Button
            size={count === 0 ? 'icon-sm' : 'xs'}
            aria-label={send}
            title={send}
            data-testid="assistant-send"
            disabled={disabled || (!said && count === 0)}
            onClick={() => onSend('change')}
          >
            {count === 0 ? null : send}
            <ArrowUpIcon aria-hidden />
          </Button>
        </div>
      </div>
    </div>
  )
}
