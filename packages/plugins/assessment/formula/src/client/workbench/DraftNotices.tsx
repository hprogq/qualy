import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { Button } from '@qualy/ui/button'
import { useLocale } from '@qualy/web-i18n'
import type { LocalDraft } from '../draft/local-draft.ts'
import { shortWhen } from '../library/library-styles.ts'
import { workbenchStyles as w } from './workbench-styles.ts'
import * as m from '#messages'

const styles = stylex.create({
  notice: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 12,
    paddingBlock: 8,
    paddingInline: { default: 20, [breakpoints.phone]: layout.pageGutter },
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    fontSize: 13,
  },
  // An offer that must be seen and answered, but never at the cost of moving
  // the code under the caret: it floats at the foot of the source, over it.
  floating: {
    position: 'absolute',
    right: { default: 16, [breakpoints.phone]: 12 },
    bottom: { default: 16, [breakpoints.phone]: 12 },
    left: { default: 'auto', [breakpoints.phone]: 12 },
    zIndex: 4,
    display: 'flex',
    maxWidth: { default: '22rem', [breakpoints.phone]: 'none' },
    flexDirection: 'column',
    gap: 8,
    padding: 12,
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surface,
    boxShadow: `0 0 0 1px ${tokens.divider}, ${tokens.elevation2}`,
    fontSize: 12.5,
  },
  floatingWords: { display: 'flex', flexDirection: 'column', gap: 2, lineHeight: 1.5 },
  floatingActions: { display: 'flex', alignItems: 'center', gap: 6 },
  noticeDanger: { backgroundColor: tokens.dangerSurface, color: tokens.danger },
  noticeWarning: {
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 12%, ${tokens.surface})`,
    color: tokens.foreground,
  },
  noticeWords: { minWidth: 0 },
  // a line with two ways out: on a phone the ways go under the words rather
  // than being squeezed beside them
  noticeWrapping: { flexWrap: 'wrap', rowGap: 8 },
  noticeWordsWhole: { flexBasis: { default: 'auto', [breakpoints.phone]: '100%' } },
  noticeTitle: { fontWeight: 600, marginRight: 8 },
  chipQuiet: { color: tokens.mutedForeground },
})

/** what stands over the workbench: a refusal, a formula that is gone, a draft that moved */
export function DraftNotices({
  failure,
  vanished,
  moved,
  onDownload,
  onLeave,
  onKeepMine,
  onDiscard,
}: {
  readonly failure: string | null
  /** gone while there are edits here that nobody saved */
  readonly vanished: boolean
  readonly moved: boolean
  readonly onDownload: () => void
  readonly onLeave: () => void
  readonly onKeepMine: () => void
  readonly onDiscard: () => void
}) {
  return (
    <>
      {vanished ? (
        <div
          role="alert"
          data-testid="formula-gone"
          {...stylex.props(styles.notice, styles.noticeWarning, styles.noticeWrapping)}
        >
          <span {...stylex.props(styles.noticeWords, styles.noticeWordsWhole)}>
            <span {...stylex.props(styles.noticeTitle)}>{m.editor_goneTitle()}</span>
            {m.editor_goneEditsKept()}
          </span>
          <span {...stylex.props(w.spring)} />
          <Button variant="outline" size="xs" onClick={onDownload}>
            {m.editor_downloadCurrent()}
          </Button>
          <Button variant="outline" size="xs" onClick={onLeave}>
            {m.editor_goneBack()}
          </Button>
        </div>
      ) : null}
      {failure === null ? null : (
        <div
          role="alert"
          data-testid="formula-failure"
          {...stylex.props(styles.notice, styles.noticeDanger)}
        >
          {failure}
        </div>
      )}
      {moved ? (
        <div
          data-testid="formula-remote-moved"
          {...stylex.props(styles.notice, styles.noticeWarning, styles.noticeWrapping)}
        >
          <span {...stylex.props(styles.noticeWords, styles.noticeWordsWhole)}>
            <span {...stylex.props(styles.noticeTitle)}>{m.editor_remoteMoved()}</span>
            {m.editor_remoteMovedHint()}
          </span>
          <span {...stylex.props(w.spring)} />
          {/* The destructive way out is not the only one: what is written here
              can be kept and saved over the draft as it now stands, which is
              the decision the revision token exists for. */}
          <Button variant="outline" size="xs" onClick={onKeepMine}>
            {m.editor_keepMineAnyway()}
          </Button>
          <Button variant="outline" size="xs" onClick={onDiscard}>
            {m.editor_discardLocal()}
          </Button>
        </div>
      ) : null}
    </>
  )
}

/** the edits this browser kept, offered over the source rather than above it */
export function KeptDraft({
  kept,
  onTake,
  onDrop,
}: {
  readonly kept: LocalDraft
  readonly onTake: () => void
  readonly onDrop: () => void
}) {
  const locale = useLocale()
  return (
    <div
      data-testid="formula-local-draft"
      data-kept-at={kept.keptAt}
      {...stylex.props(styles.floating)}
    >
      <span {...stylex.props(styles.floatingWords)}>
        <span {...stylex.props(styles.noticeTitle)}>{m.editor_localDraftTitle()}</span>
        <span {...stylex.props(styles.chipQuiet)}>
          {m.editor_localDraftHint({
            when: shortWhen(new Date(kept.keptAt).toISOString(), locale),
          })}
        </span>
      </span>
      <span {...stylex.props(styles.floatingActions)}>
        <span {...stylex.props(w.spring)} />
        <Button variant="ghost" size="xs" onClick={onDrop}>
          {m.editor_localDraftDrop()}
        </Button>
        <Button variant="outline" size="xs" data-testid="formula-local-draft-take" onClick={onTake}>
          {m.editor_localDraftTake()}
        </Button>
      </span>
    </div>
  )
}
