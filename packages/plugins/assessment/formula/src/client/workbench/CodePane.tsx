import * as stylex from '@stylexjs/stylex'
import { useLocale } from '@qualy/web-i18n'
import { EditorArrival, LazyCodeEditor } from '../code/lazy-editors.ts'
import type { Bench } from './bench.ts'
import { KeptDraft } from './DraftNotices.tsx'
import { EditorWaiting } from './EditorWaiting.tsx'
import * as m from '#messages'

const styles = stylex.create({
  pane: {
    position: 'relative',
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    overflow: 'hidden',
  },
})

const NONE: readonly never[] = []

/** the draft's source, in the editor it is written in */
export function CodePane({
  bench,
  onTakeKept,
}: {
  readonly bench: Bench
  readonly onTakeKept: () => void
}) {
  const locale = useLocale()
  const { draft, lit, uses } = bench
  return (
    <div {...stylex.props(styles.pane)}>
      <EditorArrival fallback={<EditorWaiting />}>
        <LazyCodeEditor
          // Monaco is told its language once, as it is made
          key={locale}
          lease={bench.lease}
          language={bench.language}
          value={draft.content.source}
          onChange={(source) => draft.edit(() => ({ source }))}
          seed={draft.seed}
          readOnly={bench.archived}
          label={m.editor_source()}
          problems={bench.problems}
          lit={(lit === null ? undefined : uses[lit]) ?? NONE}
          ask={bench.ask}
        />
      </EditorArrival>
      {draft.kept === null || bench.archived ? null : (
        <KeptDraft kept={draft.kept} onTake={onTakeKept} onDrop={draft.dropKept} />
      )}
    </div>
  )
}
