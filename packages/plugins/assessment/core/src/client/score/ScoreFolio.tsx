import { useCallback, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { usePageNavigate, usePageQueryState } from '@qualy/web-runtime'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { Folio, FolioBody, FolioSheet } from '@qualy/ui/folio'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { BehindNotice } from '../claims/own/BehindNotice.tsx'
import { useClaimHand } from '../claims/own/hand.ts'
import { OwnClaimHost } from '../claims/own/OwnClaimHost.tsx'
import type { OwnClaims } from '../claims/own/use-own-claims.ts'
import type { Standing } from '../entry/standing.ts'
import { MovesPanel } from './MovesPanel.tsx'
import { ownStated } from './own-stated.ts'
import { ScoreHead } from './ScoreHead.tsx'
import { type Statement, statementOf } from './statement.ts'
import { StatementTable } from './StatementTable.tsx'
import { type Near, tieOf } from './tie.ts'
import { useScoreMoves } from './use-score-moves.ts'
import * as m from '#messages'

// Somebody's result in a round: the statement that says what it is made of,
// and beside it how it came about.
//
// Side by side where there is room for both, and otherwise two faces of one
// sheet. A claim opens in its drawer over the page, from either.

const styles = stylex.create({
  // a statement read across a whole wide window is a line of dots
  room: { width: '100%', maxWidth: 1240, marginInline: 'auto' },
  body: {
    // the sheet's own corner makes the rest of the room over it (FolioBody)
    paddingBlockStart: { default: 14, [breakpoints.phone]: 16 },
    paddingBlockEnd: { default: 24, [breakpoints.phone]: 32 },
    paddingInline: { default: 40, [breakpoints.phone]: layout.pageGutter },
  },
  faces: { maxWidth: 360, marginBlockStart: 20 },
  notice: { marginBlockEnd: 16 },
  table: { marginBlockStart: { default: 16, [breakpoints.phone]: 6 } },
  beside: {
    boxSizing: 'border-box',
    display: 'flex',
    width: 340,
    minHeight: 0,
    flexShrink: 0,
    flexDirection: 'column',
    marginInlineEnd: 16,
    paddingBlockStart: 46,
    paddingInlineStart: 20,
  },
  heading: { margin: 0, fontSize: 14, lineHeight: '22px', fontWeight: 600 },
  // as a face of the sheet: a name and its amount are not pulled a page apart
  face: { maxWidth: 640, marginBlockStart: 8 },
  none: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 16,
    paddingBlock: 84,
    color: tokens.mutedForeground,
  },
  words: { margin: 0 },
})

const FACES = ['statement', 'moves'] as const
type Face = (typeof FACES)[number]
const FACE_WORD: Readonly<Record<Face, () => string>> = {
  statement: m.score_statement,
  moves: m.score_moves,
}

export function ScoreFolio({ own, standing }: { own: OwnClaims; standing: Standing }) {
  const statement = useMemo(
    () =>
      statementOf({
        account: standing,
        items: own.items,
        claims: own.claims.map((claim) => ownStated(claim, own.closed)),
      }),
    [standing, own.items, own.claims, own.closed],
  )
  return (
    <OwnClaimHost own={own} among={statement.claims}>
      <Pages own={own} statement={statement} />
    </OwnClaimHost>
  )
}

function Pages({ own, statement }: { own: OwnClaims; statement: Statement }) {
  const hand = useClaimHand()
  const [faced, setFace] = usePageQueryState('face')
  const face: Face = faced === 'moves' ? 'moves' : 'statement'
  const moves = useScoreMoves(own.batch.id, own.live.live ? 60_000 : 30_000)
  const [near, setNear] = useState<Near | null>(null)
  const nearClaim = useCallback(
    (claim: string | null) => setNear(claim === null ? null : { claim }),
    [],
  )
  const nearMove = useCallback(
    (move: string | null) =>
      setNear((was) =>
        move === null ? null : was !== null && 'move' in was && was.move === move ? was : { move },
      ),
    [],
  )
  const told = moves.data
  const tie = useMemo(
    () => tieOf(near, told?.pages.flatMap(({ items }) => items) ?? []),
    [near, told],
  )
  const empty = statement.sections.length === 0
  const panel = <MovesPanel moves={moves} near={tie.moves} onNear={nearMove} onOpen={hand.open} />
  const table = empty ? (
    <NothingAsked batchId={own.batch.id} />
  ) : (
    <div {...stylex.props(styles.table)}>
      <StatementTable
        statement={statement}
        closed={own.closed}
        lit={tie.claims}
        onOpen={hand.open}
        onNear={nearClaim}
      />
    </div>
  )
  return (
    <Folio xstyle={styles.room}>
      <FolioSheet alone label={m.score_statement()}>
        <FolioBody xstyle={styles.body} data-testid="score-body">
          <BehindNotice own={own} xstyle={styles.notice} />
          <ScoreHead own={own} statement={statement} />
          <AtWidth below={1200}>
            <div {...stylex.props(styles.faces)}>
              <ToggleGroup
                aria-label={m.score_faces()}
                fill
                size="touch"
                value={face}
                onValueChange={(next) => setFace(next === 'moves' ? 'moves' : '')}
              >
                {FACES.map((one) => (
                  <ToggleGroupItem key={one} value={one}>
                    {FACE_WORD[one]()}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
          </AtWidth>
          {face === 'statement' ? (
            table
          ) : (
            <>
              <AtWidth from={1200}>{table}</AtWidth>
              <AtWidth below={1200}>
                <div {...stylex.props(styles.face)}>{panel}</div>
              </AtWidth>
            </>
          )}
        </FolioBody>
      </FolioSheet>
      <AtWidth from={1200}>
        <section aria-label={m.score_moves()} {...stylex.props(styles.beside)}>
          <h2 {...stylex.props(styles.heading)}>{m.score_moves()}</h2>
          {panel}
        </section>
      </AtWidth>
    </Folio>
  )
}

/** a round that asks nothing yet, or nothing of this reader */
function NothingAsked({ batchId }: { batchId: string }) {
  const navigate = usePageNavigate()
  return (
    <div data-testid="score-empty" {...stylex.props(styles.none)}>
      <p {...stylex.props(styles.words)}>{m.result_nothingAsked()}</p>
      <Button
        variant="outline"
        size="sm"
        onClick={() => navigate('assessment/batch-my-entries', { params: { batchId } })}
      >
        {m.result_goEntries()}
      </Button>
    </div>
  )
}
