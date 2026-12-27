'use client'

import * as stylex from '@stylexjs/stylex'
import { Bone, OutlineRows, OutlineStrip, OutlineTable } from '@qualy/ui/outline'
import {
  FolioOutline,
  HandBlock,
  HandHead,
  OutlineKey,
  OutlineSeek,
  OutlineWays,
} from '../../outline/FolioOutline.tsx'
import { HandUntil, KnownUntil } from '../../times/KnownUntil.tsx'
import type { DeskPlace } from './reads.ts'
import * as m from '#messages'

// What waits for a reviewer, before it is here.

const styles = stylex.create({
  chips: { display: 'flex', gap: 8, overflow: 'hidden' },
  // the units it can be narrowed to stand at the end of the names over the strip
  under: { position: 'relative', boxSizing: 'border-box', height: 66, paddingBlockStart: 2 },
  units: { position: 'absolute', insetBlockStart: 8, insetInlineEnd: 0 },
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
  const at = Math.max(0, VIEWS.indexOf(place.view))
  return (
    <FolioOutline
      quiet={quiet}
      page={m.review_tab()}
      contents={m.queue_contents()}
      note={<Bone w={62} h={18} />}
      title={place.itemId === null ? words[at] : undefined}
      {...(place.view === 'waiting'
        ? { known: <KnownUntil code="assessment.review.process" /> }
        : {})}
      crumb={place.itemId !== null}
      under={
        <div {...stylex.props(styles.under)}>
          <OutlineStrip legend={3} />
          <span {...stylex.props(styles.units)}>
            <Bone w={72} h={13} />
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
          <HandBlock room={14}>
            <OutlineWays names={words} chosen={at} />
          </HandBlock>
          <HandBlock row room={14}>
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
          {place.view === 'waiting' && <HandUntil code="assessment.review.process" />}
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
