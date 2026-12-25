import * as stylex from '@stylexjs/stylex'
import { useLocale } from '@qualy/web-i18n'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { ActionAvailability } from '../../entry/model.ts'
import { type HeldAct, type RoundState, sayBlocked, sayHeld } from '../../entry/refusals.ts'
import { byOffice, type Claim } from '../model.ts'
import { heldGroupsOf, HIDDEN, type OwnAct, type ownActsOf, ownReasonsOf } from './acts.ts'
import * as m from '#messages'

// What the owner may do with a claim of theirs, at the foot of its drawer.
//
// The server says of each act whether it is offered, held or not spoken of.
// One that is held stays on its key, greyed, and why is said beside the keys
// rather than on hover: a phone has no hover, and the reason is usually one
// for several of them at once.

const styles = stylex.create({
  giveUp: { marginInlineStart: -10, color: tokens.surfaceMutedForeground },
  says: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: 80, [breakpoints.phone]: '100%' },
    order: { default: 0, [breakpoints.phone]: -1 },
    fontSize: 13,
    lineHeight: '19px',
    textAlign: { default: 'end', [breakpoints.phone]: 'start' },
    color: tokens.mutedForeground,
    textWrap: 'pretty',
  },
  space: { flexGrow: 1 },
  key: { height: { default: 36, [breakpoints.phone]: 44 } },
})

export function OwnActs({
  claim,
  acts,
  round,
  busy,
  onAct,
}: {
  claim: Claim
  acts: ReturnType<typeof ownActsOf>
  round: RoundState
  busy: boolean
  onAct: (act: OwnAct) => void
}) {
  const locale = useLocale()
  const { entry, state } = claim
  const may = (act: HeldAct): ActionAvailability => acts.get(act) ?? HIDDEN
  const appeals = may('appeal')
  const submits = may('submit')
  const held = heldGroupsOf(acts, round)
  const own = ownReasonsOf(acts, round)
  const words = { locale }
  const key = (
    act: OwnAct,
    of: HeldAct,
    label: string,
    offered: ActionAvailability,
    variant: 'default' | 'outline' | 'ghost' = 'outline',
    xstyle?: stylex.StyleXStyles,
  ) =>
    offered.state === 'hidden' ? null : (
      <Button
        variant={variant}
        data-act={of}
        data-gate={offered.state}
        {...(offered.reason === null ? {} : { 'data-reason': offered.reason })}
        disabled={busy || offered.state === 'blocked'}
        onClick={() => onAct(act)}
        className={stylex.props(styles.key, xstyle).className}
      >
        {label}
      </Button>
    )
  const says = [
    ...held.map((group) => (
      <div key={group.key} data-testid="claim-held" data-why={group.hold.why}>
        {sayHeld(group.hold, group.acts, words)}
      </div>
    )),
    ...own.map(([act, reason]) => (
      <div key={act} data-testid="claim-held" data-why={reason}>
        {sayBlocked(act, reason, round, words)}
      </div>
    )),
  ]
  return (
    <>
      {key('give-up', 'abandon', m.entry_abandon(), may('abandon'), 'ghost', styles.giveUp)}
      <div {...stylex.props(styles.says)}>
        {says.length > 0
          ? says
          : appeals.state === 'available' &&
            (byOffice(entry) ? m.claims_appealOnceRecorded : m.claims_appealOnce)()}
      </div>
      <span {...stylex.props(styles.space)} />
      {key('appeal', 'appeal', m.entry_appeal(), appeals)}
      {key('withdraw', 'withdraw', m.entry_withdraw(), may('withdraw'))}
      {key(
        'write',
        'edit',
        (state === 'draft'
          ? m.entry_resume
          : state === 'todo' || state === 'refused'
            ? m.claims_writeAgain
            : m.entry_edit)(),
        may('edit'),
        state === 'review' || state === 'settled' || submits.state === 'available'
          ? 'outline'
          : 'default',
      )}
      {key(
        'submit',
        'submit',
        (state === 'draft' ? m.entry_submit : m.entry_resubmit)(),
        submits,
        'default',
      )}
    </>
  )
}
