import * as stylex from '@stylexjs/stylex'
import { KeyRoundIcon, MailIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { OutlineRing, Words } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { AccountLine } from './AccountLine.tsx'
import type { Own } from './own.ts'
import type { Safety, SafetyStep } from './safety.ts'
import { SafetyRing } from './SafetyRing.tsx'
import { emailGoodFor } from './safety-words.ts'
import type { OwnActs } from './use-own-acts.tsx'
import * as m from '#messages'

// How well the account is kept, at the head of the page it is kept on, and
// what would raise it: each with what it is good for and by how much.

const styles = stylex.create({
  band: {
    display: 'flex',
    alignItems: 'center',
    columnGap: { default: 26, [breakpoints.phone]: 18 },
    paddingBlock: '22px 20px',
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
  },
  ground: {
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    backgroundColor: { default: tokens.surfaceInset, [breakpoints.phone]: 'transparent' },
  },
  words: { minWidth: 0 },
  title: { margin: 0, fontSize: 18, lineHeight: '26px', fontWeight: 600, letterSpacing: '-0.01em' },
  says: {
    margin: 0,
    fontSize: 14,
    lineHeight: '22px',
    color: tokens.surfaceMutedForeground,
  },
  tidy: { textWrap: 'var(--q-tidy-wrap)' },
  steps: {
    marginInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    paddingBlockEnd: 8,
    fontSize: 14,
    lineHeight: '22px',
  },
  points: { fontSize: 13, fontWeight: 500, color: tokens.successForeground },
})

function Step({ step, own, acts }: { step: SafetyStep; own: Own; acts: OwnActs }) {
  const points = (
    <span {...stylex.props(styles.points)}>{m.safety_points({ count: step.points })}</span>
  )
  const key = (name: string, onPress: () => void) => (
    <Button key={name} variant="outline" size="sm" disabled={acts.pending} onClick={onPress}>
      {name}
    </Button>
  )
  if (step.key === 'email') {
    return (
      <AccountLine
        data-step="email"
        glyph={<MailIcon size={18} strokeWidth={1.8} />}
        name={own.email === null ? m.safety_emailBind() : m.safety_emailVerify()}
        mark={points}
        under={emailGoodFor(own)}
        acts={
          own.email === null
            ? key(m.account_emailBind(), acts.email)
            : key(m.account_sendVerification(), acts.verify)
        }
      />
    )
  }
  const keys = [
    ...(step.password ? [key(m.account_passwordSet(), acts.password)] : []),
    ...step.bind.map((way) => key(m.safety_bind({ name: way.name }), () => acts.bind(way))),
  ]
  return (
    <AccountLine
      data-step="second"
      glyph={<KeyRoundIcon size={18} strokeWidth={1.8} />}
      name={m.safety_second()}
      mark={points}
      under={keys.length === 0 ? m.safety_secondAfterEmail() : m.safety_secondSays()}
      {...(keys.length === 0 ? {} : { acts: keys })}
    />
  )
}

export function SafetyBand({ safety, own, acts }: { safety: Safety; own: Own; acts: OwnActs }) {
  return (
    <section
      aria-label={m.safety_title()}
      data-testid="account-safety"
      {...stylex.props(styles.ground)}
    >
      <div {...stylex.props(styles.band)}>
        <SafetyRing safety={safety} size={92} />
        <div {...stylex.props(styles.words)}>
          <h3 {...stylex.props(styles.title)}>{m.safety_title()}</h3>
          <p {...stylex.props(styles.says, styles.tidy)}>
            {safety.steps.length === 0 ? m.safety_whole() : m.safety_more()}
          </p>
        </div>
      </div>
      {safety.steps.length > 0 && (
        <div {...stylex.props(styles.steps)}>
          {safety.steps.map((step) => (
            <Step key={step.key} step={step} own={own} acts={acts} />
          ))}
        </div>
      )}
    </section>
  )
}

/** the same before anybody knows how the account is kept */
export function SafetyWaits() {
  return (
    <div aria-hidden {...stylex.props(styles.ground)}>
      <div {...stylex.props(styles.band)}>
        <OutlineRing size={92} />
        <div {...stylex.props(styles.words)}>
          <span {...stylex.props(styles.title)}>{m.safety_title()}</span>
          <Words w={220} h={10} xstyle={styles.says} />
        </div>
      </div>
    </div>
  )
}
