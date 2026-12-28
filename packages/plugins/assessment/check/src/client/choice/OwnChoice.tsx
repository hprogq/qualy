'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import type { OwnClaimsNoteContext } from '@qualy/plugin-assessment/surfaces'
import { ConfirmDialog } from '@qualy/ui/admin'
import { AiMark } from '@qualy/ui/ai-mark'
import { Button } from '@qualy/ui/button'
import { FolioRise } from '@qualy/ui/folio'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsBelow } from '@qualy/ui/use-mobile'
import { useWhen } from '@qualy/web-runtime/when'
import type { Choice } from '../api.ts'
import { Terms, TermsKey } from '../terms/Terms.tsx'
import { type Said, useChoice } from './use-choice.ts'
import * as m from '#messages'

// What somebody said to having their claims read, kept in sight where all of
// their claims stand, with the way to say otherwise; and the question once
// more where what they agreed to is not what would be done any more.

const styles = stylex.create({
  key: {
    display: 'inline-flex',
    minHeight: { default: 30, [breakpoints.phone]: 40 },
    alignSelf: 'flex-start',
    alignItems: 'center',
    gap: 8,
    marginInline: -9,
    paddingBlock: 0,
    paddingInline: 9,
    borderWidth: 0,
    borderRadius: tokens.radiusMd,
    fontSize: 13,
    lineHeight: '18px',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  stands: { fontWeight: 500, color: tokens.foreground },
  onward: { width: 14, height: 14, marginInlineStart: -3 },
  pop: { gap: 0, padding: '15px 17px 16px' },
  popHead: {
    display: 'flex',
    alignItems: 'center',
    gap: 7,
    margin: 0,
    fontSize: 14,
    lineHeight: '22px',
    fontWeight: 600,
  },
  popAt: {
    marginInlineStart: 'auto',
    fontSize: 13,
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  says: {
    margin: 0,
    marginBlockStart: 5,
    fontSize: { default: 13.5, [breakpoints.phone]: 14 },
    lineHeight: '21px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'pretty',
  },
  popFoot: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBlockStart: 12,
    fontSize: 13.5,
  },
  rise: { display: 'grid', gap: 18 },
  wideKey: { width: '100%', height: 44 },
  again: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(0, 1fr) auto',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    columnGap: 24,
    rowGap: 12,
    alignItems: 'center',
    marginBlockStart: { default: 20, [breakpoints.phone]: 14 },
    marginInline: { default: 0, [breakpoints.phone]: 0 },
    paddingBlock: 14,
    paddingInline: 16,
    borderRadius: tokens.radiusLg,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 9%, ${tokens.surface})`,
  },
  againHead: {
    margin: 0,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    fontWeight: 600,
    color: tokens.warningForeground,
  },
  keys: { display: 'flex', gap: 8 },
  // the two of them weigh the same
  answer: {
    minWidth: 82,
    height: { default: 36, [breakpoints.phone]: 44 },
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
  },
})

/** what they said, in the words it is known by, and nothing while they said nothing */
const standing = ({ choice, holds }: Choice): string | null => {
  if (choice === null) return null
  if (choice === 'agreed') return holds ? m.choice_agreed() : m.choice_toAnswer()
  return choice === 'declined' ? m.choice_declined() : m.choice_withdrawn()
}

function Stands({ batchId, choice }: { readonly batchId: string; readonly choice: Choice }) {
  const when = useWhen()
  const hand = useIsBelow(768)
  const { say } = useChoice(batchId)
  const [open, setOpen] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const agreed = choice.choice === 'agreed'
  const at = choice.madeAt === null ? '' : when.moment(Date.parse(choice.madeAt))
  const said = agreed ? m.choice_agreedAt({ at }) : m.choice_declinedAt({ at })
  const key = (
    <button
      type="button"
      data-testid="check-stands"
      {...(hand ? { onClick: () => setOpen(true) } : {})}
      {...stylex.props(styles.key)}
    >
      {m.choice_title()}
      <span {...stylex.props(styles.stands)}>{standing(choice)}</span>
      {hand && <ChevronRightIcon aria-hidden {...stylex.props(styles.onward)} />}
    </button>
  )
  const act = (
    <Button
      variant="outline"
      size={hand ? 'default' : 'sm'}
      disabled={say.isPending}
      onClick={() => {
        setOpen(false)
        if (agreed) setLeaving(true)
        else say.mutate('agreed')
      }}
      className={hand ? stylex.props(styles.wideKey).className : undefined}
    >
      {agreed ? m.choice_withdraw() : m.choice_agree()}
    </Button>
  )
  return (
    <>
      {hand ? (
        <>
          {key}
          <FolioRise open={open} title={m.choice_title()} onClose={() => setOpen(false)} foot={act}>
            <div {...stylex.props(styles.rise)}>
              <p {...stylex.props(styles.says)}>
                {said} {m.choice_says()}
              </p>
              <Terms terms={choice.terms} />
            </div>
          </FolioRise>
        </>
      ) : (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>{key}</PopoverTrigger>
          <PopoverContent
            align="start"
            width={344}
            aria-label={m.choice_title()}
            xstyle={styles.pop}
          >
            <h3 {...stylex.props(styles.popHead)}>
              <AiMark />
              {m.choice_title()}
              <span {...stylex.props(styles.popAt)}>{said}</span>
            </h3>
            <p {...stylex.props(styles.says)}>{m.choice_says()}</p>
            <div {...stylex.props(styles.popFoot)}>
              <TermsKey terms={choice.terms} side="bottom" />
              {act}
            </div>
          </PopoverContent>
        </Popover>
      )}
      <ConfirmDialog
        open={leaving}
        title={m.choice_withdrawTitle()}
        description={m.choice_withdrawSays()}
        confirmLabel={m.choice_withdraw()}
        cancelLabel={m.action_cancel()}
        pending={say.isPending}
        onCancel={() => setLeaving(false)}
        onConfirm={() => say.mutate('withdrawn', { onSuccess: () => setLeaving(false) })}
      />
    </>
  )
}

function Again({ batchId, choice }: { readonly batchId: string; readonly choice: Choice }) {
  const { say } = useChoice(batchId)
  const answer = (said: Said, word: string) => (
    <Button
      variant="outline"
      disabled={say.isPending}
      onClick={() => say.mutate(said)}
      className={stylex.props(styles.answer).className}
    >
      {word}
    </Button>
  )
  return (
    <section
      aria-label={m.choice_title()}
      data-testid="check-again"
      {...stylex.props(styles.again)}
    >
      <div>
        <h3 {...stylex.props(styles.againHead)}>{m.choice_againTitle()}</h3>
        <p {...stylex.props(styles.says)}>
          {m.choice_againSays()} <TermsKey terms={choice.terms} side="bottom" />
        </p>
      </div>
      <div {...stylex.props(styles.keys)}>
        {answer('declined', m.choice_decline())}
        {answer('agreed', m.choice_agree())}
      </div>
    </section>
  )
}

export default function OwnChoice({
  context: { batchId, shown },
}: {
  context: OwnClaimsNoteContext
}) {
  const { choice } = useChoice(batchId)
  // whoever said nothing is asked where they hand something in
  if (choice === undefined || choice.choice === null) return null
  if (shown === 'line') return <Stands batchId={batchId} choice={choice} />
  return choice.choice === 'agreed' && !choice.holds ? (
    <Again batchId={batchId} choice={choice} />
  ) : null
}
