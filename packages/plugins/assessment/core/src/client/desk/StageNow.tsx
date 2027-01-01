import { useEffect, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import { CalendarRangeIcon, FileTextIcon, FilterIcon } from 'lucide-react'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { entrance } from '@qualy/ui/entrance'
import { Bone, OutlineStrip } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { FlowStage } from '../batch/flow.ts'
import { sayAtFront } from '../batch/front-says.ts'
import { useWhen } from '@qualy/web-runtime/when'
import { OPERATION_ORDER, PERMISSION_WORDS } from '../phase/operation-words.ts'
import { RoundStrip } from '../times/marks.tsx'
import { openTimes } from '../times/open.ts'
import { scaleOf } from '../times/scale.ts'
import type { Stand } from '../times/stand.ts'
import { NoteKey } from './DeskNote.tsx'
import type { DrawnNote } from './DeskNote.tsx'
import { StandDial } from './StandDial.tsx'
import { scopeOf } from './stages.ts'
import { desk as at } from './widths.stylex.ts'
import * as m from '#messages'

// Where the round is, in words: the stage in force, when it runs, what was
// written about it and what may be done in it now.
//
// Beside it, where the page is wide enough, stands the time (TimeSide). Where
// it is not, two keys open what that column holds. A phone has the strip of the
// whole round in it, as the rail of a desk does at its head.

const styles = stylex.create({
  part: {
    paddingInline: { default: 0, [breakpoints.phone]: layout.pageGutter },
    paddingBlockStart: { default: 0, [breakpoints.phone]: 18 },
  },
  split: { display: 'flex', alignItems: 'center', gap: 36 },
  words: { minWidth: 0, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  // the dial stands in the column beside, where there is one
  dial: { display: { default: 'block', [at.beside]: 'none' }, flexShrink: 0 },
  name: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 12,
    margin: 0,
    fontSize: 30,
    lineHeight: '40px',
    fontWeight: 600,
    letterSpacing: '-0.025em',
    textWrap: 'var(--q-tidy-wrap)',
    overflowWrap: 'anywhere',
  },
  here: {
    fontSize: 14,
    lineHeight: '20px',
    fontWeight: 500,
    letterSpacing: 0,
    color: tokens.mutedForeground,
    whiteSpace: 'nowrap',
  },
  meta: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 16,
    margin: 0,
    marginBlockStart: 3,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  says: {
    maxWidth: { default: '46em', [breakpoints.phone]: 'none' },
    margin: 0,
    marginBlockStart: { default: 12, [breakpoints.phone]: 16 },
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: { default: '22px', [breakpoints.phone]: '23px' },
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
    whiteSpace: 'pre-line',
  },
  scope: {
    display: 'flex',
    gap: 6,
    margin: 0,
    marginBlockStart: 8,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '20px',
    fontWeight: 500,
    overflowWrap: 'anywhere',
  },
  scopeGlyph: {
    width: 13,
    height: 13,
    flexShrink: 0,
    marginBlockStart: 4,
    color: tokens.mutedForeground,
  },
  opens: {
    display: 'flex',
    gap: 12,
    margin: 0,
    marginBlockStart: 8,
    fontSize: 13.5,
    lineHeight: '21px',
  },
  opensWord: { flexShrink: 0, color: tokens.mutedForeground },
  opensList: { fontWeight: 500, textWrap: 'var(--q-tidy-wrap)' },
  keys: { display: 'flex', flexWrap: 'wrap', gap: 8, marginBlockStart: 18 },
  keysOthers: { display: { default: 'flex', [at.beside]: 'none' } },
  // what the column beside holds, behind keys where there is none
  others: { display: { default: 'contents', [at.beside]: 'none' } },
  // ---- on a phone ----
  top: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: 12,
    margin: 0,
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
  },
  line: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: 14,
    marginBlockStart: 2,
  },
  phoneName: {
    minWidth: 0,
    margin: 0,
    fontSize: 25,
    lineHeight: '34px',
    fontWeight: 600,
    letterSpacing: '-0.022em',
    overflowWrap: 'anywhere',
  },
  left: {
    fontSize: 17,
    lineHeight: '26px',
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
  },
  soon: { color: tokens.warningForeground },
  strip: {
    display: 'grid',
    width: '100%',
    gap: 7,
    marginBlockStart: 14,
    borderRadius: tokens.radiusSm,
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 4px ${tokens.focusRing}` },
  },
  ends: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: 12,
    fontSize: 13,
    lineHeight: '18px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  next: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  pair: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(0, 1fr))',
    gridAutoFlow: 'column',
    gridAutoColumns: 'minmax(0, 1fr)',
    gap: 10,
    marginBlockStart: 18,
  },
  thumb: { height: 44, width: '100%', paddingInline: 8, fontSize: 15 },
  go: { height: 46, width: '100%', marginBlockStart: 10, fontSize: 15 },
  bones: { display: 'grid', gap: 14, paddingBlockEnd: 6 },
})

/** how many pieces the round is drawn in across a phone */
const PIECES = 34

export interface StageNowProps {
  stages: readonly FlowStage[]
  stand: Stand
  note: { readonly text: string; readonly drawn: DrawnNote['drawn'] | undefined } | null
  /** the page is come to: its words come after the ring, which goes over them to its place */
  comes: boolean
  /** the way to the reader's own claims; null for whoever has none here */
  onFile: (() => void) | null
}

/** what the managers wrote of the stage, and whom and what it is for */
function Says({ stage }: { stage: FlowStage | null }) {
  const listed = useList()
  if (stage === null) return null
  return (
    <>
      {stage.description.trim() !== '' && <p {...stylex.props(styles.says)}>{stage.description}</p>}
      {scopeOf(stage, listed).map((says) => (
        <p key={says} data-testid="stage-only" {...stylex.props(styles.scope)}>
          <FilterIcon aria-hidden {...stylex.props(styles.scopeGlyph)} />
          {says}
        </p>
      ))}
    </>
  )
}

const goWord = () => (
  <>
    <FileTextIcon aria-hidden />
    {m.desk_goFile()}
  </>
)

function AtDesk({ stages, stand, note, comes, onFile }: StageNowProps) {
  const when = useWhen()
  const listed = useList()
  const { stage } = stand
  const opens =
    stage === null
      ? null
      : OPERATION_ORDER.filter((code) => stage.operations?.includes(code) === true)
  const span =
    stage === null
      ? stand.ends
      : stage.at === null
        ? null
        : stage.until !== null
          ? m.desk_span({ from: when.moment(stage.at), to: when.until(stage.until) })
          : stand.index === stages.length - 1
            ? m.times_from({ at: when.moment(stage.at) })
            : m.desk_openEnded({ at: when.moment(stage.at) })
  return (
    <div {...stylex.props(styles.split)}>
      <div {...stylex.props(styles.words, comes && entrance.rises(0, '70ms'))}>
        <h1 {...stylex.props(styles.name)}>
          {stand.name}
          {stage !== null && <span {...stylex.props(styles.here)}>{m.times_here()}</span>}
        </h1>
        <p {...stylex.props(styles.meta)}>
          {stage !== null && (
            <span>{m.times_place({ index: stand.index + 1, count: stages.length })}</span>
          )}
          {span !== null && <span>{span}</span>}
        </p>
        <Says stage={stage} />
        {opens !== null && (
          <p data-testid="stage-opens" {...stylex.props(styles.opens)}>
            {opens.length === 0 ? (
              <span {...stylex.props(styles.opensWord)}>{m.times_stageNone()}</span>
            ) : (
              <>
                <span {...stylex.props(styles.opensWord)}>{m.times_stageOpens()}</span>
                <span {...stylex.props(styles.opensList)}>
                  {listed(opens.map((code) => PERMISSION_WORDS[code].label()))}
                </span>
              </>
            )}
          </p>
        )}
        <div {...stylex.props(styles.keys, onFile === null && styles.keysOthers)}>
          {onFile !== null && <Button onClick={onFile}>{goWord()}</Button>}
          <span {...stylex.props(styles.others)}>
            {stages.length > 0 && (
              <Button variant="outline" onClick={() => openTimes()}>
                <CalendarRangeIcon aria-hidden />
                {m.times_title()}
              </Button>
            )}
            {note !== null && <NoteKey text={note.text} drawn={note.drawn} />}
          </span>
        </div>
      </div>
      <div {...stylex.props(styles.dial)}>
        <StandDial stand={stand} size={148} comes={comes} />
      </div>
    </div>
  )
}

function InHand({ stages, stand, note, comes, onFile }: StageNowProps) {
  const { stage } = stand
  const scale = scaleOf(stages, stand.now, PIECES)
  const next = stages[stand.index + 1]
  const line = useRef<HTMLDivElement>(null)
  // the head of the window takes the stage over as this goes by
  useEffect(() => {
    const seen = new IntersectionObserver(([one]) => sayAtFront(one!.isIntersecting))
    seen.observe(line.current!)
    return () => {
      seen.disconnect()
      sayAtFront(null)
    }
  }, [])
  return (
    <div {...stylex.props(comes && entrance.rises(0, '0ms'))}>
      <p {...stylex.props(styles.top)}>
        <span>{stage === null ? '' : m.times_here()}</span>
        {stage !== null && (
          <span>{m.times_placeShort({ index: stand.index + 1, count: stages.length })}</span>
        )}
      </p>
      <div ref={line} {...stylex.props(styles.line)}>
        <h1 {...stylex.props(styles.phoneName)}>{stand.name}</h1>
        {stand.text !== null && (
          <span {...stylex.props(styles.left, stand.loud !== 'open' && styles.soon)}>
            {stand.text}
          </span>
        )}
      </div>
      {scale !== null && (
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={m.times_title()}
          onClick={() => openTimes()}
          {...stylex.props(styles.strip)}
        >
          <RoundStrip scale={scale} low={14} high={22} />
          <span {...stylex.props(styles.ends)}>
            <span>
              {stand.ends ?? (stage === null || next === undefined ? '' : m.desk_noEnd())}
            </span>
            {stage !== null && next !== undefined && (
              <span {...stylex.props(styles.next)}>{m.times_next({ name: next.name })}</span>
            )}
          </span>
        </button>
      )}
      <Says stage={stage} />
      {(stages.length > 0 || note !== null) && (
        <div {...stylex.props(styles.pair)}>
          {stages.length > 0 && (
            <Button
              variant="outline"
              onClick={() => openTimes()}
              className={stylex.props(styles.thumb).className}
            >
              <CalendarRangeIcon aria-hidden />
              {m.times_title()}
            </Button>
          )}
          {note !== null && <NoteKey text={note.text} drawn={note.drawn} xstyle={styles.thumb} />}
        </div>
      )}
      {onFile !== null && (
        <Button onClick={onFile} className={stylex.props(styles.go).className}>
          {goWord()}
        </Button>
      )}
    </div>
  )
}

export function StageNow(props: StageNowProps) {
  return (
    <header data-testid="stage-now" {...stylex.props(styles.part)}>
      <AtWidth from={768}>
        <AtDesk {...props} />
      </AtWidth>
      <AtWidth below={768}>
        <InHand {...props} />
      </AtWidth>
    </header>
  )
}

/** the same while the timetable is on its way */
export function StageNowOutline() {
  return (
    <header aria-busy="true" {...stylex.props(styles.part)}>
      <div {...stylex.props(styles.bones)}>
        <Bone w={176} h={28} />
        <Bone w="38%" />
        <AtWidth below={768}>
          <OutlineStrip legend={0} />
        </AtWidth>
        <Bone w="86%" />
        <Bone w="52%" />
        <Bone w={112} h={36} />
      </div>
    </header>
  )
}
