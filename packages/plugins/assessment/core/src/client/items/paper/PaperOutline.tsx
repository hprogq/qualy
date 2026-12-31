import * as stylex from '@stylexjs/stylex'
import { PlusIcon } from 'lucide-react'
import { Bone, type OutlineLine, OutlineRows, Wave } from '@qualy/ui/outline'
import { usePageRouteParams } from '@qualy/web-runtime'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { BackToContents } from '../../contents/BackToContents.tsx'
import {
  FolioOutline,
  HandBlock,
  HandHead,
  HandLevel,
  HandTabs,
  OutlineKey,
  OutlineSeek,
} from '../../outline/FolioOutline.tsx'
import type { PaperPlace } from '../place.ts'
import { paperTable } from './shape.stylex.ts'
import * as m from '#messages'

// The questions of a round before any of them is known, as the address says
// they are going to be read.

const styles = stylex.create({
  room: { containerName: paperTable.name, containerType: 'inline-size' },
  line: {
    display: 'grid',
    boxSizing: 'border-box',
    height: 44,
    alignItems: 'center',
    gridTemplateColumns: {
      default: paperTable.columns,
      [paperTable.middling]: paperTable.columnsMiddling,
      [paperTable.narrow]: paperTable.columnsNarrow,
    },
    columnGap: { default: 20, [paperTable.middling]: 16, [paperTable.narrow]: 14 },
    paddingInline: { default: 28, [paperTable.narrow]: 20 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  head: {
    height: 38,
    borderBlockEndColor: tokens.border,
    fontSize: 13,
    fontWeight: 600,
    whiteSpace: 'nowrap',
    backgroundColor: tokens.surfaceInset,
  },
  end: { textAlign: 'end' },
  by: { display: { default: 'block', [paperTable.narrow]: 'none' }, paddingInlineStart: 12 },
  claims: {
    display: { default: 'block', [paperTable.middling]: 'none', [paperTable.narrow]: 'none' },
  },
  deep: { paddingInlineStart: 20 },
  fades: { maskImage: 'linear-gradient(to bottom, #000 38%, transparent 96%)' },
  facts: { display: 'flex', height: 26, alignItems: 'center', gap: 28 },
})

const LINES: readonly OutlineLine[] = [
  { w: 56, tall: true },
  { w: 56, tall: true },
  { w: 78, head: true, figure: true },
  { w: 92, deep: true },
  { w: 64, deep: true },
  { w: 76, deep: true },
  { w: 104, deep: true },
  { w: 58, head: true, figure: true },
  { w: 88, deep: true },
  { w: 116, deep: true },
  { w: 70, deep: true },
  { w: 96, deep: true },
]
const NAMES = [96, 128, 84, 108, 148, 92, 120, 76, 112, 136, 88]

/** the table of the paper with its lines still to come */
export function PaperTableOutline() {
  return (
    <div aria-hidden {...stylex.props(styles.room)}>
      <div {...stylex.props(styles.line, styles.head)}>
        <span>{m.items_name()}</span>
        <span>{m.items_scoringMethod()}</span>
        <span {...stylex.props(styles.end)}>{m.paper_most()}</span>
        <span {...stylex.props(styles.end)}>{m.items_ceiling()}</span>
        <span {...stylex.props(styles.by)}>{m.items_channels()}</span>
        <span>{m.items_structureColChain()}</span>
        <span {...stylex.props(styles.end, styles.claims)}>{m.paper_claims()}</span>
      </div>
      <div {...stylex.props(styles.fades)}>
        {NAMES.map((width, at) => {
          const group = at === 0 || at === 6
          return (
            <Wave key={at} at={at} xstyle={styles.line}>
              <span {...stylex.props(!group && styles.deep)}>
                <Bone w={width} h={group ? 13 : 12} />
              </span>
              <span>{!group && <Bone w={[72, 96, 64][at % 3]!} h={10} />}</span>
              <span>{!group && <Bone w={14} h={10} end />}</span>
              <Bone w={18} h={10} end />
              <span {...stylex.props(styles.by)}>{!group && <Bone w={64} h={10} />}</span>
              <span>{!group && <Bone w={[88, 52, 104][at % 3]!} h={10} />}</span>
              <span {...stylex.props(styles.claims)}>{!group && <Bone w={26} h={10} end />}</span>
            </Wave>
          )
        })}
      </div>
    </div>
  )
}

export function PaperOutline({ place, quiet = false }: { place: PaperPlace; quiet?: boolean }) {
  const { batchId } = usePageRouteParams('batchId')
  const names = [m.items_structureStatusAll(), m.items_statusDraft(), m.paper_due()]
  const known =
    place.view === 'all' ? m.paper_all() : place.view === 'record' ? m.paper_record() : undefined
  return (
    <FolioOutline
      quiet={quiet}
      page={m.items_tab()}
      contents={m.paper_contents()}
      note={m.items_groupCap()}
      lines={LINES}
      title={known}
      tools={
        place.view === 'all' ? (
          <>
            <OutlineSeek hint={m.items_structureSearch()} wide={240} />
            <OutlineKey main icon={PlusIcon} name={m.items_structureNew()} />
          </>
        ) : undefined
      }
      under={
        place.view === 'record' ? undefined : (
          <div {...stylex.props(styles.facts)}>
            {[84, 62, 56, 118].map((width) => (
              <Bone key={width} w={width} h={10} />
            ))}
          </div>
        )
      }
      {...(place.view === 'all' ? { tabs: { names, chosen: 0 } } : {})}
      hand={
        place.view === 'all' ? (
          <HandHead
            name={m.items_tab()}
            bare
            keys={<OutlineKey bare icon={PlusIcon} name={m.items_structureNew()} />}
          >
            <HandBlock room={4}>
              <Bone w={148} h={16} />
            </HandBlock>
            <HandBlock row room={14}>
              <OutlineSeek hint={m.items_structureSearch()} />
            </HandBlock>
            <HandTabs names={names} chosen={0} />
            <OutlineRows height={66} />
          </HandHead>
        ) : (
          <>
            <HandLevel
              name={known}
              back={(key) => (
                <BackToContents
                  page="assessment/batch-items"
                  batchId={batchId}
                  label={m.items_back()}
                  {...key}
                />
              )}
            />
            <OutlineRows height={66} />
          </>
        )
      }
    >
      <PaperTableOutline />
    </FolioOutline>
  )
}
