import * as stylex from '@stylexjs/stylex'
import { DownloadIcon, PlusIcon, UploadIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { FolioHead } from '@qualy/ui/folio'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PartKeys, PartStrip } from '../table/PartBar.tsx'
import type { StaffDeed } from './deeds.ts'
import { headParts } from './head-parts.tsx'
import { isSought } from './reads.ts'
import { StaffSeek } from './StaffSeek.tsx'
import { unitOpen } from './units.ts'
import type { StaffGo } from './use-staff-go.ts'
import type { Staff } from './use-staff.ts'
import * as m from '#messages'

// The head of the sheet: whose staff this is, the field that finds one of
// them, what may be brought in or taken away, and how all of them stand.

const styles = stylex.create({
  line: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 6,
    rowGap: 4,
    minHeight: 28,
  },
  grow: { flexGrow: 1 },
  told: { fontSize: 13, color: tokens.surfaceMutedForeground },
  many: { fontWeight: 600, color: tokens.foreground, fontVariantNumeric: 'tabular-nums' },
  missing: { fontSize: 13, color: tokens.warningForeground },
  clear: {
    height: 28,
    marginInlineEnd: -8,
    paddingInline: 8,
    fontSize: 13,
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)`,
    textUnderlineOffset: 4,
  },
  strip: { marginBlockStart: 8, marginBlockEnd: 4 },
})

/** how many of the people a filter leaves, and the way back to all of them */
export function Narrowed({ work, go }: { work: Staff; go: StaffGo }) {
  const { place, people, missing } = work
  const page = people.data
  if (place.tab !== 'people' || !isSought(place) || page === undefined) return null
  return (
    <>
      {missing.length > 0 && (
        <span title={missing.join(m.records_pause())} {...stylex.props(styles.missing)}>
          {m.access_missing({ count: missing.length })}
        </span>
      )}
      <span role="status" data-testid="narrowed" {...stylex.props(styles.told)}>
        {m.queue_narrowed()}{' '}
        <span {...stylex.props(styles.many)}>{m.queue_many({ count: page.total })}</span>{' '}
        {m.people_word()}
      </span>
      <Button variant="ghost" onClick={go.clear} className={stylex.props(styles.clear).className}>
        {m.queue_clear()}
      </Button>
    </>
  )
}

export function StaffHead({
  work,
  go,
  onDeed,
}: {
  work: Staff
  go: StaffGo
  onDeed: (deed: StaffDeed) => void
}) {
  const { place, over } = work
  const acts = place.tab === 'acts'
  const unit = unitOpen(work)
  const head = headParts(work, go)
  return (
    <FolioHead
      page={m.access_tab()}
      title={acts ? m.access_tabActs() : (unit?.name ?? m.access_everybody())}
      {...(unit === null || unit.above.length === 0 ? {} : { crumb: unit.above.join(' / ') })}
      contentsLabel={m.access_units()}
      tools={
        <>
          <StaffSeek work={work} go={go} />
          {!acts && (
            <Button variant="outline" onClick={() => onDeed({ kind: 'export', whom: null })}>
              <DownloadIcon aria-hidden />
              {m.records_export()}
            </Button>
          )}
          {!acts && !over && (
            <>
              <Button variant="outline" onClick={() => onDeed({ kind: 'import' })}>
                <UploadIcon aria-hidden />
                {m.access_import()}
              </Button>
              <Button onClick={() => onDeed({ kind: 'grant', begun: {} })}>
                <PlusIcon aria-hidden />
                {m.access_grant()}
              </Button>
            </>
          )}
        </>
      }
    >
      {acts ? null : (
        <>
          <div {...stylex.props(styles.line)}>
            {head !== null && head.parts.length > 0 && (
              <PartKeys
                label={m.access_byStanding()}
                parts={head.parts}
                chosen={head.chosen}
                onToggle={head.onToggle}
              />
            )}
            <span {...stylex.props(styles.grow)} />
            {over && <span {...stylex.props(styles.told)}>{m.access_over()}</span>}
            <Narrowed work={work} go={go} />
          </div>
          {head !== null && (
            <div {...stylex.props(styles.strip)}>
              <PartStrip parts={head.parts} chosen={head.chosen} />
            </div>
          )}
        </>
      )}
    </FolioHead>
  )
}
