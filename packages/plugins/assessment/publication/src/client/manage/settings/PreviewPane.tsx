import * as stylex from '@stylexjs/stylex'
import { Maximize2Icon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { PublicationDetail, PublicationStage } from '../../api.ts'
import { PaperMark, type PaperPart } from '../../paper/mark.ts'
import { AsSomebody } from '../AsSomebody.tsx'
import type { Settings } from './edited.ts'
import { PersonChoice } from './PersonChoice.tsx'
import type { Somebody } from './use-anybody.ts'
import * as m from '#messages'

// The page people will read, beside the settings it is decided by: as
// anybody in it, at a desk or on a phone, and what is being decided outlined.

const styles = stylex.create({
  pane: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 5%, ${tokens.background})`,
  },
  bar: {
    display: 'flex',
    minHeight: 54,
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
    paddingBlock: 8,
    paddingInline: 22,
  },
  name: { fontSize: 13, color: tokens.mutedForeground },
  space: { flexGrow: 1 },
  glyph: { width: 16, height: 16 },
  desk: {
    minHeight: 0,
    flexGrow: 1,
    flexBasis: 0,
    marginInline: 22,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    borderStartStartRadius: 12,
    borderStartEndRadius: 12,
    backgroundColor: tokens.surface,
    boxShadow: tokens.elevation2,
  },
  hand: {
    width: 336,
    marginInline: 'auto',
    borderStartStartRadius: 26,
    borderStartEndRadius: 26,
    borderWidth: 7,
    borderBlockEndWidth: 0,
    borderStyle: 'solid',
    borderColor: tokens.surface,
  },
})

export type Device = 'desk' | 'hand'
/** how large the page is drawn: a desk's whole width in the room beside the settings */
const ZOOM = { desk: 0.68, hand: 336 / 390 } as const

export function PreviewPane({
  publication,
  settings,
  stages,
  person,
  device,
  mark,
  onPerson,
  onDevice,
  onWhole,
}: {
  publication: PublicationDetail
  settings: Settings
  stages: readonly PublicationStage[]
  /** null while it is not known who there is */
  person: Somebody | null
  device: Device
  /** what the settings that are open are about */
  mark: PaperPart | null
  onPerson: (person: Somebody) => void
  onDevice: (device: Device) => void
  onWhole: () => void
}) {
  return (
    <section aria-label={m.act_preview()} {...stylex.props(styles.pane)}>
      <div {...stylex.props(styles.bar)}>
        <span {...stylex.props(styles.name)}>{m.preview_identity()}</span>
        {person !== null && (
          <PersonChoice publicationId={publication.id} person={person} onChoose={onPerson} />
        )}
        <span {...stylex.props(styles.space)} />
        <ToggleGroup
          aria-label={m.preview_device()}
          size="sm"
          value={device}
          onValueChange={(next) => onDevice(next as Device)}
        >
          <ToggleGroupItem value="desk">{m.preview_desk()}</ToggleGroupItem>
          <ToggleGroupItem value="hand">{m.preview_hand()}</ToggleGroupItem>
        </ToggleGroup>
        <Button variant="ghost" size="icon-sm" aria-label={m.preview_whole()} onClick={onWhole}>
          <Maximize2Icon aria-hidden {...stylex.props(styles.glyph)} />
        </Button>
      </div>
      <div
        data-testid="preview"
        data-device={device}
        {...stylex.props(styles.desk, device === 'hand' && styles.hand)}
      >
        {person !== null && (
          <div style={{ zoom: ZOOM[device] }}>
            <PaperMark value={mark}>
              <AsSomebody
                key={device}
                publication={publication}
                participantId={person.participantId}
                settings={settings}
                stages={stages}
                compact={device === 'hand'}
              />
            </PaperMark>
          </div>
        )}
      </div>
    </section>
  )
}
