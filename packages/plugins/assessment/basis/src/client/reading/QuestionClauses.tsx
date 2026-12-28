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
import { clauseName } from '../charter/clause-names.ts'
import { ClauseSheet } from './ClauseSheet.tsx'
import { byCharter, type ReadClause, useClauses } from './use-clauses.ts'
import * as m from '#messages'

const styles = stylex.create({
  charter: { margin: 0, color: tokens.surfaceMutedForeground, overflowWrap: 'anywhere' },
  list: { margin: 0, padding: 0, listStyle: 'none' },
  clause: {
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
  number: { fontWeight: 500, color: tokens.foreground, overflowWrap: 'anywhere' },
  about: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
})

/** the clauses a question goes by, for whoever files to it: each a press away from its words */
export default function QuestionClauses({ context }: { context: QuestionReadingContext }) {
  const clauses = useClauses(context.itemId)
  const [open, setOpen] = useState<ReadClause | null>(null)
  // it keeps what it says while it goes
  const shown = useLingering(open)
  if (clauses === undefined || clauses.length === 0) return null
  return (
    <>
      {context.part({
        name: m.reading_title(),
        children: byCharter(clauses).map((own) => (
          <div key={own[0]!.charterId}>
            <p {...stylex.props(styles.charter)}>{own[0]!.charter}</p>
            <ul {...stylex.props(styles.list)}>
              {own.map((clause) => (
                <li key={clause.id}>
                  <button
                    type="button"
                    data-testid="question-clause"
                    onClick={() => setOpen(clause)}
                    {...stylex.props(styles.clause)}
                  >
                    <span {...stylex.props(styles.number)}>{clauseName(clause)}</span>
                    <span {...stylex.props(styles.about)}>{clause.topic || clause.body}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )),
      })}
      <FormDialog
        open={open !== null}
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
        onClose={() => setOpen(null)}
        footer={
          <Button variant="outline" onClick={() => setOpen(null)}>
            {commonMessages.action_close()}
          </Button>
        }
      >
        {shown !== null && (
          <ClauseSheet key={shown.id} titled={false} itemId={context.itemId} clause={shown} />
        )}
      </FormDialog>
    </>
  )
}
