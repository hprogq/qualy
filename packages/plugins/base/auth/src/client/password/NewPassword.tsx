import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { EyeIcon } from 'lucide-react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { doorstep } from './form-styles.ts'
import { PasswordChecklist } from './PasswordChecklist.tsx'
import type { NewPassword } from './use-new-password.ts'
import * as m from '#messages'

// A new password typed twice, with what it is held to under the first box:
// the same two fields wherever somebody sets one before they are signed in.

const styles = stylex.create({
  seat: { position: 'relative', display: 'flex' },
  inputWithEye: { paddingInlineEnd: 48 },
  eye: {
    position: 'absolute',
    top: 'calc(50% - 16px)',
    right: 9,
    display: 'inline-flex',
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0,
    borderRadius: 8,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    color: tokens.mutedForeground,
    cursor: 'pointer',
  },
  eyeOn: { color: tokens.foreground },
  said: { fontSize: 13 },
  saidBad: { color: tokens.danger },
})

export function NewPasswordFields({ of }: { of: NewPassword }) {
  const [shown, setShown] = useState(false)
  const { password, again, mismatch, rule } = of
  const matches = again.length > 0 && again === password
  return (
    <>
      <div {...stylex.props(doorstep.field)}>
        <label htmlFor="new-password" {...stylex.props(doorstep.label)}>
          {m.reset_newPassword()}
        </label>
        <span {...stylex.props(styles.seat)}>
          <input
            id="new-password"
            autoFocus
            type={shown ? 'text' : 'password'}
            autoComplete="new-password"
            value={password}
            onChange={(event) => of.type(event.target.value)}
            {...stylex.props(doorstep.input, styles.inputWithEye)}
          />
          <button
            type="button"
            aria-label={m.reset_show()}
            aria-pressed={shown}
            {...stylex.props(styles.eye, shown && styles.eyeOn)}
            onClick={() => setShown((was) => !was)}
          >
            <EyeIcon size={16} aria-hidden />
          </button>
        </span>
        {rule !== null && (
          <PasswordChecklist
            checks={of.checks}
            password={password}
            min={rule.minLength}
            refused={of.refused}
          />
        )}
      </div>
      <div {...stylex.props(doorstep.field)}>
        <label htmlFor="new-password-again" {...stylex.props(doorstep.label)}>
          {m.reset_confirmPassword()}
        </label>
        <input
          id="new-password-again"
          type={shown ? 'text' : 'password'}
          autoComplete="new-password"
          value={again}
          onChange={(event) => of.repeat(event.target.value)}
          {...stylex.props(doorstep.input, mismatch && doorstep.inputRefused)}
        />
        {/* said only once there is something to compare */}
        {again.length > 0 && (
          <span
            data-testid={matches ? undefined : 'password-mismatch'}
            {...stylex.props(styles.said, !matches && styles.saidBad)}
          >
            {(matches ? m.reset_match : m.reset_mismatch)()}
          </span>
        )}
      </div>
    </>
  )
}
