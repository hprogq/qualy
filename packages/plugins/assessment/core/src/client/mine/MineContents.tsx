import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { liveStateOf, LiveMark } from '@qualy/ui/live-mark'
import {
  ContentsAway,
  ContentsGroup,
  ContentsHead,
  ContentsLine,
  ContentsList,
  ContentsPart,
} from '@qualy/ui/folio'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { FreshDot } from '../claims/ClaimName.tsx'
import type { ListedState } from '../claims/model.ts'
import type { OwnClaims } from '../claims/own/use-own-claims.ts'
import { points } from '../claims/words.ts'
import { dots } from './dots.ts'
import { ALL, heldWord, LOG, shareOf } from './figures.ts'
import type { TreeItem, TreeSection } from './tree.ts'
import * as m from '#messages'

// The contents of a participant's claims: everything at once, what was done,
// and then the round's questions under the groups they count in.

const styles = stylex.create({
  dots: { display: 'flex', alignItems: 'center', gap: 3.5 },
  dot: {
    display: 'block',
    boxSizing: 'border-box',
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1.5,
    borderStyle: 'solid',
    borderColor: 'transparent',
  },
  more: { fontSize: 12, fontWeight: 400 },
  got: { fontWeight: 500, color: tokens.foreground },
  // under a folded heading: something waits there, or something came
  mark: { flexShrink: 0, width: 7, height: 7, marginInlineStart: 3, borderRadius: 4 },
  markDue: { backgroundColor: marks.due },
  markFresh: { backgroundColor: tokens.danger },
})

/** a question has so many dots and no more: past them how many there are is what counts */
const MOST = 9

/** each claim on a question as a dot of its state */
function Dots({ line }: { line: TreeItem }) {
  if (line.claims.length === 0) return null
  return (
    <span aria-hidden {...stylex.props(styles.dots)}>
      {line.claims.slice(0, MOST).map((claim) => (
        <span key={claim.id} {...stylex.props(styles.dot, dots[claim.state as ListedState])} />
      ))}
      {line.claims.length > MOST && (
        <span {...stylex.props(styles.more)}>+{line.claims.length - MOST}</span>
      )}
    </span>
  )
}

export function MineContents({
  own,
  sections,
  open,
  count,
  onOpen,
}: {
  own: OwnClaims
  sections: readonly TreeSection[]
  /** what is on the sheet: everything, what was done, or a question */
  open: string
  /** how many claims there are in all */
  count: number
  onOpen: (id: string) => void
}) {
  const live = own.closed ? null : liveStateOf(own.live)
  return (
    <>
      <ContentsHead
        title={m.entry_tab()}
        note={
          live === null ? undefined : (
            <LiveMark
              state={live}
              {...(live === 'waiting' ? { hint: m.result_liveWaiting({ polling: 'yes' }) } : {})}
            >
              {m.result_live({ state: live })}
            </LiveMark>
          )
        }
      />
      <ContentsList label={m.mine_contents()}>
        <ContentsLine
          id="all"
          name={m.mine_all()}
          figure={count}
          chosen={open === ALL}
          strong
          tall
          onPick={() => onOpen(ALL)}
        />
        <ContentsLine
          id="log"
          name={m.mine_log()}
          chosen={open === LOG}
          tall
          onPick={() => onOpen(LOG)}
        />
        {sections.map((section) => (
          <Section key={section.id ?? 'loose'} section={section} open={open} onOpen={onOpen} />
        ))}
      </ContentsList>
    </>
  )
}

function Section({
  section,
  open,
  onOpen,
}: {
  section: TreeSection
  open: string
  onOpen: (id: string) => void
}) {
  const [shut, setShut] = useState(false)
  // where the open question is one of those put away, they are not
  const inside = section.others.some((line) => line.item.id === open)
  const [away, setAway] = useState(true)
  const claims = [...section.lines, ...section.others].flatMap((line) =>
    line.kind === 'item' ? line.claims : [],
  )
  const line = (one: TreeItem, depth: number) => (
    <ContentsLine
      key={one.item.id}
      id={one.item.id}
      name={one.item.title}
      depth={depth}
      chosen={one.item.id === open}
      {...(one.claims.some((claim) => claim.fresh) ? { mark: <FreshDot /> } : {})}
      figure={one.item.status === 'voided' ? m.items_statusVoided() : <Dots line={one} />}
      onPick={() => onOpen(one.item.id)}
    />
  )
  const lines = (
    <>
      {section.lines.map((one) =>
        one.kind === 'item' ? (
          line(one, one.depth)
        ) : (
          <ContentsPart
            key={one.id}
            name={one.name}
            depth={one.depth}
            {...(one.full ? { tag: m.mine_full() } : {})}
            figure={heldWord(one.got, one.cap)}
          />
        ),
      )}
      {section.others.length > 0 && (
        <ContentsAway
          name={m.mine_notFiled()}
          count={section.others.length}
          open={!away || inside}
          onToggle={() => setAway(!away)}
        />
      )}
      {(!away || inside) && section.others.map((one) => line(one, 0))}
    </>
  )
  if (section.id === null) return lines
  const worthless = section.cap !== null && Number(section.cap) === 0
  const held = worthless ? m.mine_worthless() : heldWord(section.got, null)
  return (
    <ContentsGroup
      name={section.name}
      open={!shut}
      onToggle={() => setShut(!shut)}
      {...(held === null
        ? {}
        : {
            figure: (
              <>
                <span {...stylex.props(!worthless && styles.got)}>{held}</span>
                {section.cap !== null && !worthless && m.mine_outOf({ cap: points(section.cap) })}
              </>
            ),
          })}
      share={shareOf(section.got, section.cap)}
      mark={
        !shut ? undefined : claims.some((claim) => claim.state === 'todo') ? (
          <span aria-hidden {...stylex.props(styles.mark, styles.markDue)} />
        ) : claims.some((claim) => claim.fresh) ? (
          <span aria-hidden {...stylex.props(styles.mark, styles.markFresh)} />
        ) : undefined
      }
    >
      {lines}
    </ContentsGroup>
  )
}
