import * as stylex from '@stylexjs/stylex'
import { CheckIcon, ClockIcon, FileTextIcon, PlusIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { type ItemDto, recordedOnly } from '../model.ts'
import type { Filing, Viewer } from './model.ts'

const PHONE = '@media (max-width: 767.98px)'

const styles = stylex.create({
  tray: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 10,
    paddingInline: 16,
    paddingTop: { default: 88, [PHONE]: 56 },
    paddingBottom: 56,
    textAlign: 'center',
  },
  trayMark: {
    display: 'inline-flex',
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9999,
    backgroundColor: tokens.surfaceMuted,
    color: tokens.surfaceMutedForeground,
  },
  trayIcon: { width: 17, height: 17 },
  trayTitle: { margin: 0, fontSize: 14.5, fontWeight: 600 },
  trayHint: {
    margin: 0,
    maxWidth: '30em',
    fontSize: 13,
    lineHeight: 1.6,
    color: tokens.mutedForeground,
    textWrap: 'pretty',
  },
  trayHeld: { color: tokens.surfaceMutedForeground },
})

/** why a question's list stands empty, and the way in where there is one */
export function Tray({
  viewer,
  keyed,
  item,
  filing,
  busy,
  label,
  onFile,
}: {
  viewer: Viewer
  /** whether the way in is offered here; on a phone the bar at the foot has it */
  keyed: boolean
  item: ItemDto
  filing: Filing | null
  busy: boolean
  label: string
  onFile: () => void
}) {
  const granted = item.itemType === 'constant'
  const recorded = recordedOnly(item)
  const title = granted
    ? m.paper_emptyGranted
    : recorded
      ? m.paper_emptyRecorded
      : m.paper_emptyTitle
  // a stage that has shut filing is said as why, in place of the key
  const held = viewer === 'owner' && filing !== null && filing.mayAdd && filing.shut
  const hint = granted
    ? m.paper_emptyGrantedHint
    : recorded
      ? viewer === 'owner'
        ? m.entries_recordedHint
        : m.paper_emptyRecordedHint
      : item.status === 'voided'
        ? m.entry_itemVoided
        : viewer === 'staff'
          ? m.entries_staffEmptyHint
          : filing !== null && !filing.mayAdd
            ? // nothing to press here, for now or for good: an empty list
              // must not invite a filing the page will not offer
              m.entries_notOpen
            : filing?.declared === true
              ? m.entries_declareHint
              : m.paper_emptyHint
  const icon = stylex.props(styles.trayIcon)
  return (
    <div
      {...stylex.props(styles.tray)}
      data-testid="entries-tray"
      data-kind={granted ? 'granted' : recorded ? 'recorded' : 'filing'}
      data-reason={held ? (filing.reason ?? '') : undefined}
      data-said={held ? (filing.why?.said ?? '') : undefined}
    >
      <span {...stylex.props(styles.trayMark)}>
        {granted ? (
          <CheckIcon aria-hidden {...icon} />
        ) : recorded ? (
          <ClockIcon aria-hidden {...icon} />
        ) : (
          <FileTextIcon aria-hidden {...icon} />
        )}
      </span>
      <p {...stylex.props(styles.trayTitle)}>{title()}</p>
      <p {...stylex.props(styles.trayHint, held && styles.trayHeld)}>
        {held && filing.why !== null ? filing.why.message(filing.why.values) : hint()}
      </p>
      {keyed && filing !== null && filing.mayAdd && !filing.shut && (
        <Button
          data-testid="file-claim"
          data-gate={filing.gate}
          size="sm"
          disabled={busy}
          onClick={onFile}
        >
          <PlusIcon aria-hidden />
          {label}
        </Button>
      )}
    </div>
  )
}
