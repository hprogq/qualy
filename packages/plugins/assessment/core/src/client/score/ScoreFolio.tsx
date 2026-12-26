import { useCallback, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { usePageNavigate, usePageQueryState } from '@qualy/web-runtime'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { Folio, FolioBody, FolioSheet } from '@qualy/ui/folio'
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
import { page } from './page.styles.ts'
import { type Statement, statementOf } from './statement.ts'
import { useStatementFolds } from './folds.ts'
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
  faces: { maxWidth: 360, marginBlockStart: 16 },
  notice: { marginBlockEnd: 16 },
  // as a face of the sheet: a name and its amount are not pulled a page apart
  face: { maxWidth: 640, paddingBlockStart: 18 },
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
  const folding = useStatementFolds(statement)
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
  const lines = { moves, near: tie.moves, onNear: nearMove, onOpen: hand.open }
  const table = empty ? (
    <NothingAsked batchId={own.batch.id} />
  ) : (
    <StatementTable
      statement={statement}
      closed={own.closed}
      folding={folding}
      lit={tie.claims}
      onOpen={hand.open}
      onNear={nearClaim}
    />
  )
  return (
    <Folio xstyle={page.ground}>
      <FolioSheet label={m.score_statement()} xstyle={page.sheet}>
        <div data-testid="score-head" {...stylex.props(page.head)}>
          <div {...stylex.props(page.measure)}>
            <BehindNotice own={own} xstyle={styles.notice} />
            <ScoreHead own={own} statement={statement} all={empty ? null : folding.all} />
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
          </div>
        </div>
        <FolioBody xstyle={page.body} data-testid="score-body">
          <div {...stylex.props(page.measure)}>
            {face === 'statement' ? (
              table
            ) : (
              <>
                <AtWidth from={1200}>{table}</AtWidth>
                <AtWidth below={1200}>
                  <div {...stylex.props(styles.face)}>
                    <MovesPanel {...lines} />
                  </div>
                </AtWidth>
              </>
            )}
          </div>
        </FolioBody>
      </FolioSheet>
      <AtWidth from={1200}>
        <section aria-label={m.score_moves()} {...stylex.props(page.beside)}>
          <MovesPanel {...lines} beside />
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
