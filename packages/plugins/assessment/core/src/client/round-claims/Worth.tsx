import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { points } from '../claims/words.ts'

const styles = stylex.create({
  figure: { fontWeight: 500 },
  less: { color: tokens.danger },
})

/** what a claim counts for, taken away where it is less than nothing */
export function Worth({ worth }: { worth: string | null }) {
  return worth === null ? null : (
    <span {...stylex.props(styles.figure, Number(worth) < 0 && styles.less)}>{points(worth)}</span>
  )
}
