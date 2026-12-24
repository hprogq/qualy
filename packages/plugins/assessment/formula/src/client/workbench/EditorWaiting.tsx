import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Spinner } from '@qualy/ui/spinner'
import * as m from '#messages'

const styles = stylex.create({
  waiting: {
    display: 'flex',
    flexGrow: 1,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
})

/** the place of an editor that is on its way */
export const EditorWaiting = () => (
  <div {...stylex.props(styles.waiting)} role="status">
    <Spinner aria-hidden />
    <span>{m.editor_loading()}</span>
  </div>
)
