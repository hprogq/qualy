import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { type PersonState, stateWords } from '../state-words.ts'

const styles = stylex.create({
  mark: { display: 'inline-flex', alignItems: 'center', gap: 7, whiteSpace: 'nowrap' },
  dot: { width: 7, height: 7, flexShrink: 0, borderRadius: 4 },
  active: { backgroundColor: tokens.success },
  // never used yet: a place kept for it
  never: { boxShadow: `inset 0 0 0 1.5px ${tokens.mutedForeground}` },
  shut: { backgroundColor: tokens.warning },
  disabled: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 28%, transparent)` },
  words: { color: tokens.mutedForeground },
  wordsActive: { color: tokens.surfaceMutedForeground },
  wordsShut: { color: tokens.warningForeground },
})

/** how somebody's account stands, as a mark and a word */
export function StateMark({ state }: { state: PersonState }) {
  return (
    <span data-state={state} {...stylex.props(styles.mark)}>
      <span aria-hidden {...stylex.props(styles.dot, styles[state])} />
      <span
        {...stylex.props(
          styles.words,
          state === 'active' && styles.wordsActive,
          state === 'shut' && styles.wordsShut,
        )}
      >
        {stateWords(state)}
      </span>
    </span>
  )
}
