'use client'

import * as stylex from '@stylexjs/stylex'
import { Bone, OutlineRows, OutlineStrip, OutlineTable } from '@qualy/ui/outline'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import {
  FolioOutline,
  HandBlock,
  HandHead,
  OutlineKey,
  OutlineSeek,
} from '../../outline/FolioOutline.tsx'
import type { DeskPlace } from './reads.ts'
import * as m from '#messages'

// What waits for a reviewer, before it is here.

const styles = stylex.create({
  ways: {
    display: 'flex',
    height: 40,
    marginInline: layout.pageGutter,
    marginBlockStart: 12,
    alignItems: 'center',
    borderRadius: 20,
    fontSize: 15,
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  way: { flexGrow: 1, flexBasis: '0%', textAlign: 'center' },
  wayOn: { fontWeight: 600, color: tokens.foreground },
  chips: { display: 'flex', gap: 8, overflow: 'hidden' },
  // the units it can be narrowed to stand at the end of the names over the strip
  under: { position: 'relative', boxSizing: 'border-box', height: 72, paddingBlockStart: 4 },
  units: { position: 'absolute', insetBlockStart: 0, insetInlineEnd: 0 },
})

const VIEWS = ['waiting', 'asked', 'done'] as const

export function DeskOutline({
  place,
  quiet = false,
}: {
  place: Pick<DeskPlace, 'view' | 'itemId'>
  /** the section it stands in says already that it waits */
  quiet?: boolean
}) {
  const words = [m.queue_waiting(), m.queue_asked(), m.queue_done()]
  const at = Math.max(0, VIEWS.indexOf(place.view as (typeof VIEWS)[number]))
  return (
    <FolioOutline
      quiet={quiet}
      page={m.review_tab()}
      contents={m.queue_contents()}
      note={<Bone w={62} h={18} />}
      title={place.itemId === null ? words[at] : undefined}
      crumb={place.itemId !== null}
      under={
        <div {...stylex.props(styles.under)}>
          <OutlineStrip legend={3} />
          <span {...stylex.props(styles.units)}>
            <Bone w={98} h={34} />
          </span>
        </div>
      }
      foot
      tools={
        <>
          <OutlineSeek hint={m.queue_findHint()} wide={230} />
          <OutlineKey name={m.queue_begin()} main />
        </>
      }
      hand={
        <HandHead name={m.review_tab()} keys={<OutlineKey name={m.queue_begin()} main />}>
          <div {...stylex.props(styles.ways)}>
            {words.map((word, way) => (
              <span key={word} {...stylex.props(styles.way, way === at && styles.wayOn)}>
                {word}
              </span>
            ))}
          </div>
          <HandBlock row>
            <OutlineSeek hint={m.queue_findHint()} />
          </HandBlock>
          <HandBlock>
            <div {...stylex.props(styles.chips)}>
              {[92, 168, 110].map((wide) => (
                <Bone key={wide} w={wide} h={36} />
              ))}
            </div>
          </HandBlock>
          <HandBlock>
            <OutlineStrip legend={3} pieces={48} />
          </HandBlock>
          <OutlineRows lead="ring" />
        </HandHead>
      }
    >
      <OutlineTable
        facts={place.view === 'waiting'}
        columns={[
          { name: m.queue_person(), width: 173, beside: true },
          { name: m.queue_item(), width: 132 },
          { name: m.queue_called(), width: 202 },
          { name: m.queue_round(), width: 115 },
          { name: m.queue_filed(), width: 148 },
          { name: m.queue_waited(), width: 165, lead: 'ring' },
        ]}
      />
    </FolioOutline>
  )
}
