import { useState } from 'react'
import {
  ContentsAway,
  ContentsGap,
  ContentsHead,
  ContentsLine,
  ContentsList,
  ContentsWaits,
} from '@qualy/ui/folio'
import type { ListedFormula } from '../../api.ts'
import { StandingMark } from './standing.tsx'
import * as m from '#messages'

/** one's own formulas by name, each with how many items it scores, and the ones put away under them */
export function FormulaContents({
  active,
  total,
  archived,
  chosen,
  onPick,
}: {
  /** missing for as long as they are on their way */
  readonly active: readonly ListedFormula[] | undefined
  readonly total: number | undefined
  readonly archived: readonly ListedFormula[]
  /** empty for all of them */
  readonly chosen: string
  readonly onPick: (formula: string) => void
}) {
  const [asked, setAsked] = useState<boolean | null>(null)
  // whatever is open is in sight
  const open = asked ?? archived.some(({ id }) => id === chosen)
  const line = (formula: ListedFormula) => (
    <ContentsLine
      key={formula.id}
      id={formula.id}
      name={formula.name}
      mark={<StandingMark formula={formula} />}
      {...(formula.uses.count > 0 ? { figure: formula.uses.count } : {})}
      quiet={formula.status === 'archived'}
      chosen={chosen === formula.id}
      onPick={() => onPick(formula.id)}
    />
  )
  return (
    <>
      <ContentsHead title={m.list_title()} note={m.uses_title()} />
      <ContentsList label={m.list_title()}>
        <ContentsLine
          id="all"
          name={m.list_all()}
          {...(total === undefined ? {} : { figure: total })}
          chosen={chosen === ''}
          tall
          onPick={() => onPick('')}
        />
        <ContentsGap />
        {active === undefined ? <ContentsWaits figures={false} /> : active.map(line)}
        {archived.length > 0 && (
          <>
            <ContentsAway
              name={m.status_archived()}
              count={archived.length}
              open={open}
              onToggle={() => setAsked(!open)}
            />
            {open && archived.map(line)}
          </>
        )}
      </ContentsList>
    </>
  )
}
