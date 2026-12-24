import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'
import { FileCodeIcon, SigmaIcon } from 'lucide-react'
import * as m from '#messages'

const styles = stylex.create({
  // A formula nobody has written a line of: the choice of how to begin takes
  // the room the editor would have, so nothing is typed into a page that has
  // not been started
  emptyFill: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  emptyCard: {
    display: 'flex',
    maxWidth: 360,
    flexDirection: 'column',
    alignItems: 'center',
    gap: 10,
    paddingBlock: 22,
    paddingInline: 24,
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surface,
    textAlign: 'center',
  },
  emptyGlyph: { color: tokens.mutedForeground },
  emptyTitle: { margin: 0, fontSize: 15, fontWeight: 600 },
  emptyHint: { margin: 0, fontSize: 13, lineHeight: 1.6, color: tokens.mutedForeground },
  emptyActions: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
})

/** the ways to begin a formula nobody has written a line of */
export function EmptySource({
  onStarter,
  onBlank,
  onTemplates,
}: {
  /** null until the language it is written in is here */
  readonly onStarter: (() => void) | null
  readonly onBlank: () => void
  /** where somebody else's formula can be started from, when this reader may go there */
  readonly onTemplates: (() => void) | null
}) {
  return (
    <div data-testid="formula-empty-source" {...stylex.props(styles.emptyFill)}>
      <div {...stylex.props(styles.emptyCard)}>
        <SigmaIcon size={22} aria-hidden {...stylex.props(styles.emptyGlyph)} />
        <p {...stylex.props(styles.emptyTitle)}>{m.editor_emptySourceTitle()}</p>
        <p {...stylex.props(styles.emptyHint)}>{m.editor_emptySourceHint()}</p>
        <div {...stylex.props(styles.emptyActions)}>
          <Button size="sm" disabled={onStarter === null} onClick={() => onStarter?.()}>
            <FileCodeIcon aria-hidden />
            {m.editor_loadExample()}
          </Button>
          <Button size="sm" variant="outline" onClick={onBlank}>
            {m.editor_startBlank()}
          </Button>
          {onTemplates === null ? null : (
            <Button size="sm" variant="ghost" onClick={onTemplates}>
              {m.editor_browseTemplates()}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
