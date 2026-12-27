import * as stylex from '@stylexjs/stylex'
import { generated } from '@qualy/ui/generated'
import { layoutPreferenceRoot } from '@qualy/ui/theme/layout-preference.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { BookOpenTextIcon, ListPlusIcon, SearchCheckIcon, WrenchIcon } from 'lucide-react'
import type { Asking } from './use-asking.ts'
import * as m from '#messages'

// What the assistant can be asked about this formula, one key to each. All
// wear the ink of what it writes, which says whose they are; the mark says what
// each is for. What is asked is put in the conversation for the author to send.

const styles = stylex.create({
  key: {
    display: {
      default: 'none',
      [stylex.when.ancestor(':has([data-assistant-key])', layoutPreferenceRoot)]: 'inline-flex',
    },
    height: 30,
    flexShrink: 0,
    alignItems: 'center',
    gap: 7,
    paddingBlock: 0,
    paddingInline: 9,
    borderWidth: 0,
    borderRadius: 8,
    backgroundColor: {
      default: 'transparent',
      ':hover:not(:disabled)': tokens.hoverSurface,
    },
    fontFamily: 'inherit',
    fontSize: 13,
    lineHeight: '20px',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: { default: 'pointer', ':disabled': 'default' },
    opacity: { default: null, ':disabled': 0.5 },
  },
  wide: {
    width: '100%',
    height: 48,
    justifyContent: 'center',
    borderRadius: 10,
    fontSize: 16,
    boxShadow: {
      default: `inset 0 0 0 1px ${tokens.border}`,
      ':focus-visible': `0 0 0 2px ${tokens.focusRing}`,
    },
  },
  // where the line is too short for every word, the mark stays
  shorten: {
    display: { default: 'inline', '@container head (max-width: 700px)': 'none' },
  },
})

const ASKS = {
  check: [m.ask_check, m.ask_checkPrompt, SearchCheckIcon],
  explain: [m.ask_explain, m.ask_explainPrompt, BookOpenTextIcon],
  examples: [m.ask_examples, m.ask_examplesPrompt, ListPlusIcon],
  mend: [m.ask_mend, m.ask_mendPrompt, WrenchIcon],
  fix: [m.ask_fix, m.ask_fixPrompt, WrenchIcon],
} as const

export type Ask = keyof typeof ASKS

export function AskKey({
  ask,
  asking,
  wide = false,
  shortens = false,
}: {
  readonly ask: Ask
  readonly asking: Asking
  readonly wide?: boolean
  readonly shortens?: boolean
}) {
  const [label, prompt, Mark] = ASKS[ask]
  const hint = asking.savesFirst ? m.ask_savesFirst() : shortens ? label() : undefined
  return (
    <button
      type="button"
      data-asks=""
      data-testid={`formula-ask-${ask}`}
      aria-label={shortens ? label() : undefined}
      data-hint={hint}
      disabled={asking.busy}
      onClick={() => asking.ask(prompt())}
      {...stylex.props(styles.key, wide && styles.wide)}
    >
      <Mark size={wide ? 18 : 16} aria-hidden {...stylex.props(generated.mark)} />
      <span {...stylex.props(generated.ink, shortens && styles.shorten)}>{label()}</span>
    </button>
  )
}
