import {
  ContentsGap,
  ContentsHead,
  ContentsHeading,
  ContentsLine,
  ContentsList,
  ContentsWaits,
} from '@qualy/ui/folio'
import type { DictionariesOverview } from '../../api.ts'
import { OFFERED } from '../../library/reads.ts'
import * as m from '#messages'

/** the dictionaries by the unit that keeps them, and what others offer */
export function DictionariesContents({
  overview,
  chosen,
  onPick,
}: {
  /** missing for as long as it is on its way */
  readonly overview: DictionariesOverview | undefined
  readonly chosen: string
  readonly onPick: (at: string) => void
}) {
  const line = (id: string, name: string, figure: number, tall = false) => (
    <ContentsLine
      key={id}
      id={id === '' ? 'all' : id}
      name={name}
      {...(figure > 0 ? { figure } : {})}
      chosen={chosen === id}
      tall={tall}
      onPick={() => onPick(id)}
    />
  )
  return (
    <>
      <ContentsHead title={m.dictionaries_title()} />
      <ContentsList label={m.dictionaries_title()}>
        {overview === undefined ? (
          <ContentsWaits />
        ) : (
          <>
            {line('', m.dictionaries_all(), overview.all, true)}
            {overview.units.length + overview.offered > 0 && (
              <>
                <ContentsGap />
                <ContentsHeading>{m.library_units()}</ContentsHeading>
                {overview.units.map(({ id, name, many }) => line(id, name, many))}
                {overview.offered > 0 && line(OFFERED, m.library_offered(), overview.offered)}
              </>
            )}
          </>
        )}
      </ContentsList>
    </>
  )
}
