import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'
import {
  CheckIcon,
  HistoryIcon,
  MoreHorizontalIcon,
  PanelsTopLeftIcon,
  PencilIcon,
  SaveIcon,
  UploadIcon,
} from 'lucide-react'
import type { FormulaDetail } from '../../api.ts'
import { AskItems, AskMenu, type Askable } from './AskMenu.tsx'
import { WorkbenchBar } from './WorkbenchBar.tsx'
import { Hinted } from './workbench-parts.tsx'
import { workbenchStyles as w } from './workbench-styles.ts'
import * as m from '#messages'

// The bar over the draft: which formula it is and how it stands against what
// is saved and what is published, and everything that can be done with the
// whole of it.

const styles = stylex.create({
  // the formula's name, as a title: what it is called is a fact about the
  // formula rather than a field of the draft, and the press beside it opens
  // the one place where that fact and its description are written
  nameLine: { display: 'inline-flex', minWidth: 0, alignItems: 'center', gap: 4 },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    maxWidth: { default: '24rem', [breakpoints.phone]: '100%' },
    fontSize: { default: 15, [breakpoints.phone]: 17 },
    fontWeight: 600,
    letterSpacing: '-0.01em',
    color: tokens.foreground,
  },
  standing: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    whiteSpace: 'nowrap',
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  statusGroup: { display: 'inline-flex', alignItems: 'center', gap: 4 },
  statusDirty: { color: tokens.warningForeground },
  statusLink: {
    borderWidth: 0,
    cursor: 'pointer',
    fontFamily: 'inherit',
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: 2,
  },
  provenance: { maxWidth: '18rem', whiteSpace: 'normal', overflowWrap: 'anywhere' },
  nameEdit: {
    display: 'inline-flex',
    width: 24,
    height: 24,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0,
    borderRadius: 6,
    padding: 0,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    cursor: 'pointer',
  },
  // what a tablet's bar goes without, so the formula keeps its name
  roomy: { display: { default: null, [breakpoints.tablet]: 'none' } },
  wide: { width: '100%' },
  actionCount: {
    display: 'inline-flex',
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingInline: 5,
    borderRadius: '9999px',
    backgroundColor: tokens.surfaceMuted,
    fontSize: 11,
    fontWeight: 400,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.surfaceMutedForeground,
  },
})

export type SaveState = 'publishing' | 'saving' | 'dirty' | 'clean'

/** what both decisions stand on, wherever they are drawn */
export interface Deciding {
  readonly archived: boolean
  readonly blank: boolean
  readonly dirty: boolean
  readonly busy: boolean
  /** a proposal is up in the draft's place: what acts on the draft waits */
  readonly held: boolean
  /** the formula itself is gone */
  readonly vanished: boolean
}

/** saves the draft; as wide as its seat at the foot of a phone */
export function SaveKey({
  archived,
  dirty,
  busy,
  held,
  vanished,
  wide = false,
  onSave,
}: Deciding & { readonly wide?: boolean; readonly onSave: () => void }) {
  const hint = archived
    ? m.editor_saveArchivedHint()
    : held
      ? m.review_held()
      : busy
        ? null
        : dirty
          ? m.editor_saveShortcutHint()
          : m.editor_saveCleanHint()
  return (
    <Hinted hint={hint} wide={wide}>
      <Button
        variant="outline"
        size={wide ? 'lg' : 'sm'}
        data-testid="formula-save"
        disabled={archived || vanished || busy || held || !dirty}
        onClick={onSave}
        className={wide ? stylex.props(styles.wide).className : undefined}
      >
        {wide ? null : <SaveIcon aria-hidden {...stylex.props(styles.roomy)} />}
        {m.editor_save()}
      </Button>
    </Hinted>
  )
}

/** publishing is what the page is for, so it stands in the bar rather than in a menu */
export function PublishKey({
  archived,
  blank,
  busy,
  held,
  vanished,
  wide = false,
  onPublish,
}: Deciding & { readonly wide?: boolean; readonly onPublish: () => void }) {
  const hint = archived
    ? m.editor_saveArchivedHint()
    : held
      ? m.review_held()
      : blank
        ? m.publish_blankHint()
        : m.publish_hint()
  return (
    <Hinted hint={hint} wide={wide}>
      <Button
        size={wide ? 'lg' : 'sm'}
        data-testid="formula-publish-open"
        disabled={archived || vanished || busy || blank || held}
        onClick={onPublish}
        className={wide ? stylex.props(styles.wide).className : undefined}
      >
        {wide ? null : <UploadIcon aria-hidden {...stylex.props(styles.roomy)} />}
        {m.editor_publishOpen()}
      </Button>
    </Hinted>
  )
}

/** the way into the versions, which the bar of every view carries */
export function VersionsKey({
  narrow,
  count,
  disabled = false,
  onOpen,
}: {
  readonly narrow: boolean
  readonly count: number
  readonly disabled?: boolean
  readonly onOpen: () => void
}) {
  return (
    <Button
      variant="ghost"
      size={narrow ? 'icon-sm' : 'sm'}
      data-testid="formula-versions-open"
      aria-label={m.history_title()}
      disabled={disabled}
      onClick={onOpen}
    >
      <HistoryIcon aria-hidden />
      {narrow ? null : <span {...stylex.props(styles.roomy)}>{m.history_title()}</span>}
      {narrow || count === 0 ? null : <span {...stylex.props(styles.actionCount)}>{count}</span>}
    </Button>
  )
}

export function DraftBar({
  formula,
  copiedFrom,
  versionCount,
  narrow,
  navigation,
  onNavigation,
  titleRef,
  assistant,
  deciding,
  saveState,
  relation,
  proposal,
  onSave,
  onPublish,
  onVersions,
  onRelease,
  onDetails,
  onStarter,
  onDownload,
  onDelete,
  onArchive,
  onUnarchive,
}: {
  readonly formula: FormulaDetail
  /** where it was started from, when it was started from somebody else's */
  readonly copiedFrom: { readonly functionName: string; readonly releaseName: string } | null
  readonly versionCount: number
  readonly narrow: boolean
  /** the shell's own bar is shown above this one */
  readonly navigation: boolean
  readonly onNavigation: (shown: boolean) => void
  readonly titleRef: (node: HTMLElement | null) => void
  /** there is an assistant to ask */
  readonly assistant: boolean
  readonly deciding: Deciding
  readonly saveState: SaveState
  /** the saved draft against the latest publication */
  readonly relation: 'same' | 'ahead' | 'none'
  /** what the proposal in the draft's place is called */
  readonly proposal: string | null
  readonly onSave: () => void
  readonly onPublish: () => void
  readonly onVersions: () => void
  readonly onRelease: (versionNo: number) => void
  readonly onDetails: () => void
  readonly onStarter: () => void
  readonly onDownload: () => void
  readonly onDelete: () => void
  readonly onArchive: () => void
  readonly onUnarchive: () => void
}) {
  const { archived, blank, dirty, held } = deciding
  const { latestVersionNo, latestReleaseName } = formula
  const askable = assistant && !archived && !held && formula.draft.source.trim() !== ''
  const ask: Askable = { ...formula, dirty }

  const title = (
    <span {...stylex.props(styles.nameLine)}>
      <span title={formula.name} {...stylex.props(styles.name)}>
        {formula.name}
      </span>
      {archived || held ? null : (
        <button
          type="button"
          data-testid="formula-details-open"
          aria-label={m.editor_detailsOpen()}
          title={m.editor_detailsOpen()}
          onClick={onDetails}
          {...stylex.props(styles.nameEdit)}
        >
          <PencilIcon size={13} aria-hidden />
        </button>
      )}
    </span>
  )

  const standing =
    proposal !== null ? (
      <span
        data-testid="formula-reviewing"
        title={m.review_statusUnapplied()}
        {...stylex.props(w.standing, w.standingProposal)}
      >
        {proposal}
      </span>
    ) : (
      <span data-testid="formula-standing" {...stylex.props(styles.standing)}>
        <span
          data-testid="formula-save-state"
          data-state={saveState}
          data-release={relation}
          role="status"
          {...stylex.props(
            styles.statusGroup,
            saveState === 'dirty' && w.standing,
            saveState === 'dirty' && w.standingQuiet,
            saveState === 'dirty' && styles.statusDirty,
          )}
        >
          {saveState !== 'clean' ? (
            {
              publishing: m.editor_draftPublishing,
              saving: m.editor_draftSaving,
              dirty: m.editor_draftDirty,
            }[saveState]()
          ) : (
            <>
              <CheckIcon size={13} aria-hidden />
              {narrow ? (
                <VisuallyHidden>{m.editor_draftClean()}</VisuallyHidden>
              ) : (
                m.editor_draftClean()
              )}
            </>
          )}
        </span>
        {archived ? (
          <span {...stylex.props(w.standing, w.standingOutline)}>{m.status_archived()}</span>
        ) : saveState !== 'clean' ? null : latestVersionNo === null ? (
          <span {...stylex.props(w.standing, w.standingQuiet)}>{m.list_versionNone()}</span>
        ) : (
          <button
            type="button"
            data-testid="formula-latest-release"
            data-release={relation}
            title={m.editor_latestReleaseIs({ name: latestReleaseName ?? '' })}
            aria-description={m.editor_openRelease({ name: latestReleaseName ?? '' })}
            onClick={() => onRelease(latestVersionNo)}
            {...stylex.props(
              w.standing,
              relation === 'same' ? w.standingGood : w.standingQuiet,
              relation === 'ahead' && styles.statusDirty,
              styles.statusLink,
            )}
          >
            {{
              same: m.editor_draftMatchesRelease,
              ahead: m.editor_draftUnpublished,
              none: m.editor_headerPublished,
            }[relation]()}
          </button>
        )}
      </span>
    )

  const versions = (
    <VersionsKey narrow={narrow} count={versionCount} disabled={held} onOpen={onVersions} />
  )
  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          data-testid="formula-more"
          aria-label={m.editor_moreActions()}
          disabled={held}
        >
          <MoreHorizontalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {copiedFrom === null ? null : (
          <DropdownMenuLabel {...stylex.props(styles.provenance)}>
            {m.templates_copiedFrom({
              name: copiedFrom.functionName,
              release: copiedFrom.releaseName,
            })}
          </DropdownMenuLabel>
        )}
        {narrow && askable ? (
          <>
            <DropdownMenuLabel>{m.ask_menu()}</DropdownMenuLabel>
            <AskItems {...ask} />
            <DropdownMenuSeparator />
          </>
        ) : null}
        <DropdownMenuItem disabled={archived} onSelect={onDetails}>
          {m.editor_detailsOpen()}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={archived} onSelect={onStarter}>
          {m.editor_loadExample()}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={blank} onSelect={onDownload}>
          {m.editor_downloadCurrent()}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {latestVersionNo === null ? (
          <DropdownMenuItem variant="destructive" data-testid="formula-delete" onSelect={onDelete}>
            {m.editor_deleteFormula()}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={archived ? onUnarchive : onArchive}>
            {(archived ? m.editor_restoreFormula : m.editor_archiveFormula)()}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  return (
    <WorkbenchBar
      narrow={narrow}
      backLabel={m.list_title()}
      titleRef={titleRef}
      title={title}
      badge={standing}
      actions={
        <>
          {navigation && askable ? <AskMenu joined={false} {...ask} /> : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                data-testid="formula-layout"
                title={m.workbench_layout()}
                aria-label={m.workbench_layout()}
              >
                <PanelsTopLeftIcon aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuCheckboxItem
                checked={navigation}
                onCheckedChange={onNavigation}
                data-testid="formula-navigation"
              >
                {m.workbench_showNavigation()}
              </DropdownMenuCheckboxItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {versions}
          <SaveKey {...deciding} onSave={onSave} />
          <PublishKey {...deciding} onPublish={onPublish} />
          {menu}
        </>
      }
      // a phone has the two decisions at its foot
      phoneActions={versions}
      phoneMenu={menu}
      shellMenu={askable ? <AskMenu joined {...ask} /> : null}
    />
  )
}
