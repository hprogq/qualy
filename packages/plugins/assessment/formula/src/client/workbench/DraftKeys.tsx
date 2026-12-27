import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { Kbd } from '@qualy/ui/kbd'
import { MoreHorizontalIcon } from 'lucide-react'
import type { FormulaDetail } from '../../api.ts'
import { Hinted } from './workbench-parts.tsx'
import * as m from '#messages'

// What becomes of the draft from here: saving it, while there is something to
// save, publishing it, and everything else that can be done with the whole of
// the formula.

const styles = stylex.create({
  key: { height: 34 },
  publish: { height: 34, minWidth: 62 },
  small: { height: 34, borderRadius: 9, paddingInline: 13, fontSize: 14 },
  wide: { width: '100%', height: 48, borderRadius: 10, fontSize: 16 },
  provenance: { maxWidth: '18rem', whiteSpace: 'normal', overflowWrap: 'anywhere' },
})

export function SaveKey({
  saving,
  shut,
  wide = false,
  onSave,
}: {
  readonly saving: boolean
  /** it cannot be saved now, and why is said elsewhere */
  readonly shut: boolean
  readonly wide?: boolean
  readonly onSave: () => void
}) {
  return (
    <Button
      variant={wide ? 'default' : 'outline'}
      data-testid="formula-save"
      disabled={saving || shut}
      onClick={onSave}
      className={stylex.props(wide ? styles.wide : styles.key).className}
    >
      {saving ? m.editor_draftSaving() : m.editor_save()}
      {wide || saving ? null : <Kbd>⌘ S</Kbd>}
    </Button>
  )
}

export function PublishKey({
  stops,
  small = false,
  onPublish,
}: {
  /** what stands in the way of publishing, in words; null where nothing does */
  readonly stops: string | null
  /** beside a name on a phone, away from the thumb */
  readonly small?: boolean
  readonly onPublish: () => void
}) {
  return (
    <Hinted hint={stops}>
      <Button
        data-testid="formula-publish-open"
        disabled={stops !== null}
        onClick={onPublish}
        className={stylex.props(small ? styles.small : styles.publish).className}
      >
        {m.editor_publishOpen()}
      </Button>
    </Hinted>
  )
}

export interface DraftActs {
  readonly onDetails: () => void
  readonly onDownload: () => void
  readonly onDelete: () => void
  readonly onArchive: () => void
  readonly onUnarchive: () => void
  /** to what became of it, where nothing else on the page leads there */
  readonly onVersions: (() => void) | null
}

export function DraftMenu({
  formula,
  copiedFrom,
  blank,
  acts,
}: {
  readonly formula: FormulaDetail
  /** where it was started from, when it was started from somebody else's */
  readonly copiedFrom: { readonly functionName: string; readonly releaseName: string } | null
  readonly blank: boolean
  readonly acts: DraftActs
}) {
  const archived = formula.status === 'archived'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          data-testid="formula-more"
          aria-label={m.editor_moreActions()}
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
        {acts.onVersions !== null && (
          <DropdownMenuItem data-testid="formula-versions-open" onSelect={acts.onVersions}>
            {m.history_title()}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem disabled={archived} onSelect={acts.onDetails}>
          {m.editor_detailsOpen()}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={blank} onSelect={acts.onDownload}>
          {m.editor_downloadCurrent()}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {formula.latestVersionNo === null ? (
          <DropdownMenuItem
            variant="destructive"
            data-testid="formula-delete"
            onSelect={acts.onDelete}
          >
            {m.editor_deleteFormula()}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={archived ? acts.onUnarchive : acts.onArchive}>
            {(archived ? m.editor_restoreFormula : m.editor_archiveFormula)()}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
