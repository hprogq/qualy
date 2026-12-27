import * as stylex from '@stylexjs/stylex'
import { Spinner } from '@qualy/ui/spinner'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

const styles = stylex.create({
  waiting: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    fontSize: 14,
    lineHeight: '22px',
    color: tokens.surfaceMutedForeground,
  },
  mark: { width: 28, height: 28, color: tokens.foreground },
})

/**
 * The place of the editor while it is on its way. The words of the source are
 * not put there meanwhile: they would look like something to write in, and
 * answer to nothing.
 */
export const EditorWaiting = () => (
  <div data-testid="formula-code-waiting" {...stylex.props(styles.waiting)}>
    <Spinner aria-label={m.editor_loading()} xstyle={styles.mark} />
    <span aria-hidden>{m.editor_loading()}</span>
  </div>
)
