'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { FilingNoteContext } from '@qualy/plugin-assessment/surfaces'
import { AiMark } from '@qualy/ui/ai-mark'
import { RadioGroup, RadioGroupItem } from '@qualy/ui/radio-group'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Choice } from '../api.ts'
import { TermsKey } from '../terms/Terms.tsx'
import { type Said, useChoice } from './use-choice.ts'
import * as m from '#messages'

// Whether a model may read what somebody hands in, asked where they hand it in
// for the first time. A claim is handed in whatever they say to it, and as
// well when they say nothing.

const styles = stylex.create({
  block: {
    boxSizing: 'border-box',
    display: 'grid',
    width: '100%',
    gridTemplateColumns: {
      default: 'minmax(0, 1fr) auto',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    columnGap: 28,
    rowGap: { default: 2, [breakpoints.phone]: 4 },
    alignItems: 'center',
    marginBlockStart: { default: 0, [breakpoints.phone]: 20 },
    paddingBlock: { default: 13, [breakpoints.phone]: '14px 6px' },
    paddingInline: 16,
    borderRadius: tokens.radiusLg,
    backgroundColor: { default: tokens.surfaceInset, [breakpoints.phone]: tokens.surface },
    boxShadow: { default: 'none', [breakpoints.phone]: `inset 0 0 0 1px ${tokens.border}` },
    textAlign: 'start',
  },
  head: {
    display: 'flex',
    alignItems: 'center',
    gap: 7,
    margin: 0,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    fontWeight: 600,
  },
  says: {
    margin: 0,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: { default: '20px', [breakpoints.phone]: '22px' },
    color: tokens.surfaceMutedForeground,
    textWrap: 'pretty',
  },
  seat: {
    gridRow: { default: '1 / span 2', [breakpoints.phone]: 'auto' },
    gridColumn: { default: 2, [breakpoints.phone]: 1 },
    width: { default: 'auto', [breakpoints.phone]: '100%' },
  },
  sides: {
    display: 'flex',
    width: 'auto',
    gap: { default: 22, [breakpoints.phone]: 0 },
    marginBlockStart: { default: 0, [breakpoints.phone]: 4 },
  },
  side: {
    display: 'flex',
    minHeight: { default: 32, [breakpoints.phone]: 46 },
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
    alignItems: 'center',
    gap: 9,
    borderBlockStartWidth: { default: 0, [breakpoints.phone]: 1 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    cursor: 'pointer',
  },
})

const SIDES = [
  ['agreed', m.choice_agree],
  ['declined', m.choice_decline],
] as const satisfies readonly (readonly [Said, () => string])[]

const Asked = ({
  batchId,
  first,
}: {
  readonly batchId: string
  /** how it stood when the form was opened */
  readonly first: Choice
}) => {
  const { choice, say } = useChoice(batchId)
  const now = say.isPending ? say.variables : (choice ?? first).choice
  return (
    <section
      aria-label={m.choice_title()}
      data-testid="check-choice"
      {...stylex.props(styles.block)}
    >
      <h3 {...stylex.props(styles.head)}>
        <AiMark />
        {m.choice_title()}
      </h3>
      <p {...stylex.props(styles.says)}>
        {m.choice_says()} <TermsKey terms={(choice ?? first).terms} />
      </p>
      <RadioGroup
        aria-label={m.choice_title()}
        value={now ?? ''}
        onValueChange={(said) => say.mutate(said as Said)}
        className={stylex.props(styles.seat).className}
        xstyle={styles.sides}
      >
        {SIDES.map(([said, word]) => (
          <label key={said} {...stylex.props(styles.side)}>
            <RadioGroupItem value={said} />
            {word()}
          </label>
        ))}
      </RadioGroup>
    </section>
  )
}

export default function FilingChoice({ context: { batchId } }: { context: FilingNoteContext }) {
  const { choice } = useChoice(batchId)
  // whoever answers it goes on seeing what they answered until the form is shut
  const [first, setFirst] = useState<Choice | null>(null)
  if (first === null && choice !== undefined && choice.choice === null) setFirst(choice)
  return first === null ? null : <Asked batchId={batchId} first={first} />
}
