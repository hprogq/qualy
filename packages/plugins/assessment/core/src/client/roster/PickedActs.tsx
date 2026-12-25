import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronUpIcon } from 'lucide-react'
import { useLocation } from 'react-router'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { usePageNavigate } from '@qualy/web-runtime'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PEOPLE_MOST } from '../round-claims/reads.ts'
import { COPIED_MOST, copyWhenRead, useEverybody } from './copying.ts'
import type { RosterDeed } from './deeds.ts'
import { claimsOf } from './to-claims.ts'
import type { Chosen, PeoplePicks } from './use-people-picks.ts'
import type { PersonDto, Roster } from './use-roster.ts'
import { deedOn } from './chosen.ts'
import { canSee } from './use-roster.ts'
import * as m from '#messages'

// What may be done with the people that were taken: a copy of them as a file
// or on the clipboard, off the roster with them, or their claims.

const styles = stylex.create({
  every: {
    marginInlineStart: -8,
    fontWeight: 500,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)`,
    textUnderlineOffset: 4,
  },
  glyph: { width: 13, height: 13, color: tokens.mutedForeground },
})

export function PickedActs({
  work,
  taking,
  chosen,
  onDeed,
}: {
  work: Roster
  taking: PeoplePicks
  chosen: Chosen
  onDeed: (deed: RosterDeed) => void
}) {
  const { batch, place, may, begun } = work
  const { takeAll, total } = taking
  const navigate = usePageNavigate()
  const { search } = useLocation()
  const numberName = useTerm(authTerms.businessNumber)
  const everybody = useEverybody(batch.id, place)
  const [copying, setCopying] = useState(false)
  const copy = (what: 'name' | 'number') => {
    const said = (people: readonly PersonDto[]) =>
      people.flatMap((one) => (what === 'name' ? one.name : (one.businessNo ?? []))).join('\n')
    const except = 'matching' in chosen.whom ? new Set(chosen.whom.except ?? []) : new Set<string>()
    setCopying(true)
    void copyWhenRead(
      chosen.every ? everybody(total, except).then(said) : Promise.resolve(said(chosen.known)),
      () =>
        m.people_copied({
          count: chosen.many,
          what: what === 'name' ? m.records_name() : numberName,
        }),
    ).finally(() => setCopying(false))
  }
  // an address names only so many of them
  const few = !chosen.every && chosen.many <= PEOPLE_MOST
  const whose = canSee(work)
  return (
    <>
      {takeAll !== null && (
        <Button
          variant="ghost"
          size="sm"
          onClick={takeAll}
          className={stylex.props(styles.every).className}
        >
          {m.people_takeAll({ count: total })}
        </Button>
      )}
      <Button
        variant="outline"
        size="sm"
        onClick={() => onDeed({ kind: 'take', chosen: deedOn(work, chosen) })}
      >
        {m.records_export()}
      </Button>
      {may && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => onDeed({ kind: 'remove', chosen: deedOn(work, chosen) })}
        >
          {m.people_remove()}
        </Button>
      )}
      {begun && whose && (
        <Button
          variant="outline"
          size="sm"
          disabled={!few}
          title={few ? undefined : m.people_claimsMost({ count: PEOPLE_MOST })}
          onClick={() =>
            navigate(
              'assessment/batch-claims',
              claimsOf(
                batch.id,
                chosen.known.map((one) => one.participantId),
                search,
              ),
            )
          }
        >
          {m.people_seeClaims()}
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            disabled={copying || (chosen.every && chosen.many > COPIED_MOST)}
            title={
              chosen.every && chosen.many > COPIED_MOST
                ? m.people_copyMost({ count: COPIED_MOST })
                : undefined
            }
          >
            {m.people_copy()}
            <ChevronUpIcon aria-hidden {...stylex.props(styles.glyph)} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top">
          <DropdownMenuItem onClick={() => copy('name')}>{m.records_name()}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => copy('number')}>{numberName}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}
