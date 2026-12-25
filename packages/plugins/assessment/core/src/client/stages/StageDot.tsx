import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { STANDING_WORDS } from './words.ts'
import type { StageStanding } from './plan.ts'
import * as m from '#messages'

const styles = stylex.create({
  dot: {
    display: 'inline-block',
    boxSizing: 'border-box',
    width: 9,
    height: 9,
    flexShrink: 0,
    borderRadius: 5,
    borderWidth: 1.5,
    borderStyle: 'solid',
    borderColor: 'transparent',
  },
  over: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 36%, transparent)` },
  now: { backgroundColor: tokens.success },
  later: { borderColor: `color-mix(in oklab, ${tokens.foreground} 48%, transparent)` },
  undated: {
    borderStyle: 'dashed',
    borderColor: `color-mix(in oklab, ${tokens.foreground} 40%, transparent)`,
  },
  unsaved: {
    display: 'inline-block',
    width: 7,
    height: 7,
    flexShrink: 0,
    borderRadius: 4,
    backgroundColor: tokens.warning,
  },
})

/** how a stage stands, as a mark before its name; said in words where they are not beside it */
export function StageDot({
  standing,
  silent = false,
}: {
  standing: StageStanding
  silent?: boolean
}) {
  return (
    <span
      {...(silent
        ? { 'aria-hidden': true }
        : { role: 'img', 'aria-label': STANDING_WORDS[standing]() })}
      {...stylex.props(styles.dot, styles[standing])}
    />
  )
}

/** something about a stage is written and not saved */
export function UnsavedDot() {
  return <span role="img" aria-label={m.settings_unsavedMark()} {...stylex.props(styles.unsaved)} />
}
