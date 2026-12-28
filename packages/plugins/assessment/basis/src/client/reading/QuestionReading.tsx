'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { QuestionReadingContext } from '@qualy/plugin-assessment/surfaces'
import * as commonMessages from '@qualy/web-i18n/messages'
import { FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { useLingering } from '@qualy/ui/use-lingering'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Seek } from '@qualy/web-table/seek'
import { clauseName } from '../charter/clause-names.ts'
import { ClauseSheet } from './ClauseSheet.tsx'
import { LookedUp } from './LookedUp.tsx'
import { useQuestionLookup } from './use-looking-up.ts'
import {
  byCharter,
  type ReadClause,
  type ReadList,
  useQuestionBasis,
} from './use-question-basis.ts'
import * as m from '#messages'

const styles = stylex.create({
  charter: { margin: 0, color: tokens.surfaceMutedForeground, overflowWrap: 'anywhere' },
  list: { margin: 0, padding: 0, listStyle: 'none' },
  line: {
    display: 'grid',
    width: '100%',
    minHeight: { default: 30, [breakpoints.phone]: 44 },
    gridTemplateColumns: 'fit-content(50%) minmax(0, 1fr)',
    alignItems: 'center',
    columnGap: 12,
    paddingBlock: 4,
    paddingInlineStart: 12,
    borderWidth: 0,
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: { default: tokens.border, ':hover': tokens.mutedForeground },
    font: 'inherit',
    lineHeight: '20px',
    textAlign: 'start',
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  // the name of a list may be long, and how many rows it has is short
  ofList: { gridTemplateColumns: 'minmax(0, 1fr) auto' },
  number: { fontWeight: 500, color: tokens.foreground, overflowWrap: 'anywhere' },
  about: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  // as high as the first rows need, so that the window does not grow under the hand
  looking: { display: 'grid', alignContent: 'start', gap: 6, minHeight: 280 },
})

function Looking({ itemId, list }: { itemId: string; list: ReadList }) {
  const [words, setWords] = useState('')
  const looked = useQuestionLookup(itemId, list.id, words)
  return (
    <div {...stylex.props(styles.looking)}>
      <Seek whole label={m.look_find()} sought={words} onSeek={setWords} />
      <LookedUp name={list.name} looked={looked} />
    </div>
  )
}

/**
 * What a question is judged by, for whoever files to it: the clauses it goes
 * by, each a press away from its words, and the lists names are looked up in.
 */
export default function QuestionReading({ context }: { context: QuestionReadingContext }) {
  const basis = useQuestionBasis(context.itemId)
  const [clause, setClause] = useState<ReadClause | null>(null)
  const [list, setList] = useState<ReadList | null>(null)
  // each keeps what it says while it goes
  const shown = useLingering(clause)
  const looked = useLingering(list)
  if (basis === undefined) return null
  const { clauses, dictionaries } = basis
  return (
    <>
      {clauses.length > 0 &&
        context.part({
          name: m.reading_title(),
          children: byCharter(clauses).map((own) => (
            <div key={own[0]!.charterId}>
              <p {...stylex.props(styles.charter)}>{own[0]!.charter}</p>
              <ul {...stylex.props(styles.list)}>
                {own.map((one) => (
                  <li key={one.id}>
                    <button
                      type="button"
                      data-testid="question-clause"
                      onClick={() => setClause(one)}
                      {...stylex.props(styles.line)}
                    >
                      <span {...stylex.props(styles.number)}>{clauseName(one)}</span>
                      <span {...stylex.props(styles.about)}>{one.topic || one.body}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )),
        })}
      {dictionaries.length > 0 &&
        context.part({
          name: m.basis_dictionaries(),
          children: (
            <ul {...stylex.props(styles.list)}>
              {dictionaries.map((one) => (
                <li key={one.id}>
                  <button
                    type="button"
                    data-testid="question-list"
                    onClick={() => setList(one)}
                    {...stylex.props(styles.line, styles.ofList)}
                  >
                    <span {...stylex.props(styles.number)}>{one.name}</span>
                    <span>{m.rows_many({ count: one.rows })}</span>
                  </button>
                </li>
              ))}
            </ul>
          ),
        })}
      <FormDialog
        open={clause !== null}
        size="large"
        restfulFocus
        title={
          shown === null
            ? ''
            : [clauseName(shown), shown.topic].filter((one) => one !== '').join(' ')
        }
        description={
          shown === null
            ? ''
            : [m.titled({ title: shown.charter }), shown.code ?? ''].filter(Boolean).join(' ')
        }
        onClose={() => setClause(null)}
        footer={
          <Button variant="outline" onClick={() => setClause(null)}>
            {commonMessages.action_close()}
          </Button>
        }
      >
        {shown !== null && (
          <ClauseSheet key={shown.id} titled={false} itemId={context.itemId} clause={shown} />
        )}
      </FormDialog>
      <FormDialog
        open={list !== null}
        title={looked?.name ?? ''}
        description={looked === null ? '' : m.rows_many({ count: looked.rows })}
        onClose={() => setList(null)}
        footer={
          <Button variant="outline" onClick={() => setList(null)}>
            {commonMessages.action_close()}
          </Button>
        }
      >
        {looked !== null && <Looking key={looked.id} itemId={context.itemId} list={looked} />}
      </FormDialog>
    </>
  )
}
